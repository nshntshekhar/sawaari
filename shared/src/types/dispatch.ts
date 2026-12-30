import type { IsoDateTime, Uuid } from './common';
import type { TripDetails } from './trip';

/**
 * Dispatch — how a requested ride reaches a driver.
 *
 * The shape follows what `ride_requests` already encodes: `search_radius_metres`,
 * `drivers_notified` and `dispatch_attempts` describe waves of offers to
 * several drivers at once, with the radius widening on each attempt. This is
 * that design made real, not a new one.
 */

/** public.offer_status */
export const OFFER_STATUS = [
  'offered',
  'accepted',
  'declined',
  'expired',
  'superseded',
] as const;
export type OfferStatus = (typeof OFFER_STATUS)[number];

/** public.trip_offers */
export interface TripOffer {
  id: Uuid;
  tripId: Uuid;
  rideRequestId: Uuid | null;
  driverId: Uuid;
  vehicleId: Uuid;
  /** 1 for the first wave, 2 after the radius widened, and so on. */
  wave: number;
  /** How far the driver was from the pickup when offered. */
  distanceMetres: number;
  status: OfferStatus;
  offeredAt: IsoDateTime;
  expiresAt: IsoDateTime;
  respondedAt: IsoDateTime | null;
  createdAt: IsoDateTime;
  updatedAt: IsoDateTime;
}

/** An offer with the ride attached — what a driver's phone shows. */
export interface TripOfferWithTrip extends TripOffer {
  trip: TripDetails;
  /** Seconds left to answer. Zero once it has lapsed. */
  secondsRemaining: number;
}

// ---------------------------------------------------------------------------
// Policy
//
// Constants rather than configuration, deliberately: each of these is a
// product decision someone should argue about, and burying them in an env
// file makes them look like tuning.
// ---------------------------------------------------------------------------

/** How long a driver has to answer before the offer lapses. */
export const OFFER_TTL_SECONDS = 25;

/** How many drivers a single wave goes to. First to accept wins. */
export const OFFER_WAVE_SIZE = 3;

/** Where the search starts, matching ride_requests.search_radius_metres. */
export const INITIAL_SEARCH_RADIUS_METRES = 3000;

/** Each wave widens by this much. 3 km, 5.25 km, 9.2 km. */
export const SEARCH_RADIUS_GROWTH = 1.75;

/** Past this, a city-sized search is not finding anyone who will come. */
export const MAX_SEARCH_RADIUS_METRES = 12000;

/** Waves before giving up and telling the rider no driver is available. */
export const MAX_DISPATCH_ATTEMPTS = 4;

export const searchRadiusForAttempt = (attempt: number): number =>
  Math.min(
    Math.round(INITIAL_SEARCH_RADIUS_METRES * SEARCH_RADIUS_GROWTH ** Math.max(attempt - 1, 0)),
    MAX_SEARCH_RADIUS_METRES,
  );

/** What dispatch did, for the log and for the console. */
export interface DispatchResult {
  tripId: Uuid;
  rideRequestId: Uuid | null;
  attempt: number;
  radiusMetres: number;
  /** Drivers offered this wave. Empty means nobody was in range. */
  offers: TripOffer[];
  outcome: DispatchOutcome;
}

export const DISPATCH_OUTCOME = [
  /** Offers are out; waiting for someone to answer. */
  'offered',
  /** Nobody in range this wave, but there are attempts left. */
  'no_drivers_in_range',
  /** Out of attempts. The ride request is closed as no_drivers. */
  'exhausted',
  /** Someone already took it, or the trip is no longer waiting. */
  'not_dispatchable',
] as const;
export type DispatchOutcome = (typeof DISPATCH_OUTCOME)[number];

export interface DeclineOfferInput {
  /** Optional, and only ever used in aggregate — never shown to the rider. */
  reason?: string;
}
