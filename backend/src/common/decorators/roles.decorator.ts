import { SetMetadata } from '@nestjs/common';
import { JwtPayload } from '@sawaari/shared';

export const ROLES_KEY = 'sawaari:roles';

export type AppRole = JwtPayload['role'];

/** Restricts a route to the listed roles. Enforced by RolesGuard. */
export const Roles = (...roles: AppRole[]): MethodDecorator & ClassDecorator =>
  SetMetadata(ROLES_KEY, roles);
