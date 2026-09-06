import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { RideRequest, RideRequestStatus, Uuid } from '@sawaari/shared';
import { DomainError } from '../../../common/errors/domain.error';
import { IRideRequestRepository } from '../../../common/interfaces';
import { fixtureStore } from '../../../fixtures';

type NewRideRequest = Omit<RideRequest, 'id' | 'createdAt' | 'updatedAt' | 'status' | 'matchedTripId'>;

@Injectable()
export class MockRideRequestRepository implements IRideRequestRepository {
  private get store() {
    return fixtureStore();
  }

  async findById(id: Uuid): Promise<RideRequest | null> {
    return this.store.rideRequests.find((request) => request.id === id) ?? null;
  }

  async findAll(): Promise<RideRequest[]> {
    return [...this.store.rideRequests];
  }

  async findOpenForRider(riderId: Uuid): Promise<RideRequest | null> {
    return (
      this.store.rideRequests.find(
        (request) =>
          request.riderId === riderId &&
          request.status === 'searching' &&
          Date.parse(request.expiresAt) > Date.now(),
      ) ?? null
    );
  }

  async create(input: NewRideRequest): Promise<RideRequest> {
    const now = new Date().toISOString();
    const request: RideRequest = {
      ...input,
      id: randomUUID(),
      status: 'searching',
      matchedTripId: null,
      createdAt: now,
      updatedAt: now,
    };
    this.store.rideRequests.push(request);
    return request;
  }

  async setStatus(
    id: Uuid,
    status: RideRequestStatus,
    matchedTripId?: Uuid | null,
  ): Promise<RideRequest> {
    const request = await this.findById(id);
    if (!request) throw DomainError.notFound('Ride request', id);
    request.status = status;
    if (matchedTripId !== undefined) request.matchedTripId = matchedTripId;
    request.updatedAt = new Date().toISOString();
    return request;
  }

  async incrementDispatch(id: Uuid, driversNotified: number): Promise<RideRequest> {
    const request = await this.findById(id);
    if (!request) throw DomainError.notFound('Ride request', id);
    request.driversNotified = driversNotified;
    request.dispatchAttempts += 1;
    request.updatedAt = new Date().toISOString();
    return request;
  }
}
