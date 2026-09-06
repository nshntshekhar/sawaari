import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional, IsString, Length, Matches } from 'class-validator';

export class RequestOtpDto {
  @ApiProperty({ example: '+919431012345', description: 'Indian mobile number in E.164.' })
  @IsString()
  @Matches(/^\+91[6-9]\d{9}$/, { message: 'phone must be an Indian mobile number in E.164, e.g. +919431012345' })
  phone!: string;

  @ApiPropertyOptional({ enum: ['rider', 'driver'], default: 'rider' })
  @IsOptional()
  @IsIn(['rider', 'driver'])
  role?: 'rider' | 'driver';
}

export class VerifyOtpDto {
  @ApiProperty({ example: '+919431012345' })
  @IsString()
  @Matches(/^\+91[6-9]\d{9}$/, { message: 'phone must be an Indian mobile number in E.164' })
  phone!: string;

  @ApiProperty({ example: '0000', description: 'Six digits in production; four in the demo.' })
  @IsString()
  @Length(4, 6)
  @Matches(/^\d+$/, { message: 'otp must be digits' })
  otp!: string;
}

export class RefreshTokenDto {
  @ApiProperty()
  @IsString()
  refreshToken!: string;
}

export class AuthTokensModel {
  @ApiProperty() accessToken!: string;
  @ApiProperty() refreshToken!: string;
  @ApiProperty({ example: 900, description: 'Seconds until accessToken expires.' }) expiresIn!: number;
  @ApiProperty({ example: 'Bearer' }) tokenType!: string;
  @ApiProperty({ example: 'rider', enum: ['rider', 'driver', 'admin'] }) role!: string;
}
