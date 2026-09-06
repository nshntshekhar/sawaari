import { RideRequest, RideRequestStatus, Uuid } from '@sawaari/shared';
import { IDataSource } from './data-source.interface';

export interface IRideRequestRepository extends IDataSource<RideRequest, Uuid> {
  findOpenForRider(riderId: Uuid): Promise<RideRequest | null>;
  create(input: Omit<RideRequest, 'id' | 'createdAt' | 'updatedAt' | 'status' | 'matchedTripId'>): Promise<RideRequest>;
  setStatus(id: Uuid, status: RideRequestStatus, matchedTripId?: Uuid | null): Promise<RideRequest>;
  incrementDispatch(id: Uuid, driversNotified: number): Promise<RideRequest>;
}
