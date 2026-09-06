import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsIn, IsISO8601, IsOptional, IsUUID, ValidateNested } from 'class-validator';
import { SUPPORTED_CITIES } from '@sawaari/shared';
import { GeoPointDto } from '../../../common/dto/geo-point.dto';

export class EstimateRideDto {
  @ApiProperty({ enum: SUPPORTED_CITIES, example: 'Patna' })
  @IsIn(SUPPORTED_CITIES as readonly string[])
  city!: string;

  @ApiProperty({ type: GeoPointDto })
  @ValidateNested()
  @Type(() => GeoPointDto)
  pickupLocation!: GeoPointDto;

  @ApiProperty({ type: GeoPointDto })
  @ValidateNested()
  @Type(() => GeoPointDto)
  dropLocation!: GeoPointDto;

  @ApiPropertyOptional({ description: 'Apply this promo to every quote in the list.' })
  @IsOptional()
  @IsUUID('4')
  promoCodeId?: string;

  @ApiPropertyOptional({ description: 'Price as at this instant. Defaults to now.' })
  @IsOptional()
  @IsISO8601()
  at?: string;
}
