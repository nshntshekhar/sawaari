import type { IsoDateTime, Money, Uuid } from './common';
import type { PromoDiscountType } from './enums';

/** public.fare_rules */
export interface FareRule {
  id: Uuid;
  city: string;
  vehicleTypeId: Uuid;
  baseFare: Money;
  /** Distance included in the base fare. */
  baseDistanceKm: number;
  perKmRate: Money;
  perMinuteRate: Money;
  minimumFare: Money;
  waitingChargePerMinute: Money;
  freeWaitingMinutes: number;
  nightSurchargePercent: number;
  /** 'HH:MM' in Asia/Kolkata. The window may wrap midnight. */
  nightStartTime: string;
  nightEndTime: string;
  platformFee: Money;
  cancellationFee: Money;
  cancellationGraceSeconds: number;
  currency: string;
  effectiveFrom: IsoDateTime;
  effectiveTo: IsoDateTime | null;
  isActive: boolean;
}

/** public.surge_pricing */
export interface SurgeRule {
  id: Uuid;
  city: string;
  vehicleTypeId: Uuid | null;
  zoneName: string;
  multiplier: number;
  dayOfWeek: number | null;
  startTime: string | null;
  endTime: string | null;
  reason: string | null;
  startsAt: IsoDateTime | null;
  endsAt: IsoDateTime | null;
  isActive: boolean;
}

/** public.commission_settings */
export interface CommissionSetting {
  id: Uuid;
  /** null = every city. */
  city: string | null;
  /** null = every vehicle type. */
  vehicleTypeId: Uuid | null;
  commissionPercent: number;
  minCommission: Money;
  maxCommission: Money | null;
  gstPercent: number;
  effectiveFrom: IsoDateTime;
  effectiveTo: IsoDateTime | null;
  isActive: boolean;
}

/** public.promo_codes */
export interface PromoCode {
  id: Uuid;
  code: string;
  title: string;
  description: string | null;
  discountType: PromoDiscountType;
  discountValue: number;
  maxDiscountAmount: Money | null;
  minFareAmount: Money;
  applicableCities: string[] | null;
  applicableVehicleTypeIds: Uuid[] | null;
  firstRideOnly: boolean;
  usageLimitTotal: number | null;
  usageLimitPerUser: number;
  timesUsed: number;
  validFrom: IsoDateTime;
  validTo: IsoDateTime;
  isActive: boolean;
}

/**
 * The composite returned by fn_calculate_fare. Components always add up to
 * `subtotal`; `totalFare` is `subtotal - discountAmount` rounded to whole
 * rupees, which is what the rider is charged.
 */
export interface FareBreakdown {
  baseFare: Money;
  distanceFare: Money;
  timeFare: Money;
  waitingCharge: Money;
  nightSurcharge: Money;
  surgeAmount: Money;
  platformFee: Money;
  subtotal: Money;
  discountAmount: Money;
  totalFare: Money;
}

/** The composite returned by fn_trip_commission. */
export interface CommissionBreakdown {
  commissionPercent: number;
  commissionAmount: Money;
  gstOnCommission: Money;
  driverEarning: Money;
}

export interface FareQuoteInput {
  city: string;
  vehicleTypeId: Uuid;
  distanceKm: number;
  durationMinutes: number;
  waitingMinutes?: number;
  surgeMultiplier?: number;
  promoCodeId?: Uuid | null;
  at?: IsoDateTime;
}

/** One row of the ride-type list on the rider Home screen. */
export interface FareQuote {
  vehicleTypeId: Uuid;
  vehicleTypeCode: string;
  vehicleTypeName: string;
  tagline: string | null;
  seatCapacity: number;
  iconKey: string;
  etaMinutes: number;
  surgeMultiplier: number;
  fare: FareBreakdown;
}

export interface EstimateRideInput {
  city: string;
  pickupLocation: { longitude: number; latitude: number };
  dropLocation: { longitude: number; latitude: number };
  promoCodeId?: Uuid | null;
  at?: IsoDateTime;
}

export interface RideEstimate {
  city: string;
  distanceKm: number;
  durationMinutes: number;
  quotes: FareQuote[];
}
