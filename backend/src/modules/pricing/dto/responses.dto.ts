import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

/** Swagger models. The wire shapes live in @sawaari/shared. */

export class FareBreakdownModel {
  @ApiProperty({ example: 40 }) baseFare!: number;
  @ApiProperty({ example: 32 }) distanceFare!: number;
  @ApiProperty({ example: 18 }) timeFare!: number;
  @ApiProperty({ example: 0 }) waitingCharge!: number;
  @ApiProperty({ example: 0 }) nightSurcharge!: number;
  @ApiProperty({ example: 0 }) surgeAmount!: number;
  @ApiProperty({ example: 0 }) platformFee!: number;
  @ApiProperty({ example: 90 }) subtotal!: number;
  @ApiProperty({ example: 0 }) discountAmount!: number;
  @ApiProperty({ example: 90, description: 'Rounded to whole rupees. What the rider pays.' })
  totalFare!: number;
}

export class CommissionBreakdownModel {
  @ApiProperty({ example: 15 }) commissionPercent!: number;
  @ApiProperty({ example: 13.5 }) commissionAmount!: number;
  @ApiProperty({ example: 2.43, description: 'Borne by the platform, not the driver.' })
  gstOnCommission!: number;
  @ApiProperty({ example: 76.5 }) driverEarning!: number;
}

export class FareQuoteModel {
  @ApiProperty() vehicleTypeId!: string;
  @ApiProperty({ example: 'auto' }) vehicleTypeCode!: string;
  @ApiProperty({ example: 'Auto' }) vehicleTypeName!: string;
  @ApiPropertyOptional({ example: 'Quick and easy' }) tagline!: string | null;
  @ApiProperty({ example: 3 }) seatCapacity!: number;
  @ApiProperty({ example: 'auto' }) iconKey!: string;
  @ApiProperty({ example: 4 }) etaMinutes!: number;
  @ApiProperty({ example: 1 }) surgeMultiplier!: number;
  @ApiProperty({ type: FareBreakdownModel }) fare!: FareBreakdownModel;
}

export class RideEstimateModel {
  @ApiProperty({ example: 'Patna' }) city!: string;
  @ApiProperty({ example: 3 }) distanceKm!: number;
  @ApiProperty({ example: 12 }) durationMinutes!: number;
  @ApiProperty({ type: [FareQuoteModel] }) quotes!: FareQuoteModel[];
}

export class PromoCodeModel {
  @ApiProperty() id!: string;
  @ApiProperty({ example: 'SAWAARI50' }) code!: string;
  @ApiProperty({ example: 'Flat ₹50 off' }) title!: string;
  @ApiPropertyOptional() description!: string | null;
  @ApiProperty({ example: 'flat', enum: ['flat', 'percentage'] }) discountType!: string;
  @ApiProperty({ example: 50 }) discountValue!: number;
  @ApiPropertyOptional({ example: null }) maxDiscountAmount!: number | null;
  @ApiProperty({ example: 80 }) minFareAmount!: number;
  @ApiProperty({ example: true }) isActive!: boolean;
}
