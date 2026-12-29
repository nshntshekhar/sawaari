import { Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import {
  AuthSession,
  AuthTokens,
  JwtPayload,
  RequestOtpResult,
} from '@sawaari/shared';
import { AppConfig } from '../../config/configuration';
import { DomainError } from '../../common/errors/domain.error';
import { DriversService } from '../drivers/drivers.service';
import { UsersService } from '../users/users.service';
import { RequestOtpDto, VerifyOtpDto } from './dto/auth.dto';

/** How long a login OTP stays valid. */
const OTP_TTL_MS = 5 * 60 * 1000;

/**
 * Phone-and-OTP authentication, which is how ride-hailing signs people in.
 *
 * The token issuing, the refresh flow and the guard are production-real. What
 * is not yet real is delivery: there is no SMS provider wired in, so while
 * USE_MOCK_DATA is on the OTP is a fixed 0000 and is returned in the response
 * so the demo can log in. That is the one behaviour that changes with the
 * switch, and it is confined to this file.
 */
@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);
  private readonly pending = new Map<string, { otp: string; expiresAt: number }>();

  constructor(
    private readonly users: UsersService,
    private readonly drivers: DriversService,
    private readonly jwt: JwtService,
    private readonly config: AppConfig,
  ) {}

  async requestOtp(dto: RequestOtpDto): Promise<RequestOtpResult> {
    const user = await this.users.findByPhone(dto.phone);
    if (!user) throw DomainError.notFound('Account for', dto.phone);

    const otp = this.config.useMockData ? '0000' : this.randomOtp();
    const expiresAt = Date.now() + OTP_TTL_MS;
    this.pending.set(dto.phone, { otp, expiresAt });

    if (this.config.useMockData) {
      this.logger.warn({ phone: dto.phone }, 'Mock mode: OTP is 0000 and is returned in the response');
    } else {
      // TODO: hand off to the SMS provider. Deliberately not stubbed silently.
      this.logger.log({ phone: dto.phone }, 'OTP generated; SMS delivery is not wired in yet');
    }

    return {
      phone: dto.phone,
      expiresAt: new Date(expiresAt).toISOString(),
      ...(this.config.useMockData ? { devOtp: otp } : {}),
    };
  }

  async verifyOtp(dto: VerifyOtpDto): Promise<AuthSession> {
    const pending = this.pending.get(dto.phone);
    if (!pending || pending.expiresAt < Date.now()) {
      throw new UnauthorizedException('That code has expired. Request a new one.');
    }
    if (pending.otp !== dto.otp) {
      throw new UnauthorizedException('That code is not correct.');
    }
    this.pending.delete(dto.phone);

    const user = await this.users.findByPhone(dto.phone);
    if (!user) throw DomainError.notFound('Account for', dto.phone);
    if (user.status !== 'active') {
      throw new UnauthorizedException('This account is not active. Contact support.');
    }

    await this.users.update(user.id, {});
    const driver = await this.drivers.findByUserId(user.id);
    const role: JwtPayload['role'] = driver ? 'driver' : 'rider';

    return {
      ...(await this.issue({
        sub: user.id,
        phone: user.phone,
        role,
        ...(driver ? { driverId: driver.id } : {}),
      })),
      user,
      driver,
      role,
    };
  }

  async refresh(refreshToken: string): Promise<AuthTokens> {
    let payload: JwtPayload;
    try {
      payload = await this.jwt.verifyAsync<JwtPayload>(refreshToken, {
        secret: this.config.jwtRefreshSecret,
      });
    } catch {
      throw new UnauthorizedException('That refresh token is not valid.');
    }

    // Console tokens refresh at /admin/auth/refresh, which re-reads the
    // account. Letting them through here would mint an admin token from
    // claims alone and skip that check.
    if (payload.role === 'admin') {
      throw new UnauthorizedException('Console sessions refresh at /admin/auth/refresh.');
    }

    return this.issue({
      sub: payload.sub,
      phone: payload.phone,
      role: payload.role,
      ...(payload.driverId ? { driverId: payload.driverId } : {}),
    });
  }

  async profileFor(caller: JwtPayload): Promise<AuthSession> {
    // An admin's `sub` is an admin_users id, which has no row in users.
    if (caller.role === 'admin') {
      throw new UnauthorizedException('Console operators read their profile at /admin/auth/me.');
    }
    const user = await this.users.findOne(caller.sub);
    const driver = caller.driverId ? await this.drivers.findOne(caller.driverId) : null;
    return {
      accessToken: '',
      refreshToken: '',
      expiresIn: 0,
      tokenType: 'Bearer',
      user,
      driver,
      role: caller.role,
    };
  }

  private async issue(payload: JwtPayload): Promise<AuthTokens> {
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
      expiresIn: this.toSeconds(this.config.jwtAccessExpiresIn),
      tokenType: 'Bearer',
    };
  }

  private randomOtp(): string {
    return String(Math.floor(100000 + Math.random() * 900000));
  }

  /** '15m' -> 900. Accepts s, m, h, d, or a bare number of seconds. */
  private toSeconds(expression: string): number {
    const match = /^(\d+)([smhd])?$/.exec(expression.trim());
    if (!match) return 900;
    const value = Number.parseInt(match[1] as string, 10);
    const unit = match[2] ?? 's';
    const multipliers: Record<string, number> = { s: 1, m: 60, h: 3600, d: 86400 };
    return value * (multipliers[unit] ?? 1);
  }

  /** Test helper: drop every pending OTP. */
  clearPending(): void {
    this.pending.clear();
  }
}
