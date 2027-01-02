/**
 * Fixed identifiers seeded by database/demo_data.sql.
 *
 * The mock repositories on the backend and the mock services in the app both
 * build their fixtures from these, so switching USE_MOCK_DATA off does not
 * change which rows the demo is talking about.
 */

export const DEMO_IDS = {
  vehicleType: {
    bike: 'a0000001-0000-4000-8000-000000000001',
    auto: 'a0000001-0000-4000-8000-000000000002',
    cabMini: 'a0000001-0000-4000-8000-000000000003',
    cabSedan: 'a0000001-0000-4000-8000-000000000004',
    suv: 'a0000001-0000-4000-8000-000000000005',
  },
  user: {
    rahulKumar: 'b0000001-0000-4000-8000-000000000001',
    priyaSingh: 'b0000001-0000-4000-8000-000000000002',
    anjaliVerma: 'b0000001-0000-4000-8000-000000000003',
    sureshYadavUser: 'b0000001-0000-4000-8000-000000000010',
    mohammadIrfanUser: 'b0000001-0000-4000-8000-000000000011',
  },
  driver: {
    sureshYadav: 'c0000001-0000-4000-8000-000000000001',
    mohammadIrfan: 'c0000001-0000-4000-8000-000000000002',
  },
  vehicle: {
    br01pa1234: 'd0000001-0000-4000-8000-000000000001',
    br01cx8890: 'd0000001-0000-4000-8000-000000000002',
  },
  promo: {
    sawaari50: '10000001-0000-4000-8000-000000000001',
    patna20: '10000001-0000-4000-8000-000000000002',
    auto10: '10000001-0000-4000-8000-000000000003',
  },
  trip: {
    /** Gandhi Maidan -> Patna Junction, ₹90, OTP 3457, completed. */
    canonical: '90000001-0000-4000-8000-000000000001',
    /** Boring Road -> Patna Airport, in progress. */
    inProgress: '90000001-0000-4000-8000-000000000002',
    /**
     * Kurji More -> Patna Women's College, still waiting for a driver. Ships
     * with a dispatch history — three autos asked, one declined, two let the
     * offer lapse — which is why it is still unassigned.
     */
    unassigned: '90000001-0000-4000-8000-000000000003',
  },
  rideRequest: {
    searching: '15000001-0000-4000-8000-000000000001',
  },
} as const;

/** The one ride the mockup, the seed and every fixture agree on. */
export const CANONICAL_TRIP = {
  tripCode: 'SWR-PAT001',
  otp: '3457',
  city: 'Patna',
  pickupAddress: 'Gandhi Maidan, Patna',
  dropAddress: 'Patna Junction, Patna',
  distanceKm: 3.0,
  durationMinutes: 12,
  baseFare: 40,
  distanceFare: 32,
  timeFare: 18,
  totalFare: 90,
  commissionPercent: 15,
  commissionAmount: 13.5,
  driverEarning: 76.5,
} as const;

export const SUPPORTED_CITIES = ['Patna', 'Gaya', 'Muzaffarpur'] as const;
export type SupportedCity = (typeof SUPPORTED_CITIES)[number];

/** Seconds a driver has to accept a ride request. */
export const RIDE_REQUEST_ACCEPT_SECONDS = 15;

/** How long a ride request keeps searching before it expires. */
export const RIDE_REQUEST_TTL_SECONDS = 300;

export const DEFAULT_SEARCH_RADIUS_METRES = 3000;
