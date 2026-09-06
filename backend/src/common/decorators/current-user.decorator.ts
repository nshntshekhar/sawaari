import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import { Request } from 'express';
import { JwtPayload } from '@sawaari/shared';

export interface AuthenticatedRequest extends Request {
  user?: JwtPayload;
}

/**
 * Injects the verified JWT payload. Present on every guarded route; the guard
 * has already rejected the request if it is not.
 */
export const CurrentUser = createParamDecorator(
  (field: keyof JwtPayload | undefined, context: ExecutionContext) => {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const user = request.user as JwtPayload;
    return field ? user?.[field] : user;
  },
);
