import { Body, Controller, Get, HttpCode, HttpStatus, Post } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { AuthSession, AuthTokens, JwtPayload, RequestOtpResult } from '@sawaari/shared';
import { ApiDataResponse } from '../../common/decorators/api-data-response.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Public } from '../../common/decorators/public.decorator';
import { AuthService } from './auth.service';
import { AuthTokensModel, RefreshTokenDto, RequestOtpDto, VerifyOtpDto } from './dto/auth.dto';

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Public()
  // Tighter than the global limit: this endpoint sends SMS and costs money.
  @Throttle({ auth: { limit: 5, ttl: 60_000 } })
  @Post('otp/request')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Send a login code to a phone number',
    description: 'While USE_MOCK_DATA is on the code is 0000 and comes back as `devOtp`.',
  })
  async requestOtp(@Body() dto: RequestOtpDto): Promise<RequestOtpResult> {
    return this.auth.requestOtp(dto);
  }

  @Public()
  @Throttle({ auth: { limit: 10, ttl: 60_000 } })
  @Post('otp/verify')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Exchange a login code for tokens' })
  @ApiDataResponse(AuthTokensModel)
  async verifyOtp(@Body() dto: VerifyOtpDto): Promise<AuthSession> {
    return this.auth.verifyOtp(dto);
  }

  @Public()
  @Throttle({ auth: { limit: 20, ttl: 60_000 } })
  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Exchange a refresh token for a new access token' })
  @ApiDataResponse(AuthTokensModel)
  async refresh(@Body() dto: RefreshTokenDto): Promise<AuthTokens> {
    return this.auth.refresh(dto.refreshToken);
  }

  @Get('me')
  @ApiOperation({ summary: 'Who the bearer token belongs to' })
  async me(@CurrentUser() caller: JwtPayload): Promise<AuthSession> {
    return this.auth.profileFor(caller);
  }
}
