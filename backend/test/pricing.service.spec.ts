import { Test } from '@nestjs/testing';
import { CANONICAL_TRIP, DEMO_IDS, FareRule } from '@sawaari/shared';
import { middayIst, nightIst, useTestEnv } from './test-env';

useTestEnv();

import { PRICING_REPOSITORY, VEHICLE_REPOSITORY } from '../src/common/constants/tokens';
import { AppConfig } from '../src/config/configuration';
import { resetFixtureStore } from '../src/fixtures';
import { PricingService } from '../src/modules/pricing/pricing.service';
import { MockPricingRepository } from '../src/modules/pricing/repositories/mock-pricing.repository';
import { MockVehicleRepository } from '../src/modules/vehicles/repositories/mock-vehicle.repository';
import { MockRouteEstimator } from '../src/modules/pricing/route/mock-route.estimator';
import { ROUTE_ESTIMATOR } from '../src/modules/pricing/route/route-estimator.interface';

/*
 * Anchored to today, not written down: the fixture loader rebases every
 * timestamp onto the current IST day, so a promo's validity window moves with
 * it. See test-env.ts.
 */
/** Midday IST, so the night surcharge never applies unless a test asks for it. */
const MIDDAY_IST = middayIst();
/** 23:30 IST. */
const NIGHT_IST = nightIst();

