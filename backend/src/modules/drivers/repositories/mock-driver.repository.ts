import { Injectable } from '@nestjs/common';
import {
  Driver,
  DriverAvailability,
  DriverLocationUpdate,
  DriverProfile,
  GeoPoint,
  NearbyDriver,
  Uuid,
  VehicleWithType,
} from '@sawaari/shared';
import { DomainError } from '../../../common/errors/domain.error';
import { IDriverRepository } from '../../../common/interfaces';
import { fixtureStore } from '../../../fixtures';
import { haversineKm } from '../../pricing/route/haversine-route.estimator';

/** Matches fn_nearby_drivers: a fix older than this does not count as online. */
const STALE_LOCATION_MS = 2 * 60 * 1000;

@Injectable()
export class MockDriverRepository implements IDriverRepository {
  private get store() {
    return fixtureStore();
  }

  async findById(id: Uuid): Promise<Driver | null> {
    return this.store.drivers.find((driver) => driver.id === id) ?? null;
  }

  async findAll(): Promise<Driver[]> {
    return [...this.store.drivers];
  }

  async findByUserId(userId: Uuid): Promise<Driver | null> {
    return this.store.drivers.find((driver) => driver.userId === userId) ?? null;
  }

  async findProfile(driverId: Uuid): Promise<DriverProfile | null> {
    const driver = await this.findById(driverId);
    if (!driver) return null;

    const user = this.store.users.find((candidate) => candidate.id === driver.userId);
    if (!user) return null;

    return {
      id: driver.id,
      userId: driver.userId,
      fullName: user.fullName,
      phone: user.phone,
      profilePhotoUrl: user.profilePhotoUrl,
      ratingAverage: driver.ratingAverage,
      totalTrips: driver.totalTrips,
      vehicle: this.vehicleWithType(driver.activeVehicleId),
    };
  }

  async setAvailability(driverId: Uuid, availability: DriverAvailability): Promise<Driver> {
    const driver = await this.findById(driverId);
    if (!driver) throw DomainError.notFound('Driver', driverId);
    driver.availability = availability;
    driver.updatedAt = new Date().toISOString();
    return driver;
  }

  async updateLocation(update: DriverLocationUpdate): Promise<Driver> {
    const driver = await this.findById(update.driverId);
    if (!driver) throw DomainError.notFound('Driver', update.driverId);
    driver.currentLocation = update.location;
    driver.currentBearing = update.bearing ?? driver.currentBearing;
    driver.locationUpdatedAt = update.recordedAt ?? new Date().toISOString();
    driver.updatedAt = driver.locationUpdatedAt;
    return driver;
  }

  async findNearby(
    location: GeoPoint,
    vehicleTypeId: Uuid,
    radiusMetres: number,
    limit: number,
  ): Promise<NearbyDriver[]> {
    const now = Date.now();

    return this.store.drivers
      .filter((driver) => {
        if (driver.verificationStatus !== 'verified') return false;
        if (driver.availability !== 'online') return false;
        if (!driver.currentLocation) return false;
        if (!driver.locationUpdatedAt) return false;
        if (now - Date.parse(driver.locationUpdatedAt) > STALE_LOCATION_MS) return false;

        const vehicle = this.vehicleWithType(driver.activeVehicleId);
        return vehicle !== null && vehicle.status === 'active' && vehicle.vehicleTypeId === vehicleTypeId;
      })
      .map((driver) => {
        const user = this.store.users.find((candidate) => candidate.id === driver.userId);
        return {
          driverId: driver.id,
          vehicleId: driver.activeVehicleId as Uuid,
          fullName: user?.fullName ?? 'Driver',
          ratingAverage: driver.ratingAverage,
          distanceMetres:
            Math.round(haversineKm(driver.currentLocation as GeoPoint, location) * 10000) / 10,
        };
      })
      .filter((candidate) => candidate.distanceMetres <= radiusMetres)
      .sort((a, b) => a.distanceMetres - b.distanceMetres)
      .slice(0, limit);
  }

  private vehicleWithType(vehicleId: Uuid | null): VehicleWithType | null {
    if (!vehicleId) return null;
    const vehicle = this.store.vehicles.find((candidate) => candidate.id === vehicleId);
    if (!vehicle) return null;
    const vehicleType = this.store.vehicleTypes.find((type) => type.id === vehicle.vehicleTypeId);
    return vehicleType ? { ...vehicle, vehicleType } : null;
  }
}
