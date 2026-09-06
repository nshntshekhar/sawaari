import { Injectable, UnauthorizedException } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { JwtPayload } from '@sawaari/shared';
import { AppConfig } from '../../../config/configuration';

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy, 'jwt') {
  constructor(config: AppConfig) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: config.jwtSecret,
    });
  }

  /** Whatever this returns becomes request.user, typed as JwtPayload. */
  validate(payload: JwtPayload): JwtPayload {
    if (!payload?.sub || !payload.role) {
      throw new UnauthorizedException('Malformed token');
    }
    return payload;
  }
}
