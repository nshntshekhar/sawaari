import { Inject, Injectable } from '@nestjs/common';
import { OfferStatus, TripOffer, TripOfferWithTrip, Uuid } from '@sawaari/shared';
import { DatabaseService } from '../../../database/database.service';
import { toInt, toIso, toIsoRequired, toNumber } from '../../../database/row-mappers';
import { DomainError } from '../../../common/errors/domain.error';
import { TRIP_REPOSITORY } from '../../../common/constants/tokens';
import { CreateOfferInput, IOfferRepository, ITripRepository } from '../../../common/interfaces';

type Row = Record<string, unknown>;

const COLUMNS = `
  o.id, o.trip_id, o.ride_request_id, o.driver_id, o.vehicle_id, o.wave,
  o.distance_metres, o.status, o.offered_at, o.expires_at, o.responded_at,
  o.created_at, o.updated_at`;

/**
 * trip_offers as it really is.
 *
 * As with trips, the interesting rules are in the schema, not here: one open
 * offer per driver, one acceptance per trip, an answered offer is final, and
 * a trip leaving 'requested' closes the rest. This issues the statement and
 * lets the database refuse.
 */
@Injectable()
export class PostgresOfferRepository implements IOfferRepository {
  constructor(
    private readonly db: DatabaseService,
    // The token, not the concrete class: in this mode it resolves to the
    // Postgres one anyway, and reaching past the interface is how the two
    // implementations start to diverge.
    @Inject(TRIP_REPOSITORY) private readonly trips: ITripRepository,
  ) {}

  async findById(id: Uuid): Promise<TripOffer | null> {
    const row = await this.db.queryOne<Row>(
      `SELECT ${COLUMNS} FROM trip_offers o WHERE o.id = $1`,
      [id],
    );
    return row ? this.toOffer(row) : null;
  }

  async findAll(): Promise<TripOffer[]> {
    const rows = await this.db.query<Row>(
      `SELECT ${COLUMNS} FROM trip_offers o ORDER BY o.created_at DESC LIMIT 500`,
    );
    return rows.map((row) => this.toOffer(row));
  }

  async findOpenForDriver(driverId: Uuid): Promise<TripOfferWithTrip | null> {
    const row = await this.db.queryOne<Row>(
      `SELECT ${COLUMNS} FROM trip_offers o
        WHERE o.driver_id = $1 AND o.status = 'offered' AND o.expires_at > clock_timestamp()`,
      [driverId],
    );
    if (!row) return null;

    const offer = this.toOffer(row);
    const trip = await this.trips.findDetails(offer.tripId);
    if (!trip) return null;

    return { ...offer, trip, secondsRemaining: secondsUntil(offer.expiresAt) };
  }

  async findForTrip(tripId: Uuid): Promise<TripOffer[]> {
    const rows = await this.db.query<Row>(
      `SELECT ${COLUMNS} FROM trip_offers o WHERE o.trip_id = $1 ORDER BY o.wave, o.distance_metres`,
      [tripId],
    );
    return rows.map((row) => this.toOffer(row));
  }

  async findDriverIdsOfferedForTrip(tripId: Uuid): Promise<Uuid[]> {
    const rows = await this.db.query<Row>(
      `SELECT driver_id FROM trip_offers WHERE trip_id = $1`,
      [tripId],
    );
    return rows.map((row) => String(row.driver_id));
  }

  async findDriverIdsWithOpenOffer(): Promise<Uuid[]> {
    const rows = await this.db.query<{ driver_id: Uuid }>(
      `SELECT DISTINCT driver_id FROM trip_offers
        WHERE status = 'offered' AND expires_at > clock_timestamp()`,
    );
    return rows.map((row) => row.driver_id);
  }

