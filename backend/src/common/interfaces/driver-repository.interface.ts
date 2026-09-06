import {
  Driver,
  DriverAvailability,
  DriverLocationUpdate,
  DriverProfile,
  GeoPoint,
  NearbyDriver,
  Uuid,
} from '@sawaari/shared';
import { IDataSource } from './data-source.interface';

export interface IDriverRepository extends IDataSource<Driver, Uuid> {
  findByUserId(userId: Uuid): Promise<Driver | null>;
  /** Driver, their user row and their active vehicle — what the rider screens show. */
  findProfile(driverId: Uuid): Promise<DriverProfile | null>;
  setAvailability(driverId: Uuid, availability: DriverAvailability): Promise<Driver>;
  updateLocation(update: DriverLocationUpdate): Promise<Driver>;
  /** Mirrors fn_nearby_drivers: verified, online, right vehicle type, nearest first. */
  findNearby(
    location: GeoPoint,
    vehicleTypeId: Uuid,
    radiusMetres: number,
    limit: number,
  ): Promise<NearbyDriver[]>;
}
