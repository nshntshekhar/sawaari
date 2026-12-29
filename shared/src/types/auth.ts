import type { IsoDateTime, Uuid } from './common';
import type { ActorType, AdminRole } from './enums';
import type { Driver } from './driver';
import type { User } from './user';

/** Who the caller is, as carried in the JWT. */
export interface JwtPayload {
  /** users.id, or admin_users.id when role is 'admin'. */
  sub: Uuid;
  phone: string;
  role: Extract<ActorType, 'rider' | 'driver' | 'admin'>;
  /** drivers.id, present only when role is 'driver'. */
  driverId?: Uuid;
  /**
   * admin_users.role, present only when role is 'admin'. The sub-role decides
   * which console endpoints the token opens; see ADMIN_ROLE_PERMISSIONS.
   */
  adminRole?: AdminRole;
  /** admin_users.city_scope. Null or absent means every city. */
  cityScope?: string[] | null;
  iat?: number;
  exp?: number;
}

export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
  /** Seconds until accessToken expires. */
  expiresIn: number;
  tokenType: 'Bearer';
}

export interface AuthSession extends AuthTokens {
  user: User;
  driver: Driver | null;
  role: JwtPayload['role'];
}

export interface RequestOtpInput {
  phone: string;
  role?: JwtPayload['role'];
}

export interface RequestOtpResult {
  phone: string;
  expiresAt: IsoDateTime;
  /** Only ever populated when USE_MOCK_DATA is on, so the demo can log in. */
  devOtp?: string;
}

export interface VerifyOtpInput {
  phone: string;
  otp: string;
}

export interface RefreshTokenInput {
  refreshToken: string;
}
