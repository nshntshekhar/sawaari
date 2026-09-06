import { Test } from '@nestjs/testing';
import { Client } from 'pg';
import { DEMO_IDS, FareBreakdown } from '@sawaari/shared';
import { useTestEnv } from './test-env';

useTestEnv();

import { PRICING_REPOSITORY, VEHICLE_REPOSITORY } from '../src/common/constants/tokens';
import { AppConfig } from '../src/config/configuration';
import { resetFixtureStore } from '../src/fixtures';
import { PricingService } from '../src/modules/pricing/pricing.service';
import { MockPricingRepository } from '../src/modules/pricing/repositories/mock-pricing.repository';
import { MockRouteEstimator } from '../src/modules/pricing/route/mock-route.estimator';
import { ROUTE_ESTIMATOR } from '../src/modules/pricing/route/route-estimator.interface';
import { MockVehicleRepository } from '../src/modules/vehicles/repositories/mock-vehicle.repository';

/**
 * Proves PricingService and fn_calculate_fare agree.
 *
 * The database is authoritative — it prices every trip on completion — so a
 * quote the app shows must equal what the trigger will write, or riders see one
 * number and get charged another. Anything that drifts shows up here.
 *
 * Opt in by pointing DATABASE_URL at a database loaded with schema.sql and
 * seed_data.sql; the suite skips itself otherwise so CI without Postgres still
 * runs green.
 *
 *   DATABASE_URL=postgres://sawaari@localhost:5432/sawaari npm test
 */
const DATABASE_URL = process.env.PARITY_DATABASE_URL ?? '';
const describeIfDb = DATABASE_URL ? describe : describe.skip;

interface Case {
  label: string;
  city: string;
  vehicleTypeId: string;
  distanceKm: number;
  durationMinutes: number;
  waitingMinutes?: number;
  surgeMultiplier?: number;
  promoCodeId?: string | null;
  at: string;
}

const CASES: Case[] = [
  { label: 'the canonical ride', city: 'Patna', vehicleTypeId: DEMO_IDS.vehicleType.auto, distanceKm: 3, durationMinutes: 12, at: '2026-09-06T06:30:00.000Z' },
  { label: 'inside the base distance', city: 'Patna', vehicleTypeId: DEMO_IDS.vehicleType.auto, distanceKm: 0.6, durationMinutes: 3, at: '2026-09-06T06:30:00.000Z' },
  { label: 'a long ride', city: 'Patna', vehicleTypeId: DEMO_IDS.vehicleType.cabSedan, distanceKm: 28.4, durationMinutes: 71, at: '2026-09-06T06:30:00.000Z' },
  { label: 'with waiting time', city: 'Patna', vehicleTypeId: DEMO_IDS.vehicleType.auto, distanceKm: 5.2, durationMinutes: 21, waitingMinutes: 11, at: '2026-09-06T06:30:00.000Z' },
  { label: 'at night', city: 'Patna', vehicleTypeId: DEMO_IDS.vehicleType.cabMini, distanceKm: 7.5, durationMinutes: 24, at: '2026-09-06T18:20:00.000Z' },
  { label: 'in surge', city: 'Patna', vehicleTypeId: DEMO_IDS.vehicleType.auto, distanceKm: 4.4, durationMinutes: 19, surgeMultiplier: 1.4, at: '2026-09-06T06:30:00.000Z' },
  { label: 'below the minimum fare', city: 'Patna', vehicleTypeId: DEMO_IDS.vehicleType.cabMini, distanceKm: 0.4, durationMinutes: 2, at: '2026-09-06T06:30:00.000Z' },
  { label: 'with a flat promo', city: 'Patna', vehicleTypeId: DEMO_IDS.vehicleType.auto, distanceKm: 6.1, durationMinutes: 23, promoCodeId: DEMO_IDS.promo.sawaari50, at: '2026-09-06T06:30:00.000Z' },
  { label: 'with a capped percentage promo', city: 'Patna', vehicleTypeId: DEMO_IDS.vehicleType.cabSedan, distanceKm: 14.2, durationMinutes: 41, promoCodeId: DEMO_IDS.promo.patna20, at: '2026-09-06T06:30:00.000Z' },
  { label: 'a bike in Gaya', city: 'Gaya', vehicleTypeId: DEMO_IDS.vehicleType.bike, distanceKm: 3.9, durationMinutes: 14, at: '2026-09-06T06:30:00.000Z' },
  { label: 'an auto in Muzaffarpur at night with surge', city: 'Muzaffarpur', vehicleTypeId: DEMO_IDS.vehicleType.auto, distanceKm: 9.3, durationMinutes: 31, surgeMultiplier: 1.25, at: '2026-09-06T20:05:00.000Z' },
];

