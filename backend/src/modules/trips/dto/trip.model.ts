import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

/** Swagger model for a trip as the rider and driver apps receive it. */
export class TripModel {
  @ApiProperty() id!: string;
  @ApiProperty({ example: 'SWR-PAT001' }) tripCode!: string;
  @ApiProperty({ example: 'requested' }) status!: string;
  @ApiProperty({ example: 'Patna' }) city!: string;
  @ApiProperty({ example: 'Gandhi Maidan, Patna' }) pickupAddress!: string;
  @ApiProperty({ example: 'Patna Junction, Patna' }) dropAddress!: string;
  @ApiPropertyOptional({
    example: '3457',
    description: 'Present for the rider only. Stripped from every driver-facing response.',
  })
  otp?: string;
  @ApiProperty({ example: 3 }) distanceKm!: number;
  @ApiProperty({ example: 12 }) durationMinutes!: number;
  @ApiProperty({ example: 90 }) totalFare!: number;
  @ApiProperty({ example: 76.5 }) driverEarning!: number;
  @ApiProperty({ example: 'cash' }) paymentMethod!: string;
  @ApiProperty({ example: 'pending' }) paymentStatus!: string;
}

export class EarningsSummaryModel {
  @ApiProperty() driverId!: string;
  @ApiProperty({ example: 'today' }) period!: string;
  @ApiProperty({ example: 12 }) tripsCount!: number;
  @ApiProperty({ example: 50.8 }) distanceKm!: number;
  @ApiProperty({ example: 1397 }) grossFare!: number;
  @ApiProperty({ example: 209.55 }) commission!: number;
  @ApiProperty({ example: 1187.45 }) netTripEarning!: number;
  @ApiProperty({ example: 10 }) tips!: number;
  @ApiProperty({ example: 1197.45 }) totalTakeHome!: number;
  @ApiProperty({ example: 949 }) cashCollected!: number;
  @ApiProperty({ example: 248.45 }) settlementDue!: number;
}
