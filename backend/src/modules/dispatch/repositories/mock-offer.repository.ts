import { Inject, Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { TripOffer, TripOfferWithTrip, Uuid } from '@sawaari/shared';
import { DomainError } from '../../../common/errors/domain.error';
import { TRIP_REPOSITORY } from '../../../common/constants/tokens';
import { CreateOfferInput, IOfferRepository, ITripRepository } from '../../../common/interfaces';
import { fixtureStore } from '../../../fixtures';
import { secondsUntil } from './postgres-offer.repository';

/** A fresh copy, so one test's offers cannot leak into the next. */
const seededOffers = (): TripOffer[] => fixtureStore().tripOffers.map((offer) => ({ ...offer }));

/**
 * trip_offers in memory, with the rules the schema enforces.
 *
 * The ones that matter: one open offer per driver, one offer per driver per
 * trip however many waves it takes, one acceptance per trip, and an answered
 * offer is final. A mock that let two drivers accept the same ride would hide
 * exactly the bug this table exists to prevent.
 */
@Injectable()
export class MockOfferRepository implements IOfferRepository {
  /*
   * Seeded from the fixtures rather than starting empty. The demo database has
   * a dispatch history for the unassigned ride — three drivers asked, one
   * declined, two let it lapse — and a mock that began with nothing would show
   * the console an empty dispatch panel where the API shows three rows. A mock
   * that is quieter than the real thing is as misleading as one that is kinder.
   */
  private offers: TripOffer[] = seededOffers();

  constructor(@Inject(TRIP_REPOSITORY) private readonly trips: ITripRepository) {}

  /** Test helper: back to the seeded offers, forgetting anything dispatch added. */
  reset(): void {
    this.offers = seededOffers();
  }

  async findById(id: Uuid): Promise<TripOffer | null> {
    return this.offers.find((offer) => offer.id === id) ?? null;
  }

  async findAll(): Promise<TripOffer[]> {
    return [...this.offers];
  }

  async findOpenForDriver(driverId: Uuid): Promise<TripOfferWithTrip | null> {
    const offer = this.offers.find(
      (candidate) =>
        candidate.driverId === driverId &&
        candidate.status === 'offered' &&
        Date.parse(candidate.expiresAt) > Date.now(),
    );
    if (!offer) return null;

    const trip = await this.trips.findDetails(offer.tripId);
    if (!trip) return null;

    return { ...offer, trip, secondsRemaining: secondsUntil(offer.expiresAt) };
  }

  async findForTrip(tripId: Uuid): Promise<TripOffer[]> {
    return this.offers
      .filter((offer) => offer.tripId === tripId)
      .sort((a, b) => a.wave - b.wave || a.distanceMetres - b.distanceMetres);
  }

  async findDriverIdsOfferedForTrip(tripId: Uuid): Promise<Uuid[]> {
    return this.offers.filter((offer) => offer.tripId === tripId).map((offer) => offer.driverId);
  }

  async findDriverIdsWithOpenOffer(): Promise<Uuid[]> {
    return this.offers
      .filter((offer) => offer.status === 'offered')
      .map((offer) => offer.driverId);
  }

  async createWave(inputs: CreateOfferInput[]): Promise<TripOffer[]> {
    if (inputs.length === 0) return [];

    // Checked before anything is written, so a wave is all-or-nothing the way
    // the Postgres statement is.
    for (const input of inputs) {
      const trip = await this.trips.findById(input.tripId);
      if (!trip) throw DomainError.notFound('Trip', input.tripId);
      if (trip.status !== 'requested') {
        throw new DomainError(
          'SAWAARI_TRIP_NOT_DISPATCHABLE',
          `Trip ${trip.tripCode} is ${trip.status}, not waiting for a driver`,
          409,
        );
      }
      if (this.offers.some((o) => o.driverId === input.driverId && o.status === 'offered')) {
        throw new DomainError(
          'SAWAARI_DRIVER_BUSY',
          `Driver ${input.driverId} already has an open offer`,
          409,
        );
      }
      if (
        this.offers.some((o) => o.tripId === input.tripId && o.driverId === input.driverId)
      ) {
        throw new DomainError(
          'SAWAARI_OFFER_ALREADY_SENT',
          `Driver ${input.driverId} has already been asked about this ride`,
          409,
        );
      }
    }

    const now = new Date().toISOString();
    const created = inputs.map<TripOffer>((input) => ({
      id: randomUUID(),
      tripId: input.tripId,
      rideRequestId: input.rideRequestId,
      driverId: input.driverId,
      vehicleId: input.vehicleId,
      wave: input.wave,
      distanceMetres: input.distanceMetres,
      status: 'offered',
      offeredAt: now,
      expiresAt: input.expiresAt,
      respondedAt: null,
      createdAt: now,
      updatedAt: now,
    }));
    this.offers.push(...created);
    return created;
  }

  async accept(offerId: Uuid, driverId: Uuid): Promise<TripOffer | null> {
    const offer = this.offers.find(
      (candidate) => candidate.id === offerId && candidate.driverId === driverId,
    );
    if (!offer) return null;
    if (offer.status !== 'offered') return null;
    if (Date.parse(offer.expiresAt) <= Date.now()) return null;

    // uq_trip_offers_one_accepted: somebody else already took it.
    if (this.offers.some((o) => o.tripId === offer.tripId && o.status === 'accepted')) return null;

    offer.status = 'accepted';
    offer.respondedAt = new Date().toISOString();
    offer.updatedAt = offer.respondedAt;
    return offer;
  }

  async decline(offerId: Uuid, driverId: Uuid): Promise<TripOffer> {
    const offer = this.offers.find(
      (candidate) =>
        candidate.id === offerId && candidate.driverId === driverId && candidate.status === 'offered',
    );
    if (!offer) throw DomainError.notFound('Open offer', offerId);

    offer.status = 'declined';
    offer.respondedAt = new Date().toISOString();
    offer.updatedAt = offer.respondedAt;
    return offer;
  }

  async expireLapsed(now?: string): Promise<Uuid[]> {
    const at = now ? Date.parse(now) : Date.now();
    const lapsed = this.offers.filter(
      (offer) => offer.status === 'offered' && Date.parse(offer.expiresAt) <= at,
    );
    for (const offer of lapsed) {
      offer.status = 'expired';
      offer.respondedAt = new Date(at).toISOString();
      offer.updatedAt = offer.respondedAt;
    }
    return [...new Set(lapsed.map((offer) => offer.tripId))];
  }

  async supersedeForTrip(tripId: Uuid, exceptDriverId?: Uuid | null): Promise<number> {
    const open = this.offers.filter(
      (offer) =>
        offer.tripId === tripId &&
        offer.status === 'offered' &&
        (!exceptDriverId || offer.driverId !== exceptDriverId),
    );
    for (const offer of open) {
      offer.status = 'superseded';
      offer.respondedAt = new Date().toISOString();
      offer.updatedAt = offer.respondedAt;
    }
    return open.length;
  }
}
