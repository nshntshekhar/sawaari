import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  DispatchResult,
  MAX_DISPATCH_ATTEMPTS,
  OFFER_TTL_SECONDS,
  OFFER_WAVE_SIZE,
  Trip,
  TripOffer,
  TripOfferWithTrip,
  Uuid,
  searchRadiusForAttempt,
} from '@sawaari/shared';
import {
  DRIVER_REPOSITORY,
  OFFER_REPOSITORY,
  RIDE_REQUEST_REPOSITORY,
  TRIP_REPOSITORY,
} from '../../common/constants/tokens';
import { DomainError } from '../../common/errors/domain.error';
import {
  CreateOfferInput,
  IDriverRepository,
  IOfferRepository,
  IRideRequestRepository,
  ITripRepository,
} from '../../common/interfaces';

/**
 * Dispatch.
 *
 * A trip is created in 'requested' with no driver. Something has to decide
 * who is asked, give them a moment to answer, and try someone else when they
 * do not. That is this.
 *
 * The shape is the one `ride_requests` already describes in its columns —
 * waves of offers to several drivers at once, first to accept wins, radius
 * widening on each attempt, give up after a few. Nothing here was invented;
 * see shared/src/types/dispatch.ts for the numbers and why they are constants
 * rather than configuration.
 */
@Injectable()
export class DispatchService {
  private readonly logger = new Logger(DispatchService.name);

  constructor(
    @Inject(OFFER_REPOSITORY) private readonly offers: IOfferRepository,
    @Inject(TRIP_REPOSITORY) private readonly trips: ITripRepository,
    @Inject(DRIVER_REPOSITORY) private readonly drivers: IDriverRepository,
    @Inject(RIDE_REQUEST_REPOSITORY) private readonly rideRequests: IRideRequestRepository,
  ) {}

  /**
   * Send the next wave for a trip that is still waiting.
   *
   * Idempotent in the way that matters: a trip with offers already out is
   * left alone, so a retry or two timers firing together cannot double-offer.
   */
  async dispatch(tripId: Uuid): Promise<DispatchResult> {
    const trip = await this.trips.findById(tripId);
    if (!trip) throw DomainError.notFound('Trip', tripId);

    if (trip.status !== 'requested') {
      return this.result(trip, 0, 0, [], 'not_dispatchable');
    }

    const existing = await this.offers.findForTrip(tripId);
    if (existing.some((offer) => offer.status === 'offered')) {
      // A wave is already out. Leave it to expire rather than piling on.
      return this.result(trip, waveOf(existing), 0, [], 'offered');
    }
    if (existing.some((offer) => offer.status === 'accepted')) {
      return this.result(trip, waveOf(existing), 0, [], 'not_dispatchable');
    }

    const attempt = (await this.attemptsSoFar(trip, existing)) + 1;
    if (attempt > MAX_DISPATCH_ATTEMPTS) {
      await this.giveUp(trip);
      return this.result(trip, attempt - 1, 0, [], 'exhausted');
    }

    const radiusMetres = searchRadiusForAttempt(attempt);
    const [askedForThisTrip, holdingAnOffer] = await Promise.all([
      this.offers.findDriverIdsOfferedForTrip(tripId),
      this.offers.findDriverIdsWithOpenOffer(),
    ]);
    // Asked before about this ride, or busy deciding on another one.
    const alreadyAsked = new Set([...askedForThisTrip, ...holdingAnOffer]);

    const nearby = (
      await this.drivers.findNearby(
        trip.pickupLocation,
        trip.vehicleTypeId,
        radiusMetres,
        // Over-fetch: some of the nearest will already have been asked in an
        // earlier wave, and some will be holding an offer for another ride.
        OFFER_WAVE_SIZE + alreadyAsked.size + OFFER_WAVE_SIZE,
      )
    ).filter((candidate) => !alreadyAsked.has(candidate.driverId));

    const wave = nearby.slice(0, OFFER_WAVE_SIZE);
    if (wave.length === 0) {
      const outcome = attempt >= MAX_DISPATCH_ATTEMPTS ? 'exhausted' : 'no_drivers_in_range';
      if (outcome === 'exhausted') await this.giveUp(trip);
      else await this.recordAttempt(trip, 0);

      this.logger.log(
        { tripCode: trip.tripCode, attempt, radiusMetres, outcome },
        'Dispatch found nobody in range',
      );
      return this.result(trip, attempt, radiusMetres, [], outcome);
    }

    const expiresAt = new Date(Date.now() + OFFER_TTL_SECONDS * 1000).toISOString();
    const inputs: CreateOfferInput[] = wave.map((candidate) => ({
      tripId: trip.id,
      rideRequestId: trip.rideRequestId,
      driverId: candidate.driverId,
      vehicleId: candidate.vehicleId,
      wave: attempt,
      distanceMetres: candidate.distanceMetres,
      expiresAt,
    }));

    const created = await this.offers.createWave(inputs);
    await this.recordAttempt(trip, created.length);

    this.logger.log(
      {
        tripCode: trip.tripCode,
        attempt,
        radiusMetres,
        offered: created.length,
        nearest: wave[0]?.distanceMetres,
      },
      'Dispatch wave sent',
    );
    return this.result(trip, attempt, radiusMetres, created, 'offered');
  }

