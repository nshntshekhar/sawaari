import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { PAYMENT_METHOD, SUPPORTED_CITIES, TRIP_STATUS } from '@sawaari/shared';
import { GeoPointDto } from '../../../common/dto/geo-point.dto';
import { PaginationQueryDto } from '../../../common/dto/pagination.dto';

export class BookRideDto {
  @ApiProperty({ enum: SUPPORTED_CITIES, example: 'Patna' })
  @IsIn(SUPPORTED_CITIES as readonly string[])
  city!: string;

  @ApiProperty({ example: 'a0000001-0000-4000-8000-000000000002' })
  @IsUUID('4')
  vehicleTypeId!: string;

  @ApiProperty({ example: 'Gandhi Maidan, Patna' })
  @IsString() @MaxLength(500) pickupAddress!: string;

  @ApiProperty({ type: GeoPointDto })
  @ValidateNested() @Type(() => GeoPointDto) pickupLocation!: GeoPointDto;

  @ApiProperty({ example: 'Patna Junction, Patna' })
  @IsString() @MaxLength(500) dropAddress!: string;

  @ApiProperty({ type: GeoPointDto })
  @ValidateNested() @Type(() => GeoPointDto) dropLocation!: GeoPointDto;

  @ApiProperty({ enum: PAYMENT_METHOD, example: 'cash' })
  @IsIn(PAYMENT_METHOD as readonly string[])
  paymentMethod!: 'cash' | 'upi' | 'card' | 'wallet';

  @ApiPropertyOptional({ description: 'Promo the rider selected on the Home screen.' })
  @IsOptional() @IsUUID('4') promoCodeId?: string;
}

export class AcceptTripDto {
  @ApiProperty({ description: 'The vehicle the driver is on right now.' })
  @IsUUID('4')
  vehicleId!: string;
}

export class StartTripDto {
  @ApiProperty({ example: '3457', description: 'The four digits the rider reads out.' })
  @IsString()
  @Length(4, 4)
  @Matches(/^\d{4}$/, { message: 'otp must be four digits' })
  otp!: string;
}

export class CompleteTripDto {
  @ApiProperty({ example: 3.0 })
  @Type(() => Number) @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(500) distanceKm!: number;

  @ApiProperty({ example: 12 })
  @Type(() => Number) @IsInt() @Min(0) @Max(24 * 60) durationMinutes!: number;

  @ApiPropertyOptional({ example: 0 })
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) waitingMinutes?: number;

  @ApiPropertyOptional({ example: 'Patna Junction, Patna' })
  @IsOptional() @IsString() @MaxLength(500) actualDropAddress?: string;

  @ApiPropertyOptional({ type: GeoPointDto })
  @IsOptional() @ValidateNested() @Type(() => GeoPointDto) actualDropLocation?: GeoPointDto;
}

export class CancelTripDto {
  @ApiPropertyOptional({ example: 'Driver is taking too long' })
  @IsOptional() @IsString() @MaxLength(500) reason?: string;
}

export class TripQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: TRIP_STATUS })
  @IsOptional() @IsIn(TRIP_STATUS as readonly string[]) status?: string;

  @ApiPropertyOptional({ description: 'ISO-8601. Trips requested on or after this instant.' })
  @IsOptional() @IsString() fromDate?: string;

  @ApiPropertyOptional({ description: 'ISO-8601. Trips requested on or before this instant.' })
  @IsOptional() @IsString() toDate?: string;
}
