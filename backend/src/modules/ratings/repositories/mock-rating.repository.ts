import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { round2, Rating, RatingRole, SubmitRatingInput, Uuid } from '@sawaari/shared';
import { IRatingRepository } from '../../../common/interfaces';
import { fixtureStore } from '../../../fixtures';

@Injectable()
export class MockRatingRepository implements IRatingRepository {
  private get store() {
    return fixtureStore();
  }

  async findById(id: Uuid): Promise<Rating | null> {
    return this.store.ratings.find((rating) => rating.id === id) ?? null;
  }

  async findAll(): Promise<Rating[]> {
    return [...this.store.ratings];
  }

  async findForTrip(tripId: Uuid, role?: RatingRole): Promise<Rating[]> {
    return this.store.ratings.filter(
      (rating) => rating.tripId === tripId && (role ? rating.role === role : true),
    );
  }

  async listForDriver(driverId: Uuid, limit: number): Promise<Rating[]> {
    return this.store.ratings
      .filter((rating) => rating.driverId === driverId)
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
      .slice(0, limit);
  }

  /** Also reproduces trg_ratings_update_aggregates. */
  async create(input: SubmitRatingInput & { rateeUserId: Uuid; driverId: Uuid | null }): Promise<Rating> {
    const rating: Rating = {
      id: randomUUID(),
      tripId: input.tripId,
      role: input.role,
      raterUserId: input.raterUserId,
      rateeUserId: input.rateeUserId,
      driverId: input.driverId,
      score: input.score,
      tags: input.tags ?? [],
      comment: input.comment ?? null,
      tipAmount: input.tipAmount ?? 0,
      createdAt: new Date().toISOString(),
    };
    this.store.ratings.push(rating);

    const ratee = this.store.users.find((user) => user.id === input.rateeUserId);
    if (ratee) {
      ratee.ratingAverage = round2(
        (ratee.ratingAverage * ratee.ratingCount + rating.score) / (ratee.ratingCount + 1),
      );
      ratee.ratingCount += 1;
    }

    if (rating.role === 'rider_to_driver' && rating.driverId) {
      const driver = this.store.drivers.find((candidate) => candidate.id === rating.driverId);
      if (driver) {
        driver.ratingAverage = round2(
          (driver.ratingAverage * driver.ratingCount + rating.score) / (driver.ratingCount + 1),
        );
        driver.ratingCount += 1;
      }
    }

    return rating;
  }
}
