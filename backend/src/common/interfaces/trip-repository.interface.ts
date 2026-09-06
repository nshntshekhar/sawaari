import {
  AcceptTripInput,
  CancelTripInput,
  CompleteTripInput,
  CreateTripInput,
  Paginated,
  Trip,
  TripDetails,
  TripQuery,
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
  findMany(query: TripQuery): Promise<Paginated<Trip>>;
  findStatusHistory(tripId: Uuid): Promise<TripStatusHistoryEntry[]>;

  create(input: CreateTripInput): Promise<Trip>;
  updateStatus(id: Uuid, status: TripStatus): Promise<Trip>;
  accept(id: Uuid, input: AcceptTripInput): Promise<Trip>;
  markArrived(id: Uuid): Promise<Trip>;
  verifyOtpAndStart(id: Uuid, otp: string): Promise<Trip>;
  complete(id: Uuid, input: CompleteTripInput): Promise<Trip>;
  cancel(id: Uuid, input: CancelTripInput): Promise<Trip>;
}
