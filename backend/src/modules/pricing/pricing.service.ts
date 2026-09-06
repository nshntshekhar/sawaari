import { Inject, Injectable } from '@nestjs/common';
import {
  calculateCommissionFromSetting,
  calculateFareFromRule,
  CommissionBreakdown,
  FareBreakdown,
  FareQuote,
  FareQuoteInput,
  FareRule,
  IsoDateTime,
  PromoCode,
  RideEstimate,
  Uuid,
} from '@sawaari/shared';
import { PRICING_REPOSITORY, VEHICLE_REPOSITORY } from '../../common/constants/tokens';
import { IPricingRepository, IVehicleRepository } from '../../common/interfaces';
import { DomainError } from '../../common/errors/domain.error';
import { ROUTE_ESTIMATOR, IRouteEstimator } from './route/route-estimator.interface';
import { EstimateRideDto } from './dto/estimate-ride.dto';

/**
 * The application's copy of the database's pricing arithmetic.
 *
 * fn_calculate_fare and fn_trip_commission in database/schema.sql are
 * authoritative — they run on completion and nothing can bypass them. This
 * service exists so a quote shown before the ride matches the fare charged
 * after it. test/pricing.service.spec.ts asserts the two agree on the
 * canonical ride: ₹40 + ₹32 + ₹18 = ₹90, and ₹76.50 to the driver.
 *
 * Change a formula here and change it there in the same commit.
 */
@Injectable()
export class PricingService {
  constructor(
    @Inject(PRICING_REPOSITORY) private readonly pricing: IPricingRepository,
    @Inject(VEHICLE_REPOSITORY) private readonly vehicles: IVehicleRepository,
    @Inject(ROUTE_ESTIMATOR) private readonly routes: IRouteEstimator,
  ) {}

  /** Mirrors fn_calculate_fare. */
  async calculateFare(input: FareQuoteInput): Promise<FareBreakdown> {
    const at = input.at ?? new Date().toISOString();
    const rule = await this.pricing.findFareRule(input.city, input.vehicleTypeId, at);
    if (!rule) throw DomainError.noFareRule(input.city, input.vehicleTypeId);

    const promo = input.promoCodeId ? await this.pricing.findPromoById(input.promoCodeId) : null;
    return this.applyFareRule(rule, input, promo, at);
  }

  /**
   * Pure function over an already-resolved rule, delegating to the shared
   * formula so the API and the app's mock services cannot compute differently.
   * Separated so the unit tests can drive it with the seeded Patna/Auto rule
   * and no repository at all.
   */
  applyFareRule(
    rule: FareRule,
    input: Pick<
      FareQuoteInput,
      'distanceKm' | 'durationMinutes' | 'waitingMinutes' | 'surgeMultiplier'
    >,
    promo: PromoCode | null,
    at: IsoDateTime,
  ): FareBreakdown {
    return calculateFareFromRule(
      rule,
      {
        distanceKm: input.distanceKm,
        durationMinutes: input.durationMinutes,
        waitingMinutes: input.waitingMinutes,
        surgeMultiplier: input.surgeMultiplier,
      },
      promo,
      at,
    );
  }

  /** Mirrors fn_trip_commission. */
  async calculateCommission(
    city: string,
    vehicleTypeId: Uuid,
    totalFare: number,
    at?: IsoDateTime,
  ): Promise<CommissionBreakdown> {
    const setting = await this.pricing.findCommissionSetting(city, vehicleTypeId, at);
    if (!setting) throw DomainError.noCommissionSetting(city, vehicleTypeId);
    return calculateCommissionFromSetting(setting, totalFare);
  }

  /** The ride-type list on the rider Home screen: one quote per vehicle type. */
  async estimateRide(input: EstimateRideDto): Promise<RideEstimate> {
    const at = input.at ?? new Date().toISOString();
    const route = await this.routes.estimate(input.pickupLocation, input.dropLocation);
    const rules = await this.pricing.listFareRules(input.city, at);
    const types = await this.vehicles.listVehicleTypes();
    const promo = input.promoCodeId ? await this.pricing.findPromoById(input.promoCodeId) : null;

    const quotes: FareQuote[] = [];

    for (const type of types.filter((t) => t.isActive)) {
      const rule = rules.find((r) => r.vehicleTypeId === type.id);
      if (!rule) continue; // this city does not run this vehicle type

      const surge = await this.pricing.findActiveSurge(input.city, type.id, at);
      const surgeMultiplier = surge?.multiplier ?? 1;
      const applicablePromo = promo && this.promoApplies(promo, input.city, type.id) ? promo : null;

      quotes.push({
        vehicleTypeId: type.id,
        vehicleTypeCode: type.code,
        vehicleTypeName: type.name,
        tagline: type.tagline,
        seatCapacity: type.seatCapacity,
        iconKey: type.iconKey,
        etaMinutes: await this.routes.pickupEtaMinutes(input.pickupLocation, type.id),
        surgeMultiplier,
        fare: this.applyFareRule(
          rule,
          {
            distanceKm: route.distanceKm,
            durationMinutes: route.durationMinutes,
            waitingMinutes: 0,
            surgeMultiplier,
          },
          applicablePromo,
          at,
        ),
      });
    }

    quotes.sort((a, b) => {
      const orderA = types.find((t) => t.id === a.vehicleTypeId)?.displayOrder ?? 0;
      const orderB = types.find((t) => t.id === b.vehicleTypeId)?.displayOrder ?? 0;
      return orderA - orderB;
    });

    return {
      city: input.city,
      distanceKm: route.distanceKm,
      durationMinutes: route.durationMinutes,
      quotes,
    };
  }

  async findPromoByCode(code: string): Promise<PromoCode> {
    const promo = await this.pricing.findPromoByCode(code);
    if (!promo) throw DomainError.promoInvalid(`Promo code ${code.toUpperCase()} is not valid`);
    const now = Date.now();
    if (!promo.isActive || Date.parse(promo.validFrom) > now || Date.parse(promo.validTo) <= now) {
      throw DomainError.promoInvalid(`Promo code ${promo.code} has expired`);
    }
    if (promo.usageLimitTotal !== null && promo.timesUsed >= promo.usageLimitTotal) {
      throw DomainError.promoInvalid(`Promo code ${promo.code} has been fully claimed`);
    }
    return promo;
  }

  async listFareRules(city: string): Promise<FareRule[]> {
    return this.pricing.listFareRules(city);
  }

  // -- internals -----------------------------------------------------------

  private promoApplies(promo: PromoCode, city: string, vehicleTypeId: Uuid): boolean {
    if (promo.applicableCities && !promo.applicableCities.some((c) => c.toLowerCase() === city.toLowerCase())) {
      return false;
    }
    if (promo.applicableVehicleTypeIds && !promo.applicableVehicleTypeIds.includes(vehicleTypeId)) {
      return false;
    }
    return true;
  }

}
