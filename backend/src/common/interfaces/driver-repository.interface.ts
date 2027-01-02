import {
  AdminDriver,
  AdminDriverQuery,
  AdminVerificationCounts,
  CreateDriverInput,
  Driver,
  DriverAvailability,
  DriverLocationUpdate,
  DriverProfile,
  GeoPoint,
  NearbyDriver,
  Paginated,
  UpdateDriverInput,
  Uuid,
  VehicleInput,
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

  /**
   * Put a new driver on the books: the `users` row, the `drivers` row and the
   * first vehicle, in one transaction. Nothing else in Sawaari creates a
   * driver, so a half-written one would be a person who can neither sign in
   * nor be deleted through any screen.
   *
   * Lands at `documents_submitted`. Whoever typed the form is not the person
   * who decides the driver is fit to drive — that is the verification queue.
   */
  createWithVehicle(input: CreateDriverInput, actor: AdminActor): Promise<AdminDriver>;

  /** Change the person's and the driver's details. Only what is sent moves. */
  updateForAdmin(id: Uuid, input: UpdateDriverInput, actor: AdminActor): Promise<AdminDriver>;

  /**
   * Take a driver off the road. `fn_drivers_validate` refuses this outright
   * while they are on a trip, forces them offline, and insists on the reason
   * and the operator — so the repository is not the only thing holding it.
   */
  suspend(id: Uuid, reason: string, actor: AdminActor): Promise<AdminDriver>;

  /** Put them back. The trigger clears the suspension reason as it goes. */
  reinstate(id: Uuid, actor: AdminActor): Promise<AdminDriver>;

  /** Add a vehicle to an existing driver. */
  addVehicle(driverId: Uuid, input: VehicleInput, actor: AdminActor): Promise<AdminDriver>;

  /** Edit one of a driver's vehicles. */
  updateVehicle(
    driverId: Uuid,
    vehicleId: Uuid,
    input: Partial<VehicleInput>,
    actor: AdminActor,
  ): Promise<AdminDriver>;

  /**
   * Retire a vehicle. Soft: `status = 'inactive'`, because trips reference it
   * and a plate has to stay readable on a ride from last month.
   */
  retireVehicle(driverId: Uuid, vehicleId: Uuid, actor: AdminActor): Promise<AdminDriver>;
}
