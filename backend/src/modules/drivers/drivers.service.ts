import { Inject, Injectable } from '@nestjs/common';
import {
  Driver,
  DriverAvailability,
  DriverLocationUpdate,
  DriverProfile,
  GeoPoint,
  NearbyDriver,
  Uuid,
} from '@sawaari/shared';
import { DRIVER_REPOSITORY } from '../../common/constants/tokens';
import { DomainError } from '../../common/errors/domain.error';
import { IDriverRepository } from '../../common/interfaces';

@Injectable()
export class DriversService {
  constructor(@Inject(DRIVER_REPOSITORY) private readonly drivers: IDriverRepository) {}

  async findOne(id: Uuid): Promise<Driver> {
    const driver = await this.drivers.findById(id);
    if (!driver) throw DomainError.notFound('Driver', id);
    return driver;
  }

  async findByUserId(userId: Uuid): Promise<Driver | null> {
    return this.drivers.findByUserId(userId);
  }

  async profile(id: Uuid): Promise<DriverProfile> {
    const profile = await this.drivers.findProfile(id);
    if (!profile) throw DomainError.notFound('Driver', id);
    return profile;
  }

  /**
   * A driver may only go online or offline. 'on_trip' is set by the trip
   * lifecycle — in the database by trg_trips_50_after_change — and is never
   * something a client asks for.
   */
  async setAvailability(
    id: Uuid,
    availability: Extract<DriverAvailability, 'online' | 'offline'>,
  ): Promise<Driver> {
    const driver = await this.findOne(id);
    if (driver.verificationStatus !== 'verified') {
      throw DomainError.forbidden('Your documents are still being verified');
    }
    if (driver.availability === 'on_trip') {
      throw DomainError.forbidden('Finish your current trip before changing availability');
    }
    return this.drivers.setAvailability(id, availability);
  }

  async updateLocation(update: DriverLocationUpdate): Promise<Driver> {
    await this.findOne(update.driverId);
    return this.drivers.updateLocation(update);
  }

  async findNearby(
    location: GeoPoint,
    vehicleTypeId: Uuid,
    radiusMetres: number,
    limit: number,
  ): Promise<NearbyDriver[]> {
    return this.drivers.findNearby(location, vehicleTypeId, radiusMetres, limit);
  }
}
