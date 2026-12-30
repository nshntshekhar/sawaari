import {
  calculateCommissionFromSetting,
  calculateFareFromRule,
  type CommissionBreakdown,
  type CommissionSetting,
  type FareBreakdown,
  type FareQuote,
  type FareRule,
  haversineKm,
  type IsoDateTime,
  type PromoCode,
  type RideEstimate,
  type SurgeRule,
  type Uuid,
} from '@sawaari/shared';
import type { EstimateRideRequest, IPricingService } from '../types';
import { delay, mockStore } from './store';
import { mockError, notFound } from './errors';

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
/** Straight line to road distance, matching the API's HaversineRouteEstimator. */
const ROAD_FACTOR = 1.4;
const AVERAGE_SPEED_KMPH = 20;
/** Two points count as the same place within this many metres. */
const SAME_PLACE_METRES = 150;

const withinWindow = (from: IsoDateTime, to: IsoDateTime | null, at: number): boolean =>
  Date.parse(from) <= at && (to === null || Date.parse(to) > at);

const hhmm = (value: string): number => {
  const [hours = '0', mins = '0'] = value.split(':');
  return Number.parseInt(hours, 10) * 60 + Number.parseInt(mins, 10);
};

/**
 * Pricing over the fixtures.
 *
 * The arithmetic is the shared calculateFareFromRule, the same function the API
 * uses and the same one backend/test/pricing.parity.spec.ts checks against
 * fn_calculate_fare — so a quote in mock mode is the quote the API would give.
 * What is mocked is only where the rules and the route come from.
 */
export class MockPricingService implements IPricingService {
  async listVehicleTypes() {
    await delay();
    return [...mockStore().vehicleTypes]
      .filter((type) => type.isActive)
      .sort((a, b) => a.displayOrder - b.displayOrder);
  }

  async estimateRide(input: EstimateRideRequest): Promise<RideEstimate> {
    await delay();
    // Honour a caller-supplied instant the way the API does. Without this the
    // mock always prices "now", so a screen or a test that asks for a quote at
    // a particular time gets a different answer from the real service.
    const at = input.at ?? new Date().toISOString();
    const route = this.route(input.pickupLocation, input.dropLocation);
    const promo = input.promoCodeId ? this.promoById(input.promoCodeId) : null;
    const store = mockStore();

    const quotes: FareQuote[] = [];
    for (const type of store.vehicleTypes.filter((t) => t.isActive)) {
      const rule = this.fareRule(input.city, type.id, at);
      if (!rule) continue; // this city does not run this ride type

      const surge = this.surge(input.city, type.id, at);
      const surgeMultiplier = surge?.multiplier ?? 1;

      quotes.push({
        vehicleTypeId: type.id,
        vehicleTypeCode: type.code,
        vehicleTypeName: type.name,
        tagline: type.tagline,
        seatCapacity: type.seatCapacity,
        iconKey: type.iconKey,
        etaMinutes: this.pickupEta(input.pickupLocation),
        surgeMultiplier,
        fare: calculateFareFromRule(
          rule,
          { ...route, surgeMultiplier },
          this.promoApplies(promo, input.city, type.id) ? promo : null,
          at,
        ),
      });
    }

    quotes.sort(
      (a, b) =>
        (store.vehicleTypes.find((t) => t.id === a.vehicleTypeId)?.displayOrder ?? 0) -
        (store.vehicleTypes.find((t) => t.id === b.vehicleTypeId)?.displayOrder ?? 0),
    );

    return { city: input.city, ...route, quotes };
  }

  async validatePromo(code: string): Promise<PromoCode> {
    await delay();
    const promo = mockStore().promoCodes.find(
      (candidate) => candidate.code.toLowerCase() === code.toLowerCase(),
    );
    if (!promo) throw notFound(`Promo code ${code.toUpperCase()}`);

    const now = Date.now();
    if (!promo.isActive || Date.parse(promo.validFrom) > now || Date.parse(promo.validTo) <= now) {
      throw mockError(422, 'SAWAARI_PROMO_INVALID', `Promo code ${promo.code} has expired`);
    }
    return promo;
  }

  // -- used by the mock trip service when a ride completes ------------------

  priceTrip(
    city: string,
    vehicleTypeId: Uuid,
    input: { distanceKm: number; durationMinutes: number; waitingMinutes?: number; surgeMultiplier?: number },
    promoCodeId: Uuid | null,
    at: IsoDateTime,
  ): FareBreakdown {
    const rule = this.fareRule(city, vehicleTypeId, at);
    if (!rule) {
      throw mockError(422, 'SAWAARI_NO_FARE_RULE', `No fare rule for ${city}`);
    }
    return calculateFareFromRule(rule, input, promoCodeId ? this.promoById(promoCodeId) : null, at);
  }

  commissionFor(city: string, vehicleTypeId: Uuid, totalFare: number, at: IsoDateTime): CommissionBreakdown {
    const setting = this.commissionSetting(city, vehicleTypeId, at);
    if (!setting) {
      throw mockError(422, 'SAWAARI_NO_COMMISSION_SETTING', `No commission setting for ${city}`);
    }
    return calculateCommissionFromSetting(setting, totalFare);
  }