describe('PricingService', () => {
  let pricing: PricingService;
  let repository: MockPricingRepository;

  beforeEach(async () => {
    resetFixtureStore();

    const moduleRef = await Test.createTestingModule({
      providers: [
        PricingService,
        MockPricingRepository,
        MockVehicleRepository,
        MockRouteEstimator,
        { provide: PRICING_REPOSITORY, useExisting: MockPricingRepository },
        { provide: VEHICLE_REPOSITORY, useExisting: MockVehicleRepository },
        { provide: ROUTE_ESTIMATOR, useExisting: MockRouteEstimator },
        { provide: AppConfig, useValue: { useMockData: true } },
      ],
    }).compile();

    pricing = moduleRef.get(PricingService);
    repository = moduleRef.get(MockPricingRepository);
  });

  const patnaAuto = async (): Promise<FareRule> => {
    const rule = await repository.findFareRule('Patna', DEMO_IDS.vehicleType.auto, MIDDAY_IST);
    expect(rule).not.toBeNull();
    return rule as FareRule;
  };

  describe('the canonical ride', () => {
    // This is the assertion that keeps the app, the mockup and the database
    // telling the same story. seed_data.sql asserts the same numbers in SQL.
    it('prices Gandhi Maidan -> Patna Junction at ₹90, split 40 / 32 / 18', async () => {
      const fare = await pricing.calculateFare({
        city: CANONICAL_TRIP.city,
        vehicleTypeId: DEMO_IDS.vehicleType.auto,
        distanceKm: CANONICAL_TRIP.distanceKm,
        durationMinutes: CANONICAL_TRIP.durationMinutes,
        at: MIDDAY_IST,
      });

      expect(fare.baseFare).toBe(CANONICAL_TRIP.baseFare);
      expect(fare.distanceFare).toBe(CANONICAL_TRIP.distanceFare);
      expect(fare.timeFare).toBe(CANONICAL_TRIP.timeFare);
      expect(fare.waitingCharge).toBe(0);
      expect(fare.nightSurcharge).toBe(0);
      expect(fare.surgeAmount).toBe(0);
      expect(fare.subtotal).toBe(90);
      expect(fare.totalFare).toBe(CANONICAL_TRIP.totalFare);
    });

    it('leaves the driver ₹76.50 after the 15% commission', async () => {
      const commission = await pricing.calculateCommission(
        CANONICAL_TRIP.city,
        DEMO_IDS.vehicleType.auto,
        CANONICAL_TRIP.totalFare,
        MIDDAY_IST,
      );

      expect(commission.commissionPercent).toBe(CANONICAL_TRIP.commissionPercent);
      expect(commission.commissionAmount).toBe(CANONICAL_TRIP.commissionAmount);
      expect(commission.driverEarning).toBe(CANONICAL_TRIP.driverEarning);
      // GST is charged on the platform's commission and does not touch the driver.
      expect(commission.gstOnCommission).toBe(2.43);
      expect(commission.commissionAmount + commission.driverEarning).toBe(CANONICAL_TRIP.totalFare);
    });

    it('quotes every ride type on the Home screen, Auto at ₹90', async () => {
      const estimate = await pricing.estimateRide({
        city: 'Patna',
        pickupLocation: { longitude: 85.1445, latitude: 25.6127 },
        dropLocation: { longitude: 85.1372, latitude: 25.6015 },
        at: MIDDAY_IST,
      });

      expect(estimate.distanceKm).toBe(3);
      expect(estimate.durationMinutes).toBe(12);

      const auto = estimate.quotes.find((quote) => quote.vehicleTypeCode === 'auto');
      expect(auto?.fare.totalFare).toBe(90);
      // Ordered as the ride list renders them.
      expect(estimate.quotes.map((quote) => quote.vehicleTypeCode)).toEqual([
        'bike',
        'auto',
        'cab_mini',
        'cab_sedan',
        'suv',
      ]);
    });
  });

  describe('components', () => {
    it('charges nothing per kilometre inside the base distance', async () => {
      const rule = await patnaAuto();
      const fare = pricing.applyFareRule(
        rule,
        { distanceKm: 0.8, durationMinutes: 4 },
        null,
        MIDDAY_IST,
      );
      expect(fare.distanceFare).toBe(0);
    });

    it('only charges waiting beyond the free minutes', async () => {
      const rule = await patnaAuto();
      const free = pricing.applyFareRule(
        rule,
        { distanceKm: 3, durationMinutes: 12, waitingMinutes: rule.freeWaitingMinutes },
        null,
        MIDDAY_IST,
      );
      const overstayed = pricing.applyFareRule(
        rule,
        { distanceKm: 3, durationMinutes: 12, waitingMinutes: rule.freeWaitingMinutes + 5 },
        null,
        MIDDAY_IST,
      );

      expect(free.waitingCharge).toBe(0);
      expect(overstayed.waitingCharge).toBe(5 * rule.waitingChargePerMinute);
    });

    it('adds the night surcharge inside a window that wraps midnight', async () => {
      const rule = await patnaAuto();
      const day = pricing.applyFareRule(rule, { distanceKm: 3, durationMinutes: 12 }, null, MIDDAY_IST);
      const night = pricing.applyFareRule(rule, { distanceKm: 3, durationMinutes: 12 }, null, NIGHT_IST);

      expect(day.nightSurcharge).toBe(0);
      // 10% of the ₹90 ride subtotal.
      expect(night.nightSurcharge).toBe(9);
      expect(night.totalFare).toBe(99);
    });

    it('multiplies only the ride components by surge', async () => {
      const rule = await patnaAuto();
      const fare = pricing.applyFareRule(
        rule,
        { distanceKm: 3, durationMinutes: 12, surgeMultiplier: 1.3 },
        null,
        MIDDAY_IST,
      );
      expect(fare.surgeAmount).toBe(27);
      expect(fare.totalFare).toBe(117);
    });

    it('never lets a surge multiplier below 1 discount the ride', async () => {
      const rule = await patnaAuto();
      const fare = pricing.applyFareRule(
        rule,
        { distanceKm: 3, durationMinutes: 12, surgeMultiplier: 0.5 },
        null,
        MIDDAY_IST,
      );
      expect(fare.surgeAmount).toBe(0);
      expect(fare.totalFare).toBe(90);
    });

    it('tops up the base fare so the components still add up to a minimum fare', async () => {
      const rule = await patnaAuto();
      const fare = pricing.applyFareRule(
        { ...rule, minimumFare: 120 },
        { distanceKm: 3, durationMinutes: 12 },
        null,
        MIDDAY_IST,
      );

      expect(fare.subtotal).toBe(120);
      expect(
        fare.baseFare + fare.distanceFare + fare.timeFare + fare.waitingCharge +
          fare.nightSurcharge + fare.surgeAmount + fare.platformFee,
      ).toBe(fare.subtotal);
    });
  });

  describe('promo codes', () => {
    it('caps a percentage promo at its maximum discount', async () => {
      const rule = await patnaAuto();
      const promo = await repository.findPromoById(DEMO_IDS.promo.patna20);
      const fare = pricing.applyFareRule(
        rule,
        { distanceKm: 12, durationMinutes: 35 },
        promo,
        MIDDAY_IST,
      );

      // ₹40 base + 11 km x ₹16 + 35 min x ₹1.50 = ₹268.50.
      // 20% of that is ₹53.70, capped at ₹40, leaving ₹228.50 -> ₹229.
      expect(fare.subtotal).toBe(268.5);
      expect(fare.discountAmount).toBe(40);
      expect(fare.totalFare).toBe(229);
    });

    it('ignores a promo below its minimum fare', async () => {
      const rule = await patnaAuto();
      const promo = await repository.findPromoById(DEMO_IDS.promo.sawaari50);
      const fare = pricing.applyFareRule(
        rule,
        { distanceKm: 1, durationMinutes: 4 },
        promo,
        MIDDAY_IST,
      );

      expect(fare.subtotal).toBeLessThan(80);
      expect(fare.discountAmount).toBe(0);
    });

    it('rejects a code that does not exist', async () => {
      await expect(pricing.findPromoByCode('NOPE')).rejects.toMatchObject({
        code: 'SAWAARI_PROMO_INVALID',
      });
    });
  });

  it('refuses to price a city with no fare rule', async () => {
    await expect(
      pricing.calculateFare({
        city: 'Bhagalpur',
        vehicleTypeId: DEMO_IDS.vehicleType.auto,
        distanceKm: 3,
        durationMinutes: 12,
      }),
    ).rejects.toMatchObject({ code: 'SAWAARI_NO_FARE_RULE' });
  });
});
