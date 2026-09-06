import { Rating, RatingRole, SubmitRatingInput, Uuid } from '@sawaari/shared';
import { IDataSource } from './data-source.interface';

export interface IRatingRepository extends IDataSource<Rating, Uuid> {
  findForTrip(tripId: Uuid, role?: RatingRole): Promise<Rating[]>;
  listForDriver(driverId: Uuid, limit: number): Promise<Rating[]>;
  create(input: SubmitRatingInput & { rateeUserId: Uuid; driverId: Uuid | null }): Promise<Rating>;
}
