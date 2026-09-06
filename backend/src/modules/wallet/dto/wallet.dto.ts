import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsNumber, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';

export class TopUpWalletDto {
  @ApiProperty({ example: 500, minimum: 10, maximum: 100000 })
  @Type(() => Number) @IsNumber({ maxDecimalPlaces: 2 }) @Min(10) @Max(100000) amount!: number;

  @ApiProperty({
    example: 'TOPUP-8f2c4a',
    description: 'Idempotency key. Re-sending the same reference returns the original row.',
  })
  @IsString() @MaxLength(120) reference!: string;

  @ApiPropertyOptional({ example: 'Wallet top-up via UPI' })
  @IsOptional() @IsString() @MaxLength(240) description?: string;
}

export class WalletModel {
  @ApiProperty() id!: string;
  @ApiProperty({ example: 'driver', enum: ['rider', 'driver'] }) ownerType!: string;
  @ApiProperty() ownerId!: string;
  @ApiProperty({ example: 986.5 }) balance!: number;
  @ApiProperty({ example: 'INR' }) currency!: string;
  @ApiProperty({ example: false }) isLocked!: boolean;
}
