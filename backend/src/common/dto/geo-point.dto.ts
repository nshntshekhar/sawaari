import { ApiProperty } from '@nestjs/swagger';
import { IsLatitude, IsLongitude } from 'class-validator';

/** Longitude first everywhere, matching ST_MakePoint(lon, lat). */
export class GeoPointDto {
  @ApiProperty({ example: 85.1445, description: 'Longitude, WGS-84' })
  @IsLongitude()
  longitude!: number;

  @ApiProperty({ example: 25.6127, description: 'Latitude, WGS-84' })
  @IsLatitude()
  latitude!: number;
}
