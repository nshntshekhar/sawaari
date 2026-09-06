import { round2, roundRupees } from './money';
import type { IsoDateTime, Money } from './types/common';
import type {
  CommissionBreakdown,
  CommissionSetting,
  FareBreakdown,
  FareRule,
  PromoCode,
} from './types/pricing';

const IST_OFFSET_MINUTES = 5 * 60 + 30;

/**
 * The fare formula, in one place.
 *
 * This mirrors fn_calculate_fare in database/schema.sql, which is
 * authoritative — it prices every trip on completion and nothing can bypass
 * it. It lives in the shared package so the API's PricingService and the app's
 * mock services compute identically; backend/test/pricing.parity.spec.ts
 * asserts this function and the SQL agree across a table of cases.
 *
 * Change a line here and change fn_calculate_fare in the same commit.
 */
export function calculateFareFromRule(
  rule: FareRule,
  input: {
    distanceKm: number;
    durationMinutes: number;
    waitingMinutes?: number;
    surgeMultiplier?: number;
  },
  promo: PromoCode | null,
  at: IsoDateTime,
): FareBreakdown {
  const billableKm = Math.max((input.distanceKm ?? 0) - rule.baseDistanceKm, 0);
  const minutes = Math.max(input.durationMinutes ?? 0, 0);
  const chargeableWaiting = Math.max((input.waitingMinutes ?? 0) - rule.freeWaitingMinutes, 0);

  let baseFare = rule.baseFare;
  const distanceFare = round2(billableKm * rule.perKmRate);
  const timeFare = round2(minutes * rule.perMinuteRate);
  const waitingCharge = round2(chargeableWaiting * rule.waitingChargePerMinute);

  const rideSubtotal = round2(baseFare + distanceFare + timeFare + waitingCharge);

  const nightSurcharge =
    rule.nightSurchargePercent > 0 && isNightAt(at, rule.nightStartTime, rule.nightEndTime)
      ? round2((rideSubtotal * rule.nightSurchargePercent) / 100)
      : 0;

  const surgeMultiplier = Math.max(input.surgeMultiplier ?? 1, 1);
  const surgeAmount = round2(rideSubtotal * (surgeMultiplier - 1));
  const platformFee = rule.platformFee;

  let subtotal = round2(rideSubtotal + nightSurcharge + surgeAmount + platformFee);

  // A minimum fare tops up the base component, so the components on the
  // breakdown card still add up to the subtotal the rider is shown.
  if (subtotal < rule.minimumFare) {
    baseFare = round2(baseFare + (rule.minimumFare - subtotal));
    subtotal = rule.minimumFare;
  }

  const discountAmount = promo ? promoDiscount(promo, subtotal, at) : 0;

  return {
    baseFare,
    distanceFare,
    timeFare,
    waitingCharge,
    nightSurcharge,
    surgeAmount,
    platformFee,
    subtotal,
    discountAmount,
    // Riders are charged whole rupees.
    totalFare: Math.max(roundRupees(subtotal - discountAmount), 0),
  };
}

/** Mirrors fn_trip_commission. */
export function calculateCommissionFromSetting(
  setting: CommissionSetting,
  totalFare: Money,
): CommissionBreakdown {
  let commissionAmount = round2((totalFare * setting.commissionPercent) / 100);
  commissionAmount = Math.max(commissionAmount, setting.minCommission);
  if (setting.maxCommission !== null) {
    commissionAmount = Math.min(commissionAmount, setting.maxCommission);
  }
  commissionAmount = round2(Math.min(commissionAmount, totalFare));

  return {
    commissionPercent: setting.commissionPercent,
    commissionAmount,
    // GST on the platform's commission is borne by the platform, so it does not
    // reduce the driver's take-home.
    gstOnCommission: round2((commissionAmount * setting.gstPercent) / 100),
    driverEarning: round2(totalFare - commissionAmount),
  };
}

export function promoDiscount(promo: PromoCode, subtotal: Money, at: IsoDateTime): Money {
  const now = Date.parse(at);
  if (!promo.isActive || Date.parse(promo.validFrom) > now || Date.parse(promo.validTo) <= now) {
    return 0;
  }
  if (subtotal < promo.minFareAmount) return 0;

  let discount =
    promo.discountType === 'flat'
      ? promo.discountValue
      : round2((subtotal * promo.discountValue) / 100);

  if (promo.maxDiscountAmount !== null) discount = Math.min(discount, promo.maxDiscountAmount);
  return round2(Math.min(discount, subtotal));
}

/**
 * Night windows are expressed in Asia/Kolkata and may wrap midnight
 * (23:00 -> 05:00), matching the check inside fn_calculate_fare.
 */
export function isNightAt(at: IsoDateTime, start: string, end: string): boolean {
  const local = (((Date.parse(at) / 60000 + IST_OFFSET_MINUTES) % 1440) + 1440) % 1440;
  const startMinutes = hhmmToMinutes(start);
  const endMinutes = hhmmToMinutes(end);
  return startMinutes <= endMinutes
    ? local >= startMinutes && local < endMinutes
    : local >= startMinutes || local < endMinutes;
}

export function hhmmToMinutes(hhmm: string): number {
  const [hours = '0', mins = '0'] = hhmm.split(':');
  return Number.parseInt(hours, 10) * 60 + Number.parseInt(mins, 10);
}

/** Straight-line distance in kilometres. */
export function haversineKm(
  from: { longitude: number; latitude: number },
  to: { longitude: number; latitude: number },
): number {
  const earthRadiusKm = 6371;
  const toRad = (deg: number): number => (deg * Math.PI) / 180;
  const dLat = toRad(to.latitude - from.latitude);
  const dLon = toRad(to.longitude - from.longitude);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(from.latitude)) * Math.cos(toRad(to.latitude)) * Math.sin(dLon / 2) ** 2;
  return 2 * earthRadiusKm * Math.asin(Math.min(1, Math.sqrt(a)));
}
