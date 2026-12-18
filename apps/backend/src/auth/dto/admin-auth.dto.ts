import { IsEmail, IsIn, IsNotEmpty, IsString, MaxLength } from 'class-validator';
import {
  SUPPORTED_ADMIN_CHALLENGES,
  type AdminChallengeName,
} from '../cognito/cognito-admin.service';

export class AdminLoginDto {
  @IsEmail()
  email!: string;

  @IsString()
  @IsNotEmpty()
  password!: string;
}

export class AdminChallengeDto {
  @IsIn(SUPPORTED_ADMIN_CHALLENGES)
  challenge!: AdminChallengeName;

  @IsString()
  @IsNotEmpty()
  @MaxLength(4096)
  session!: string;

  @IsString()
  @IsNotEmpty()
  username!: string;

  /** The verification code, or the new password for NEW_PASSWORD_REQUIRED. */
  @IsString()
  @IsNotEmpty()
  answer!: string;
}