  async createWave(offers: CreateOfferInput[]): Promise<TripOffer[]> {
    if (offers.length === 0) return [];

    // One statement, one transaction: a half-sent wave would leave drivers
    // holding cards for a ride the dispatcher does not think it offered.
    return this.db.transaction(
      async (client) => {
        const { rows } = await client.query<Row>(
          `INSERT INTO trip_offers
             (trip_id, ride_request_id, driver_id, vehicle_id, wave, distance_metres, expires_at)
           SELECT * FROM unnest(
             $1::uuid[], $2::uuid[], $3::uuid[], $4::uuid[], $5::smallint[],
             $6::numeric[], $7::timestamptz[])
           RETURNING ${COLUMNS.replace(/o\./g, '')}`,
          [
            offers.map((offer) => offer.tripId),
            offers.map((offer) => offer.rideRequestId),
            offers.map((offer) => offer.driverId),
            offers.map((offer) => offer.vehicleId),
            offers.map((offer) => offer.wave),
            offers.map((offer) => offer.distanceMetres),
            offers.map((offer) => offer.expiresAt),
          ],
        );
        return rows.map((row) => this.toOffer(row));
      },
      { actorType: 'system', actorId: null },
    );
  }

  async accept(offerId: Uuid, driverId: Uuid): Promise<TripOffer | null> {
    // The WHERE clause is the race: whichever driver's UPDATE commits first
    // matches, and the other finds nothing to update. uq_trip_offers_one_accepted
    // is the belt to this braces.
    const row = await this.db.queryOne<Row>(
      `UPDATE trip_offers o
          SET status = 'accepted'
        WHERE o.id = $1 AND o.driver_id = $2
          AND o.status = 'offered' AND o.expires_at > clock_timestamp()
          AND NOT EXISTS (
            SELECT 1 FROM trip_offers other
             WHERE other.trip_id = o.trip_id AND other.status = 'accepted')
        RETURNING ${COLUMNS.replace(/o\./g, '')}`,
      [offerId, driverId],
    );
    return row ? this.toOffer(row) : null;
  }

  async decline(offerId: Uuid, driverId: Uuid): Promise<TripOffer> {
    const row = await this.db.queryOne<Row>(
      `UPDATE trip_offers o
          SET status = 'declined'
        WHERE o.id = $1 AND o.driver_id = $2 AND o.status = 'offered'
        RETURNING ${COLUMNS.replace(/o\./g, '')}`,
      [offerId, driverId],
    );
    if (!row) throw DomainError.notFound('Open offer', offerId);
    return this.toOffer(row);
  }

  async expireLapsed(now?: string): Promise<Uuid[]> {
    const rows = await this.db.query<Row>(
      `UPDATE trip_offers
          SET status = 'expired'
        WHERE status = 'offered' AND expires_at <= COALESCE($1::timestamptz, clock_timestamp())
        RETURNING trip_id`,
      [now ?? null],
    );
    return [...new Set(rows.map((row) => String(row.trip_id)))];
  }

  async supersedeForTrip(tripId: Uuid, exceptDriverId?: Uuid | null): Promise<number> {
    const rows = await this.db.query<Row>(
      `UPDATE trip_offers
          SET status = 'superseded'
        WHERE trip_id = $1 AND status = 'offered'
          AND ($2::uuid IS NULL OR driver_id <> $2)
        RETURNING id`,
      [tripId, exceptDriverId ?? null],
    );
    return rows.length;
  }

  private toOffer(row: Row): TripOffer {
    return {
      id: String(row.id),
      tripId: String(row.trip_id),
      rideRequestId: row.ride_request_id === null ? null : String(row.ride_request_id),
      driverId: String(row.driver_id),
      vehicleId: String(row.vehicle_id),
      wave: toInt(row.wave),
      distanceMetres: toNumber(row.distance_metres),
      status: row.status as OfferStatus,
      offeredAt: toIsoRequired(row.offered_at),
      expiresAt: toIsoRequired(row.expires_at),
      respondedAt: toIso(row.responded_at),
      createdAt: toIsoRequired(row.created_at),
      updatedAt: toIsoRequired(row.updated_at),
    };
  }
}

export const secondsUntil = (iso: string, from: number = Date.now()): number =>
  Math.max(Math.ceil((Date.parse(iso) - from) / 1000), 0);
