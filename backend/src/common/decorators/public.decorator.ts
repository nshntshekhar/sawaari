import { SetMetadata } from '@nestjs/common';

export const IS_PUBLIC_KEY = 'sawaari:isPublic';

/** Opts a route out of JwtAuthGuard. Used by /auth and /health only. */
export const Public = (): MethodDecorator & ClassDecorator => SetMetadata(IS_PUBLIC_KEY, true);