  /**
   * Take the ride.
   *
   * Two drivers tapping the same card within the same second is the normal
   * case at a station rank. The repository's conditional update decides it,
   * and the loser is told plainly rather than being handed an error that
   * looks like a bug in their phone.
   */
  async acceptOffer(offerId: Uuid, driverId: Uuid): Promise<Trip> {
    const offer = await this.offers.findById(offerId);
    if (!offer) throw DomainError.notFound('Offer', offerId);
    if (offer.driverId !== driverId) {
      throw DomainError.forbidden('That ride was offered to another driver.');
    }

    const won = await this.offers.accept(offerId, driverId);
    if (!won) {
      throw new DomainError(
        'SAWAARI_OFFER_GONE',
        'That ride has already been taken. Another will come along.',
        409,
      );
    }

    try {
      const trip = await this.trips.accept(offer.tripId, {
        driverId,
        vehicleId: offer.vehicleId,
      });

      // The schema closes the other offers on its own (trg_trips_60_close_offers);
      // this is for the mock, which has no triggers.
      await this.offers.supersedeForTrip(offer.tripId, driverId);
      if (trip.rideRequestId) {
        await this.rideRequests.setStatus(trip.rideRequestId, 'matched', trip.id);
      }

      this.logger.log(
        { tripCode: trip.tripCode, driverId, wave: offer.wave },
        'Offer accepted',
      );
      return trip;
    } catch (error) {
      // The trip refused — the driver picked up another fare a moment ago, or
      // the rider cancelled. Put the offer back out of 'accepted' so the ride
      // can go to somebody else instead of looking taken.
      await this.offers.supersedeForTrip(offer.tripId, null);
      throw error;
    }
  }

  /** Decline, and go straight to the next wave rather than waiting it out. */
  async declineOffer(offerId: Uuid, driverId: Uuid): Promise<DispatchResult | null> {
    const offer = await this.offers.findById(offerId);
    if (!offer) throw DomainError.notFound('Offer', offerId);
    if (offer.driverId !== driverId) {
      throw DomainError.forbidden('That ride was offered to another driver.');
    }

    await this.offers.decline(offerId, driverId);

    const remaining = await this.offers.findForTrip(offer.tripId);
    if (remaining.some((candidate) => candidate.status === 'offered')) {
      // Others in this wave are still thinking. Let them.
      return null;
    }
    return this.dispatch(offer.tripId);
  }

  async currentOffer(driverId: Uuid): Promise<TripOfferWithTrip | null> {
    return this.offers.findOpenForDriver(driverId);
  }

  async offersForTrip(tripId: Uuid): Promise<TripOffer[]> {
    return this.offers.findForTrip(tripId);
  }

  /**
   * Expire what has lapsed and move those trips on.
   *
   * Called on a timer by DispatchScheduler, and directly by tests so they do
   * not have to wait out a real twenty-five seconds.
   */
  async sweep(now?: string): Promise<DispatchResult[]> {
    const tripIds = new Set(await this.offers.expireLapsed(now));

    /*
     * Expiring offers is not enough on its own. A wave that found nobody
     * leaves no offer to expire, so a trip in a thin area would drop out of
     * the sweep and wait for a driver that is never asked for. Every trip
     * still waiting for a driver is therefore swept, and dispatch() itself
     * no-ops on the ones whose wave is still out.
     */
    for (const waiting of await this.trips.findAwaitingDispatch()) {
      tripIds.add(waiting.id);
    }

    const results: DispatchResult[] = [];

    for (const tripId of tripIds) {
      try {
        results.push(await this.dispatch(tripId));
      } catch (error) {
        // One bad trip must not stop the sweep: the next one along might be
        // the rider who has been waiting longest.
        this.logger.error({ tripId, err: error }, 'Dispatch sweep failed for a trip');
      }
    }
    return results;
  }

  private async giveUp(trip: Trip): Promise<void> {
    if (trip.rideRequestId) {
      await this.rideRequests.setStatus(trip.rideRequestId, 'no_drivers', null);
    }
    await this.trips.cancel(trip.id, {
      cancelledByType: 'system',
      cancelledById: SYSTEM_ACTOR_ID,
      reason: 'No driver accepted the ride',
    });
    this.logger.warn({ tripCode: trip.tripCode }, 'Dispatch gave up — no driver available');
  }

  /**
   * How many waves this trip has already cost.
   *
   * Counted from the ride request, not from the offers: a wave that found
   * nobody creates no offer, so counting offer waves would let a trip retry
   * the same radius for ever and never reach MAX_DISPATCH_ATTEMPTS. The
   * schema keeps ride_requests.dispatch_attempts for exactly this. Trips
   * booked without a ride request fall back to the offer waves.
   */
  private async attemptsSoFar(trip: Trip, existing: readonly TripOffer[]): Promise<number> {
    if (trip.rideRequestId) {
      const request = await this.rideRequests.findById(trip.rideRequestId);
      if (request) return Math.max(request.dispatchAttempts, waveOf(existing));
    }
    return waveOf(existing);
  }

  private async recordAttempt(trip: Trip, notified: number): Promise<void> {
    if (!trip.rideRequestId) return;
    await this.rideRequests.incrementDispatch(trip.rideRequestId, notified);
  }

  private result(
    trip: Trip,
    attempt: number,
    radiusMetres: number,
    offers: TripOffer[],
    outcome: DispatchResult['outcome'],
  ): DispatchResult {
    return {
      tripId: trip.id,
      rideRequestId: trip.rideRequestId,
      attempt,
      radiusMetres,
      offers,
      outcome,
    };
  }
}

/**
 * cancelled_by_id is a uuid and the canceller here is the dispatcher itself.
 * The nil UUID says "the system did this" without pretending a person did.
 */
const SYSTEM_ACTOR_ID = '00000000-0000-0000-0000-000000000000';

/** The highest wave number already sent for a trip. */
const waveOf = (offers: readonly TripOffer[]): number =>
  offers.reduce((highest, offer) => Math.max(highest, offer.wave), 0);
