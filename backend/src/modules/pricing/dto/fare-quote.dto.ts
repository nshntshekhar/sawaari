import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsIn, IsISO8601, IsInt, IsNumber, IsOptional, IsUUID, Max, Min } from 'class-validator';
import { SUPPORTED_CITIES } from '@sawaari/shared';

export class FareQuoteDto {
  @ApiProperty({ enum: SUPPORTED_CITIES, example: 'Patna' })
  @IsIn(SUPPORTED_CITIES as readonly string[])
  city!: string;

  @ApiProperty({ example: 'a0000001-0000-4000-8000-000000000002' })
  @IsUUID('4')
  vehicleTypeId!: string;

  @ApiProperty({ example: 3.0, description: 'Road distance in kilometres.' })
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(500)
  distanceKm!: number;

  @ApiProperty({ example: 12 })
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(24 * 60)
  durationMinutes!: number;

  @ApiPropertyOptional({ example: 0 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  waitingMinutes?: number;

  @ApiPropertyOptional({ example: 1.0, minimum: 1, maximum: 5 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(1)
  @Max(5)
  surgeMultiplier?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID('4')
  promoCodeId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsISO8601()
  at?: string;
}
