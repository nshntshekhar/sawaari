import { Inject, Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import {
  AdminProfile,
  AdminSession,
  AdminUser,
  AuthTokens,
  JwtPayload,
  permissionsForRole,
} from '@sawaari/shared';
import { ADMIN_REPOSITORY } from '../../common/constants/tokens';
import { IAdminRepository } from '../../common/interfaces';
import { AppConfig } from '../../config/configuration';
import { AdminLoginDto } from './dto/admin.dto';

/**
 * Console sign-in.
 *
 * Deliberately separate from the rider and driver OTP flow: an operator signs
 * in from a desk with an email and a password, and the account lives in
 * admin_users, not users. The token still goes through the same JwtStrategy —
 * it just carries `adminRole` and `cityScope` as well.
 */
@Injectable()
export class AdminAuthService {
  private readonly logger = new Logger(AdminAuthService.name);

  constructor(
    @Inject(ADMIN_REPOSITORY) private readonly admins: IAdminRepository,
    private readonly jwt: JwtService,
    private readonly config: AppConfig,
  ) {}

  async login(dto: AdminLoginDto): Promise<AdminSession> {
    const admin = await this.admins.verifyCredentials(dto.email, dto.password);
    if (!admin) {
      // One message for "no such email" and "wrong password", so the response
      // cannot be used to find out which operators exist.
      this.logger.warn({ email: dto.email }, 'Console sign-in refused');
      throw new UnauthorizedException('That email and password do not match an active account.');
    }

    await this.admins.recordLogin(admin.id);
    this.logger.log({ adminId: admin.id, role: admin.role }, 'Console sign-in');

    return {
      ...(await this.issue(admin)),
      admin,
      permissions: permissionsForRole(admin.role),
    };
  }

  async profile(caller: JwtPayload): Promise<AdminProfile> {
    const admin = await this.admins.findById(caller.sub);
    if (!admin || !admin.isActive) {
      throw new UnauthorizedException('This console account is no longer active.');
    }
    return { admin, permissions: permissionsForRole(admin.role) };
  }

  /**
   * Re-reads the account rather than trusting the refresh token's claims, so
   * a demotion or a suspension takes effect at the next refresh instead of
   * whenever the last access token happens to expire.
   */
  async refresh(refreshToken: string): Promise<AdminSession> {
    let payload: JwtPayload;
    try {
      payload = await this.jwt.verifyAsync<JwtPayload>(refreshToken, {
        secret: this.config.jwtRefreshSecret,
      });
    } catch {
      throw new UnauthorizedException('That refresh token is not valid.');
    }
    if (payload.role !== 'admin') {
      throw new UnauthorizedException('That token is not a console token.');
    }

    const admin = await this.admins.findById(payload.sub);
    if (!admin || !admin.isActive) {
      throw new UnauthorizedException('This console account is no longer active.');
    }

    return {
      ...(await this.issue(admin)),
      admin,
      permissions: permissionsForRole(admin.role),
    };
  }

  private async issue(admin: AdminUser): Promise<AuthTokens> {
    const payload: JwtPayload = {
      sub: admin.id,
      phone: admin.phone ?? '',
      role: 'admin',
      adminRole: admin.role,
      cityScope: admin.cityScope,
    };

    const [accessToken, refreshToken] = await Promise.all([
      this.jwt.signAsync(payload, {
        secret: this.config.jwtSecret,
        expiresIn: this.config.jwtAccessExpiresIn,
      }),
      this.jwt.signAsync(payload, {
        secret: this.config.jwtRefreshSecret,
        expiresIn: this.config.jwtRefreshExpiresIn,
      }),
    ]);

    return {
      accessToken,
      refreshToken,
      expiresIn: toSeconds(this.config.jwtAccessExpiresIn),
      tokenType: 'Bearer',
    };
  }
}

/** '15m' -> 900. Accepts s, m, h, d, or a bare number of seconds. */
function toSeconds(expression: string): number {
  const match = /^(\d+)([smhd])?$/.exec(expression.trim());
  if (!match) return 900;
  const value = Number.parseInt(match[1] as string, 10);
  const unit = match[2] ?? 's';
  const multipliers: Record<string, number> = { s: 1, m: 60, h: 3600, d: 86400 };
  return value * (multipliers[unit] ?? 1);
}
