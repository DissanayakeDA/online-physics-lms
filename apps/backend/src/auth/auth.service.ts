import {
  Injectable,
  UnauthorizedException,
  ForbiddenException,
  BadRequestException,
  NotFoundException,
} from '@nestjs/common';
import { JwtService, type JwtSignOptions } from '@nestjs/jwt';
import * as bcrypt from 'bcryptjs';
import * as nodemailer from 'nodemailer';
import { UsersService } from '../users/users.service';
import { CreateUserDto } from '../users/dto/create-user.dto';
import { LoginDto } from './dto/login.dto';
import { AdminChallengeDto, AdminLoginDto } from './dto/admin-auth.dto';
import { UserDocument, UserRole } from '../users/schemas/user.schema';
import { CognitoAdminService, CognitoAdminStep } from './cognito/cognito-admin.service';
import { isCognitoAdminAuthEnabled } from './cognito/cognito.config';

type ExpiresIn = NonNullable<JwtSignOptions['expiresIn']>;

/** Admin sessions are shorter-lived than student sessions (7d). */
const ADMIN_SESSION_TTL: ExpiresIn = '8h';

@Injectable()
export class AuthService {
  private transporter: nodemailer.Transporter;

  constructor(
    private usersService: UsersService,
    private jwtService: JwtService,
    private cognitoAdmin: CognitoAdminService,
  ) {
    this.transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST || 'smtp.gmail.com',
      port: parseInt(process.env.SMTP_PORT || '587'),
      secure: false,
      auth: {
        user: process.env.SMTP_USER || '',
        pass: process.env.SMTP_PASS || '',
      },
    });
  }

  async register(createUserDto: CreateUserDto) {
    const user = await this.usersService.create(createUserDto);
    return this.issueSession(user);
  }

  async login(loginDto: LoginDto) {
    const user = await this.usersService.findByEmail(loginDto.email);
    if (!user) throw new UnauthorizedException('Invalid credentials');

    const valid = await bcrypt.compare(loginDto.password, user.password);
    if (!valid) throw new UnauthorizedException('Invalid credentials');

    if (!user.isActive) throw new ForbiddenException('Account is disabled');

    // Once Cognito is configured, admins must use the Cognito-backed admin sign-in.
    if (user.role === UserRole.ADMIN && isCognitoAdminAuthEnabled()) {
      throw new ForbiddenException('Administrators must sign in at /admin/login');
    }

    return this.issueSession(user);
  }

  /** Admin sign-in: Cognito when configured, otherwise legacy password (admins only). */
  async adminLogin(dto: AdminLoginDto) {
    if (!isCognitoAdminAuthEnabled()) {
      const user = await this.usersService.findByEmail(dto.email);
      const valid = user ? await bcrypt.compare(dto.password, user.password) : false;
      if (!user || !valid || user.role !== UserRole.ADMIN) {
        throw new UnauthorizedException('Invalid credentials');
      }
      if (!user.isActive) throw new ForbiddenException('Account is disabled');
      return this.issueSession(user, ADMIN_SESSION_TTL);
    }

    const step = await this.cognitoAdmin.signIn(dto.email, dto.password);
    return this.completeAdminStep(step);
  }

  async adminChallenge(dto: AdminChallengeDto) {
    const step = await this.cognitoAdmin.respondToChallenge(dto);
    return this.completeAdminStep(step);
  }

  private async completeAdminStep(step: CognitoAdminStep) {
    if (step.type === 'challenge') {
      const { type: _type, ...challenge } = step;
      return challenge;
    }
    const { sub, email, name } = step.identity;
    const user = await this.usersService.findOrCreateCognitoAdmin(sub, email, name);
    if (!user.isActive) throw new ForbiddenException('Account is disabled');
    return this.issueSession(user, ADMIN_SESSION_TTL);
  }

  private issueSession(user: UserDocument, expiresIn?: ExpiresIn) {
    const payload = {
      sub: user._id.toString(),
      email: user.email,
      role: user.role,
    };
    return {
      access_token: this.jwtService.sign(payload, expiresIn ? { expiresIn } : undefined),
      user: {
        id: user._id,
        fullName: user.fullName,
        email: user.email,
        role: user.role,
        nic: user.nic,
      },
    };
  }

  async forgotPassword(email: string) {
    /** Same message whether or not the account exists — avoids email enumeration. */
    const message =
      'If an account exists for this email, a 6-digit code was sent. It expires in 10 minutes.';

    const user = await this.usersService.findByEmail(email);
    if (!user || !user.isActive) {
      return { message };
    }
    // Admin passwords are managed in Cognito when it is configured.
    if (user.role === UserRole.ADMIN && isCognitoAdminAuthEnabled()) {
      return { message };
    }

    const smtpConfigured = Boolean(process.env.SMTP_USER && process.env.SMTP_PASS);
    if (!smtpConfigured) {
      console.warn(
        '[forgot-password] SMTP_USER and SMTP_PASS are not both set; OTP email was not sent.',
      );
      return { message };
    }

    const otp = Math.floor(100000 + Math.random() * 900000).toString();
    const expiry = new Date(Date.now() + 10 * 60 * 1000); // 10 minutes

    await this.usersService.setResetOtp(email, otp, expiry);

    try {
      await this.transporter.sendMail({
        from: process.env.SMTP_FROM || process.env.SMTP_USER || 'noreply@onlinephysics.com',
        to: user.email,
        subject: 'OnlinePHYSICS - Password Reset OTP',
        html: `
          <div style="font-family: 'Segoe UI', sans-serif; max-width: 480px; margin: 0 auto; padding: 32px; background: #fff; border-radius: 16px; border: 1px solid #e2e8f0;">
            <div style="text-align: center; margin-bottom: 24px;">
              <h1 style="color: #1e3a8a; font-size: 24px; margin: 0;">Online<span style="color: #2563eb;">PHYSICS</span></h1>
              <p style="color: #64748b; font-size: 14px;">Password Reset Request</p>
            </div>
            <p style="color: #334155; font-size: 14px;">Hello <strong>${user.fullName}</strong>,</p>
            <p style="color: #334155; font-size: 14px;">Use the OTP below to reset your password. It expires in <strong>10 minutes</strong>.</p>
            <div style="text-align: center; margin: 24px 0;">
              <div style="display: inline-block; padding: 16px 32px; background: linear-gradient(135deg, #1e3a8a, #2563eb); color: white; font-size: 32px; font-weight: 800; letter-spacing: 8px; border-radius: 12px;">${otp}</div>
            </div>
            <p style="color: #94a3b8; font-size: 12px; text-align: center;">If you did not request this, please ignore this email.</p>
          </div>
        `,
      });
    } catch (err) {
      console.error('Email send error:', err);
      await this.usersService.clearResetOtp(email);
    }

    return { message };
  }

  async verifyOtp(email: string, otp: string) {
    const user = await this.usersService.findByEmail(email);
    if (!user) throw new NotFoundException('User not found');
    if (!user.resetOtp || user.resetOtp !== otp)
      throw new BadRequestException('Invalid OTP');
    if (!user.resetOtpExpiry || user.resetOtpExpiry < new Date())
      throw new BadRequestException('OTP has expired');
    return { message: 'OTP verified', valid: true };
  }

  async resetPassword(email: string, otp: string, newPassword: string) {
    await this.usersService.verifyOtpAndResetPassword(email, otp, newPassword);
    return { message: 'Password reset successfully' };
  }
}
