import {
  Injectable,
  ConflictException,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import * as bcrypt from 'bcryptjs';
import { User, UserDocument, UserRole } from './schemas/user.schema';
import { CreateUserDto } from './dto/create-user.dto';
import { randomBytes } from 'crypto';
import { isCognitoAdminAuthEnabled } from '../auth/cognito/cognito.config';

function isMongoDuplicateKey(err: unknown): err is {
  code: number;
  keyPattern?: Record<string, number>;
} {
  return (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    (err as { code: unknown }).code === 11000
  );
}

function normalizeNic(raw: string): string {
  const t = raw.trim().replace(/\s+/g, '');
  if (/^\d{9}[vx]$/i.test(t)) {
    return t.slice(0, 9) + t[9].toUpperCase();
  }
  return t;
}

@Injectable()
export class UsersService {
  constructor(@InjectModel(User.name) private userModel: Model<UserDocument>) {}

  async create(createUserDto: CreateUserDto): Promise<UserDocument> {
    const existing = await this.userModel.findOne({
      email: createUserDto.email,
    });
    if (existing) {
      throw new ConflictException('Email already registered');
    }

    const nic = normalizeNic(createUserDto.nic);
    const existingNic = await this.userModel.findOne({ nic });
    if (existingNic) {
      throw new ConflictException('This NIC is already registered');
    }

    const hashed = await bcrypt.hash(createUserDto.password, 12);
    const user = new this.userModel({
      ...createUserDto,
      nic,
      password: hashed,
    });
    try {
      return await user.save();
    } catch (err) {
      if (isMongoDuplicateKey(err)) {
        if (err.keyPattern?.nic) {
          throw new ConflictException('This NIC is already registered');
        }
        if (err.keyPattern?.email) {
          throw new ConflictException('Email already registered');
        }
      }
      throw err;
    }
  }

  async findByEmail(email: string): Promise<UserDocument | null> {
    return this.userModel.findOne({ email: email.toLowerCase() });
  }

  async findById(id: string): Promise<UserDocument> {
    const user = await this.userModel.findById(id).select('-password');
    if (!user) throw new NotFoundException('User not found');
    return user;
  }

  async findAll(): Promise<UserDocument[]> {
    return this.userModel.find({ role: UserRole.STUDENT }).select('-password');
  }

  async toggleActive(id: string): Promise<UserDocument> {
    const user = await this.userModel.findById(id);
    if (!user) throw new NotFoundException('User not found');
    user.isActive = !user.isActive;
    return user.save();
  }

  async updateProfile(
    id: string,
    updates: Partial<User>,
  ): Promise<UserDocument> {
    const user = await this.userModel
      .findByIdAndUpdate(id, updates, { new: true })
      .select('-password');
    if (!user) throw new NotFoundException('User not found');
    return user;
  }

  async delete(id: string): Promise<void> {
    await this.userModel.findByIdAndDelete(id);
  }

  async changePassword(
    id: string,
    currentPassword: string,
    newPassword: string,
  ): Promise<void> {
    const user = await this.userModel.findById(id);
    if (!user) throw new NotFoundException('User not found');
    const valid = await bcrypt.compare(currentPassword, user.password);
    if (!valid)
      throw new BadRequestException('Current password is incorrect');
    user.password = await bcrypt.hash(newPassword, 12);
    await user.save();
  }

  async setResetOtp(email: string, otp: string, expiry: Date): Promise<UserDocument | null> {
    return this.userModel.findOneAndUpdate(
      { email: email.toLowerCase() },
      { resetOtp: otp, resetOtpExpiry: expiry },
      { new: true },
    );
  }

  async clearResetOtp(email: string): Promise<void> {
    await this.userModel.updateOne(
      { email: email.toLowerCase() },
      { $unset: { resetOtp: 1, resetOtpExpiry: 1 } },
    );
  }

  async verifyOtpAndResetPassword(
    email: string,
    otp: string,
    newPassword: string,
  ): Promise<void> {
    const user = await this.userModel.findOne({ email: email.toLowerCase() });
    if (!user) throw new NotFoundException('User not found');
    if (!user.resetOtp || user.resetOtp !== otp)
      throw new BadRequestException('Invalid OTP');
    if (!user.resetOtpExpiry || user.resetOtpExpiry < new Date())
      throw new BadRequestException('OTP has expired');
    user.password = await bcrypt.hash(newPassword, 12);
    user.resetOtp = undefined;
    user.resetOtpExpiry = undefined;
    await user.save();
  }

  /**
   * Returns the app account for an admin authenticated by Cognito, linking an
   * existing admin by email on first sign-in or creating one. Never promotes a
   * student account: students can register any email without verification.
   */
  async findOrCreateCognitoAdmin(
    cognitoSub: string,
    email: string,
    name?: string,
  ): Promise<UserDocument> {
    const user =
      (await this.userModel.findOne({ cognitoSub })) ??
      (await this.userModel.findOne({ email: email.toLowerCase() }));

    if (user) {
      if (user.role !== UserRole.ADMIN) {
        throw new ConflictException(
          'This email belongs to a student account and cannot be used as an admin',
        );
      }
      if (user.cognitoSub && user.cognitoSub !== cognitoSub) {
        throw new ConflictException('This admin account is linked to a different Cognito user');
      }
      if (!user.cognitoSub) {
        user.cognitoSub = cognitoSub;
        await user.save();
      }
      return user;
    }

    // Password is required by the schema but unused for Cognito admins: store an unguessable hash.
    const unusablePassword = await bcrypt.hash(randomBytes(32).toString('hex'), 12);
    return this.userModel.create({
      fullName: name || email.split('@')[0],
      email: email.toLowerCase(),
      password: unusablePassword,
      role: UserRole.ADMIN,
      cognitoSub,
    });
  }

  async seedAdmin(): Promise<void> {
    if (isCognitoAdminAuthEnabled()) {
      // Admin accounts are created on first Cognito sign-in instead.
      return;
    }
    const adminEmail = process.env.ADMIN_EMAIL || 'admin@lms.com';
    const existing = await this.userModel.findOne({ email: adminEmail });
    if (!existing) {
      const adminPassword = process.env.ADMIN_PASSWORD;
      if (!adminPassword) {
        console.warn(
          `⚠️  Admin not seeded: set ADMIN_PASSWORD in apps/backend/.env to create ${adminEmail}`,
        );
        return;
      }
      const hashed = await bcrypt.hash(adminPassword, 12);
      await this.userModel.create({
        fullName: 'Admin',
        email: adminEmail,
        password: hashed,
        role: UserRole.ADMIN,
      });
      console.log(`✅ Admin seeded: ${adminEmail}`);
    }
  }
}