  // -- lookups -------------------------------------------------------------

  fareRule(city: string, vehicleTypeId: Uuid, at: IsoDateTime): FareRule | null {
    const moment = Date.parse(at);
    return (
      mockStore()
        .fareRules.filter(
          (rule) =>
            rule.city.toLowerCase() === city.toLowerCase() &&
            rule.vehicleTypeId === vehicleTypeId &&
            rule.isActive &&
            withinWindow(rule.effectiveFrom, rule.effectiveTo, moment),
        )
        .sort((a, b) => Date.parse(b.effectiveFrom) - Date.parse(a.effectiveFrom))[0] ?? null
    );
  }

  private commissionSetting(city: string, vehicleTypeId: Uuid, at: IsoDateTime): CommissionSetting | null {
    const moment = Date.parse(at);
    const specificity = (setting: CommissionSetting): number =>
      (setting.city !== null ? 2 : 0) + (setting.vehicleTypeId !== null ? 1 : 0);

    return (
      mockStore()
        .commissionSettings.filter(
          (setting) =>
            setting.isActive &&
            withinWindow(setting.effectiveFrom, setting.effectiveTo, moment) &&
            (setting.city === null || setting.city.toLowerCase() === city.toLowerCase()) &&
            (setting.vehicleTypeId === null || setting.vehicleTypeId === vehicleTypeId),
        )
        .sort((a, b) => specificity(b) - specificity(a))[0] ?? null
    );
  }

  private surge(city: string, vehicleTypeId: Uuid, at: IsoDateTime): SurgeRule | null {
    const moment = Date.parse(at);
    const localMinutes = (((moment / 60000 + 330) % 1440) + 1440) % 1440;
    const localDay = new Date(moment + IST_OFFSET_MS).getUTCDay();

    return (
      mockStore()
        .surgeRules.filter((rule) => {
          if (!rule.isActive) return false;
          if (rule.city.toLowerCase() !== city.toLowerCase()) return false;
          if (rule.vehicleTypeId !== null && rule.vehicleTypeId !== vehicleTypeId) return false;
          if (rule.dayOfWeek !== null && rule.dayOfWeek !== localDay) return false;
          if (!rule.startTime || !rule.endTime) return true;

          const start = hhmm(rule.startTime);
          const end = hhmm(rule.endTime);
          return start <= end
            ? localMinutes >= start && localMinutes < end
            : localMinutes >= start || localMinutes < end;
        })
        .sort(
          (a, b) =>
            Number(b.vehicleTypeId !== null) - Number(a.vehicleTypeId !== null) ||
            b.multiplier - a.multiplier,
        )[0] ?? null
    );
  }

  private promoById(id: Uuid): PromoCode | null {
    return mockStore().promoCodes.find((promo) => promo.id === id) ?? null;
  }

  private promoApplies(promo: PromoCode | null, city: string, vehicleTypeId: Uuid): PromoCode | null {
    if (!promo) return null;
    if (promo.applicableCities && !promo.applicableCities.some((c) => c.toLowerCase() === city.toLowerCase())) {
      return null;
    }
    if (promo.applicableVehicleTypeIds && !promo.applicableVehicleTypeIds.includes(vehicleTypeId)) {
      return null;
    }
    return promo;
  }

  /**
   * Answers from the seeded routes first, so Gandhi Maidan -> Patna Junction is
   * 3.0 km / 12 min here exactly as it is in the database, and therefore ₹90
   * for an Auto exactly as in the mockup.
   */
  route(
    from: { longitude: number; latitude: number },
    to: { longitude: number; latitude: number },
  ): { distanceKm: number; durationMinutes: number } {
    const isSamePlace = (a: { longitude: number; latitude: number } | null, b: typeof from): boolean =>
      a !== null && haversineKm(a, b) * 1000 <= SAME_PLACE_METRES;

    const seeded = mockStore().trips.find(
      (trip) =>
        isSamePlace(trip.pickupLocation, from) &&
        isSamePlace(trip.dropLocation, to) &&
        trip.distanceKm > 0,
    );
    if (seeded) {
      return { distanceKm: seeded.distanceKm, durationMinutes: seeded.durationMinutes };
    }

    const distanceKm = Math.round(haversineKm(from, to) * ROAD_FACTOR * 10) / 10;
    return {
      distanceKm,
      durationMinutes: Math.max(1, Math.round((distanceKm / AVERAGE_SPEED_KMPH) * 60)),
    };
  }

  private pickupEta(pickup: { longitude: number; latitude: number }): number {
    const nearest = mockStore()
      .drivers.filter((driver) => driver.availability === 'online' && driver.currentLocation)
      .map((driver) => haversineKm(driver.currentLocation as typeof pickup, pickup))
      .sort((a, b) => a - b)[0];

    return nearest === undefined ? 5 : Math.max(1, Math.round((nearest / 20) * 60) + 1);
  }
}
