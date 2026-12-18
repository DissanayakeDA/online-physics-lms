import {
  BadRequestException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { createHmac } from 'crypto';
import {
  CognitoIdentityProviderClient,
  InitiateAuthCommand,
  RespondToAuthChallengeCommand,
  type InitiateAuthCommandOutput,
  type RespondToAuthChallengeCommandOutput,
} from '@aws-sdk/client-cognito-identity-provider';
import { CognitoJwtVerifier } from 'aws-jwt-verify';
import { CognitoConfig, getCognitoConfig } from './cognito.config';

/** Cognito challenges the admin sign-in form knows how to answer. */
export const SUPPORTED_ADMIN_CHALLENGES = [
  'NEW_PASSWORD_REQUIRED',
  'SOFTWARE_TOKEN_MFA',
  'EMAIL_OTP',
  'SMS_MFA',
] as const;
export type AdminChallengeName = (typeof SUPPORTED_ADMIN_CHALLENGES)[number];

/** The response key Cognito expects for each challenge's answer. */
const CHALLENGE_ANSWER_KEY: Record<AdminChallengeName, string> = {
  NEW_PASSWORD_REQUIRED: 'NEW_PASSWORD',
  SOFTWARE_TOKEN_MFA: 'SOFTWARE_TOKEN_MFA_CODE',
  EMAIL_OTP: 'EMAIL_OTP_CODE',
  SMS_MFA: 'SMS_MFA_CODE',
};

export interface CognitoAdminIdentity {
  sub: string;
  email: string;
  name?: string;
}

export type CognitoAdminStep =
  | { type: 'authenticated'; identity: CognitoAdminIdentity }
  | {
      type: 'challenge';
      challenge: AdminChallengeName;
      session: string;
      username: string;
      /** Non-secret hints for the UI, e.g. masked email/phone the code was sent to. */
      destination?: string;
    };

type IdTokenVerifier = ReturnType<typeof createIdTokenVerifier>;

function createIdTokenVerifier(cfg: CognitoConfig) {
  return CognitoJwtVerifier.create({
    userPoolId: cfg.userPoolId,
    tokenUse: 'id',
    clientId: cfg.clientId,
  });
}

@Injectable()
export class CognitoAdminService {
  private readonly logger = new Logger(CognitoAdminService.name);
  private client?: CognitoIdentityProviderClient;
  private verifier?: IdTokenVerifier;

  /** Starts admin sign-in with email + password (USER_PASSWORD_AUTH flow). */
  async signIn(email: string, password: string): Promise<CognitoAdminStep> {
    const cfg = this.config();
    const username = email.trim().toLowerCase();
    const authParameters: Record<string, string> = {
      USERNAME: username,
      PASSWORD: password,
    };
    if (cfg.clientSecret) {
      authParameters.SECRET_HASH = this.secretHash(cfg, username);
    }

    try {
      const res = await this.getClient(cfg).send(
        new InitiateAuthCommand({
          AuthFlow: 'USER_PASSWORD_AUTH',
          ClientId: cfg.clientId,
          AuthParameters: authParameters,
        }),
      );
      return this.handleAuthResponse(cfg, res, username);
    } catch (err) {
      throw this.mapError(err, 'sign-in');
    }
  }

  /** Answers a challenge returned by signIn (or by a previous challenge). */
  async respondToChallenge(input: {
    challenge: AdminChallengeName;
    session: string;
    username: string;
    answer: string;
  }): Promise<CognitoAdminStep> {
    const cfg = this.config();
    const responses: Record<string, string> = {
      USERNAME: input.username,
      [CHALLENGE_ANSWER_KEY[input.challenge]]: input.answer,
    };
    if (cfg.clientSecret) {
      responses.SECRET_HASH = this.secretHash(cfg, input.username);
    }

    try {
      const res = await this.getClient(cfg).send(
        new RespondToAuthChallengeCommand({
          ClientId: cfg.clientId,
          ChallengeName: input.challenge,
          Session: input.session,
          ChallengeResponses: responses,
        }),
      );
      return this.handleAuthResponse(cfg, res, input.username);
    } catch (err) {
      throw this.mapError(err, 'challenge');
    }
  }

  private async handleAuthResponse(
    cfg: CognitoConfig,
    res: InitiateAuthCommandOutput | RespondToAuthChallengeCommandOutput,
    username: string,
  ): Promise<CognitoAdminStep> {
    const idToken = res.AuthenticationResult?.IdToken;
    if (idToken) {
      return { type: 'authenticated', identity: await this.verifyAdmin(cfg, idToken) };
    }

    const challenge = res.ChallengeName as AdminChallengeName | undefined;
    if (challenge && res.Session && SUPPORTED_ADMIN_CHALLENGES.includes(challenge)) {
      const params = res.ChallengeParameters ?? {};
      return {
        type: 'challenge',
        challenge,
        session: res.Session,
        // With email-as-alias pools, later calls must use the real username.
        username: params.USER_ID_FOR_SRP || username,
        destination: params.CODE_DELIVERY_DESTINATION,
      };
    }

    this.logger.warn(`Unsupported Cognito challenge for admin sign-in: ${res.ChallengeName}`);
    throw new ForbiddenException(
      `This sign-in step (${res.ChallengeName ?? 'unknown'}) is not supported yet. ` +
        'Ask the site owner to check the Cognito user pool settings.',
    );
  }

  /** Verifies the ID token's signature/audience and that the user is in the admin group. */
  private async verifyAdmin(cfg: CognitoConfig, idToken: string): Promise<CognitoAdminIdentity> {
    const claims = await this.getVerifier(cfg).verify(idToken);

    const groups = (claims['cognito:groups'] as string[] | undefined) ?? [];
    if (!groups.includes(cfg.adminGroup)) {
      throw new ForbiddenException('This account is not an administrator');
    }

    const email = typeof claims.email === 'string' ? claims.email.toLowerCase() : '';
    if (!email || claims.email_verified !== true) {
      // We link Cognito users to app accounts by email, so it must be verified.
      throw new ForbiddenException(
        'Admin email is not verified in Cognito. Mark the email as verified in the user pool.',
      );
    }

    return {
      sub: claims.sub,
      email,
      name: typeof claims.name === 'string' ? claims.name : undefined,
    };
  }

  private mapError(err: unknown, stage: 'sign-in' | 'challenge'): Error {
    if (err instanceof HttpException) return err;

    const name = (err as { name?: string })?.name ?? '';
    const message = (err as { message?: string })?.message ?? '';

    switch (name) {
      case 'NotAuthorizedException':
      case 'UserNotFoundException':
        return new UnauthorizedException(
          stage === 'challenge' && /session/i.test(message)
            ? 'Sign-in session expired. Please start again.'
            : 'Invalid email or password',
        );
      case 'CodeMismatchException':
        return new BadRequestException('Invalid verification code');
      case 'ExpiredCodeException':
        return new BadRequestException('Verification code expired. Please start again.');
      case 'InvalidPasswordException':
        return new BadRequestException(message || 'Password does not meet the requirements');
      case 'PasswordResetRequiredException':
        return new ForbiddenException('A password reset is required for this admin account');
      case 'UserNotConfirmedException':
        return new ForbiddenException('This admin account is not confirmed yet');
      case 'TooManyRequestsException':
      case 'TooManyFailedAttemptsException':
      case 'LimitExceededException':
        return new HttpException(
          'Too many attempts. Please wait a few minutes and try again.',
          HttpStatus.TOO_MANY_REQUESTS,
        );
      default:
        this.logger.error(`Cognito ${stage} failed: ${name} ${message}`);
        return new ServiceUnavailableException('Admin sign-in is temporarily unavailable');
    }
  }

  private secretHash(cfg: CognitoConfig, username: string): string {
    return createHmac('sha256', cfg.clientSecret as string)
      .update(username + cfg.clientId)
      .digest('base64');
  }

  private config(): CognitoConfig {
    const cfg = getCognitoConfig();
    if (!cfg) throw new ServiceUnavailableException('Cognito admin sign-in is not configured');
    return cfg;
  }

  private getClient(cfg: CognitoConfig): CognitoIdentityProviderClient {
    // Public client operations (InitiateAuth etc.) need no AWS credentials.
    this.client ??= new CognitoIdentityProviderClient({ region: cfg.region });
    return this.client;
  }

  private getVerifier(cfg: CognitoConfig): IdTokenVerifier {
    this.verifier ??= createIdTokenVerifier(cfg);
    return this.verifier;
  }
}
