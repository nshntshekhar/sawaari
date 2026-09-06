import { Inject, Injectable } from '@nestjs/common';
import { JwtPayload, Rating, Uuid } from '@sawaari/shared';
import { DRIVER_REPOSITORY, RATING_REPOSITORY, TRIP_REPOSITORY } from '../../common/constants/tokens';
import { DomainError } from '../../common/errors/domain.error';
import { IDriverRepository, IRatingRepository, ITripRepository } from '../../common/interfaces';
import { SubmitRatingDto } from './dto/submit-rating.dto';

@Injectable()
export class RatingsService {
  constructor(
    @Inject(RATING_REPOSITORY) private readonly ratings: IRatingRepository,
    @Inject(TRIP_REPOSITORY) private readonly trips: ITripRepository,
    @Inject(DRIVER_REPOSITORY) private readonly drivers: IDriverRepository,
  ) {}

  /**
   * One rating per side per trip — the schema's ratings_one_per_side unique
   * constraint says so, and this check turns the race into a clear 409.
   */
  async submit(tripId: Uuid, caller: JwtPayload, dto: SubmitRatingDto): Promise<Rating> {
    const trip = await this.trips.findById(tripId);
    if (!trip) throw DomainError.notFound('Trip', tripId);
    if (trip.status !== 'completed') {
      throw DomainError.forbidden('You can only rate a completed trip');
    }

    const isRider = caller.role === 'rider' && trip.riderId === caller.sub;
    const isDriver = caller.role === 'driver' && trip.driverId === caller.driverId;
    if (!isRider && !isDriver) throw DomainError.forbidden('You were not on this trip');

    const role = isRider ? 'rider_to_driver' : 'driver_to_rider';
    const existing = await this.ratings.findForTrip(tripId, role);
    if (existing.length > 0) throw DomainError.forbidden('You have already rated this trip');

    let rateeUserId: Uuid;
    if (isRider) {
      if (!trip.driverId) throw DomainError.forbidden('This trip had no driver to rate');
      const driver = await this.drivers.findById(trip.driverId);
      if (!driver) throw DomainError.notFound('Driver', trip.driverId);
      rateeUserId = driver.userId;
    } else {
      rateeUserId = trip.riderId;
    }

    return this.ratings.create({
      tripId,
      role,
      raterUserId: caller.sub,
      rateeUserId,
      driverId: isRider ? trip.driverId : null,
      score: dto.score,
      tags: dto.tags,
      comment: dto.comment,
      tipAmount: dto.tipAmount,
    });
  }

  async forTrip(tripId: Uuid): Promise<Rating[]> {
    return this.ratings.findForTrip(tripId);
  }

  async forDriver(driverId: Uuid, limit = 20): Promise<Rating[]> {
    return this.ratings.listForDriver(driverId, limit);
  }
}
