import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsIn,
  IsISO8601,
  IsInt,
  IsNumber,
  IsOptional,
  IsUUID,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';
import { GeoPointDto } from '../../../common/dto/geo-point.dto';

export class SetAvailabilityDto {
  @ApiProperty({ enum: ['online', 'offline'] })
  @IsIn(['online', 'offline'])
  availability!: 'online' | 'offline';
}

export class UpdateLocationDto {
  @ApiProperty({ type: GeoPointDto })
  @ValidateNested()
  @Type(() => GeoPointDto)
  location!: GeoPointDto;

  @ApiPropertyOptional({ minimum: 0, maximum: 360 })
  @IsOptional() @Type(() => Number) @IsNumber() @Min(0) @Max(360) bearing?: number;

  @ApiPropertyOptional({ minimum: 0 })
  @IsOptional() @Type(() => Number) @IsNumber() @Min(0) speedKmph?: number;

  @ApiPropertyOptional({ minimum: 0 })
  @IsOptional() @Type(() => Number) @IsNumber() @Min(0) accuracyMetres?: number;

  @ApiPropertyOptional()
  @IsOptional() @IsISO8601() recordedAt?: string;
}

export class NearbyDriversQueryDto {
  @ApiProperty({ example: 85.1445 })
  @Type(() => Number) @IsNumber() longitude!: number;

  @ApiProperty({ example: 25.6127 })
  @Type(() => Number) @IsNumber() latitude!: number;

  @ApiProperty() @IsUUID('4') vehicleTypeId!: string;

  @ApiPropertyOptional({ default: 3000, maximum: 20000 })
  @IsOptional() @Type(() => Number) @IsInt() @Min(100) @Max(20000) radiusMetres: number = 3000;

  @ApiPropertyOptional({ default: 10, maximum: 50 })
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(50) limit: number = 10;
}

export class DriverProfileModel {
  @ApiProperty() id!: string;
  @ApiProperty({ example: 'Suresh Yadav' }) fullName!: string;
  @ApiProperty({ example: '+919835501234' }) phone!: string;
  @ApiProperty({ example: 5 }) ratingAverage!: number;
  @ApiProperty({ example: 1240 }) totalTrips!: number;
  @ApiPropertyOptional({ description: 'Active vehicle with its ride type, or null.' })
  vehicle!: unknown;
}