describeIfDb('PricingService parity with fn_calculate_fare', () => {
  let pricing: PricingService;
  let db: Client;

  beforeAll(async () => {
    resetFixtureStore();
    db = new Client({ connectionString: DATABASE_URL });
    await db.connect();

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
  });

  afterAll(async () => {
    await db?.end();
  });

  it.each(CASES)('agrees on $label', async (testCase) => {
    const app = await pricing.calculateFare({
      city: testCase.city,
      vehicleTypeId: testCase.vehicleTypeId,
      distanceKm: testCase.distanceKm,
      durationMinutes: testCase.durationMinutes,
      waitingMinutes: testCase.waitingMinutes ?? 0,
      surgeMultiplier: testCase.surgeMultiplier ?? 1,
      promoCodeId: testCase.promoCodeId ?? null,
      at: testCase.at,
    });

    const { rows } = await db.query<Record<string, string>>(
      `SELECT (fn_calculate_fare($1, $2, $3, $4, $5, $6, $7, $8)).*`,
      [
        testCase.city,
        testCase.vehicleTypeId,
        testCase.distanceKm,
        testCase.durationMinutes,
        testCase.waitingMinutes ?? 0,
        testCase.surgeMultiplier ?? 1,
        testCase.promoCodeId ?? null,
        testCase.at,
      ],
    );

    const sql = rows[0] as Record<string, string>;
    const asMoney = (value: string): number => Number.parseFloat(value);

    const expected: FareBreakdown = {
      baseFare: asMoney(sql.base_fare as string),
      distanceFare: asMoney(sql.distance_fare as string),
      timeFare: asMoney(sql.time_fare as string),
      waitingCharge: asMoney(sql.waiting_charge as string),
      nightSurcharge: asMoney(sql.night_surcharge as string),
      surgeAmount: asMoney(sql.surge_amount as string),
      platformFee: asMoney(sql.platform_fee as string),
      subtotal: asMoney(sql.subtotal as string),
      discountAmount: asMoney(sql.discount_amount as string),
      totalFare: asMoney(sql.total_fare as string),
    };

    expect(app).toEqual(expected);
  });

  it.each([
    { city: 'Patna', vehicleTypeId: DEMO_IDS.vehicleType.auto, fare: 90 },
    { city: 'Patna', vehicleTypeId: DEMO_IDS.vehicleType.bike, fare: 53 },
    { city: 'Gaya', vehicleTypeId: DEMO_IDS.vehicleType.cabMini, fare: 412.75 },
  ])('agrees with fn_trip_commission for $city at ₹$fare', async ({ city, vehicleTypeId, fare }) => {
    const app = await pricing.calculateCommission(city, vehicleTypeId, fare, '2026-09-06T06:30:00.000Z');

    const { rows } = await db.query<Record<string, string>>(
      `SELECT (fn_trip_commission($1, $2, $3, $4)).*`,
      [city, vehicleTypeId, fare, '2026-09-06T06:30:00.000Z'],
    );
    const sql = rows[0] as Record<string, string>;

    expect(app).toEqual({
      commissionPercent: Number.parseFloat(sql.commission_percent as string),
      commissionAmount: Number.parseFloat(sql.commission_amount as string),
      gstOnCommission: Number.parseFloat(sql.gst_on_commission as string),
      driverEarning: Number.parseFloat(sql.driver_earning as string),
    });
  });
});
