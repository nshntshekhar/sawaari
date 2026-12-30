import {
  AdminDriver,
  AdminDriverQuery,
  AdminVerificationCounts,
  Driver,
  DriverAvailability,
  DriverLocationUpdate,
  DriverProfile,
  GeoPoint,
  NearbyDriver,
  Paginated,
  Uuid,
} from '@sawaari/shared';
import { IDataSource } from './data-source.interface';

/** Who is making a change, for the schema's audit and history triggers. */
export interface AdminActor {
  adminId: Uuid;
}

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

  // -- the operations console ------------------------------------------------

  /**
   * The verification queue: drivers with their user row, their vehicles and
   * every document's expiry worked out. Separate from findAll because the
   * rider and driver apps must not pay for those joins.
   */
  findManyForAdmin(query: AdminDriverQuery): Promise<Paginated<AdminDriver>>;
  findOneForAdmin(id: Uuid): Promise<AdminDriver | null>;
  /** Counts by verification status, over the cities in `cities`. */
  countByVerificationStatus(cities?: string[]): Promise<AdminVerificationCounts>;

  /**
   * Approve. Sets verification_status = 'verified', verified_at and
   * verified_by_admin_id, and clears any earlier rejection reason. The
   * schema's drivers_verified_chk constraint refuses a verified row without a
   * timestamp, so this cannot half-succeed.
   */
  approve(id: Uuid, actor: AdminActor): Promise<AdminDriver>;

  /** Reject, recording who did it and the reason the driver will be shown. */
  reject(id: Uuid, reason: string, actor: AdminActor): Promise<AdminDriver>;
}
