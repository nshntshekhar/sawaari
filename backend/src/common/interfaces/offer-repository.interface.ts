import { TripOffer, TripOfferWithTrip, Uuid } from '@sawaari/shared';
import { IDataSource } from './data-source.interface';

export interface CreateOfferInput {
  tripId: Uuid;
  rideRequestId: Uuid | null;
  driverId: Uuid;
  vehicleId: Uuid;
  wave: number;
  distanceMetres: number;
  expiresAt: string;
}

export interface IOfferRepository extends IDataSource<TripOffer, Uuid> {
  /** The one open offer a driver is holding, with the ride attached. */
  findOpenForDriver(driverId: Uuid): Promise<TripOfferWithTrip | null>;
  findForTrip(tripId: Uuid): Promise<TripOffer[]>;
  /** Drivers already asked about this ride, so a later wave skips them. */
  findDriverIdsOfferedForTrip(tripId: Uuid): Promise<Uuid[]>;
  /**
   * Drivers holding an open offer for any ride. A driver can only hold one at
   * a time, so these are skipped when building a wave — otherwise two riders
   * booking in the same street would race for the same driver and the second
   * wave would be rejected outright.
   */
  findDriverIdsWithOpenOffer(): Promise<Uuid[]>;

  /**
   * Create a wave. The whole wave succeeds or none of it does: a half-sent
   * wave would leave some drivers holding cards for a ride the dispatcher
   * thinks it never offered.
   */
  createWave(offers: CreateOfferInput[]): Promise<TripOffer[]>;

  /**
   * Accept. Returns null when somebody else got there first or the offer has
   * lapsed — a lost race is an ordinary outcome at a station rank, not an
   * error worth throwing.
   */
  accept(offerId: Uuid, driverId: Uuid): Promise<TripOffer | null>;

  decline(offerId: Uuid, driverId: Uuid): Promise<TripOffer>;

  /** Mark every offer past its expiry as expired. Returns the trips affected. */
  expireLapsed(now?: string): Promise<Uuid[]>;

  /** Close out the open offers on a trip that is no longer waiting. */
  supersedeForTrip(tripId: Uuid, exceptDriverId?: Uuid | null): Promise<number>;
}
