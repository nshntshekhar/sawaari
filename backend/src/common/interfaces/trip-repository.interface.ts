import {
  AcceptTripInput,
  AdminTrip,
  AdminTripQuery,
  CancelTripInput,
  CompleteTripInput,
  CreateTripInput,
  Paginated,
  Trip,
  TripDetails,
  TripQuery,
  TripLocation,
  TripStatus,
  TripStatusHistoryEntry,
  Uuid,
} from '@sawaari/shared';
import { IDataSource } from './data-source.interface';

export interface ITripRepository extends IDataSource<Trip, Uuid> {
  findDetails(id: Uuid): Promise<TripDetails | null>;
  findByTripCode(tripCode: string): Promise<Trip | null>;
  /** The one live trip a driver may hold, or null. */
  findActiveForDriver(driverId: Uuid): Promise<Trip | null>;
  /** The one live trip a rider may hold, or null. */
  findActiveForRider(riderId: Uuid): Promise<Trip | null>;
  /**
   * Trips still waiting for a driver. The dispatcher sweeps these so a ride
   * booked while the process was down, or one whose last wave found nobody,
   * is picked up again instead of waiting forever.
   */
  findAwaitingDispatch(): Promise<Trip[]>;
  findMany(query: TripQuery): Promise<Paginated<Trip>>;
  /**
   * The console's view: hydrated with rider, driver and vehicle type, and with
   * the driver's last reported position so the live map has something to draw.
   * Separate from findMany because the rider and driver apps must not pay for
   * those joins on every history page.
   */
  findManyForAdmin(query: AdminTripQuery): Promise<Paginated<AdminTrip>>;
  /** One trip in the same hydrated shape findManyForAdmin returns. */
  findDetailsForAdmin(id: Uuid): Promise<AdminTrip | null>;
  findStatusHistory(tripId: Uuid): Promise<TripStatusHistoryEntry[]>;
  /**
   * The driver's recorded positions for a trip, oldest first — the GPS trail
   * the console draws. Capped, because a long ride at one ping every four
   * seconds is thousands of rows and nobody reads a map with thousands of
   * points on it.
   */
  findLocations(tripId: Uuid, limit?: number): Promise<TripLocation[]>;

  create(input: CreateTripInput): Promise<Trip>;
  updateStatus(id: Uuid, status: TripStatus): Promise<Trip>;
  accept(id: Uuid, input: AcceptTripInput): Promise<Trip>;
  markArrived(id: Uuid): Promise<Trip>;
  verifyOtpAndStart(id: Uuid, otp: string): Promise<Trip>;
  complete(id: Uuid, input: CompleteTripInput): Promise<Trip>;
  cancel(id: Uuid, input: CancelTripInput): Promise<Trip>;
}
