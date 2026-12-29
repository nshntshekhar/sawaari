import { Body, Controller, Get, HttpCode, HttpStatus, Post } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AdminProfile, AdminSession, JwtPayload } from '@sawaari/shared';
import { ApiDataResponse } from '../../common/decorators/api-data-response.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Public } from '../../common/decorators/public.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { AdminAuthService } from './admin-auth.service';
import {
  AdminLoginDto,
  AdminProfileModel,
  AdminRefreshDto,
  AdminSessionModel,
} from './dto/admin.dto';

@ApiTags('admin')
@Controller('admin/auth')
export class AdminAuthController {
  constructor(private readonly auth: AdminAuthService) {}

  @Public()
  // Stricter than the rider flow: a password endpoint is worth brute-forcing.
  @Throttle({ auth: { limit: 5, ttl: 60_000 } })
  @Post('login')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Sign in to the operations console',
    description:
      'Email and password against admin_users. The returned token carries the admin ' +
      'sub-role and city scope, which together decide what the console may read.',
  })
  @ApiDataResponse(AdminSessionModel)
  async login(@Body() dto: AdminLoginDto): Promise<AdminSession> {
    return this.auth.login(dto);
  }

  @Public()
  @Throttle({ auth: { limit: 20, ttl: 60_000 } })
  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Exchange a console refresh token for a new session',
    description: 'The account is re-read, so a suspension takes effect here.',
  })
  @ApiDataResponse(AdminSessionModel)
  async refresh(@Body() dto: AdminRefreshDto): Promise<AdminSession> {
    return this.auth.refresh(dto.refreshToken);
  }

  @Roles('admin')
  @ApiBearerAuth('bearer')
  @Get('me')
  @ApiOperation({ summary: 'The signed-in operator and everything their role allows' })
  @ApiDataResponse(AdminProfileModel)
  async me(@CurrentUser() caller: JwtPayload): Promise<AdminProfile> {
    return this.auth.profile(caller);
  }
}
