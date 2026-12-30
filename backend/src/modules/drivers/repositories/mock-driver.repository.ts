import { Injectable } from '@nestjs/common';
import {
  AdminDriver,
  AdminDriverQuery,
  AdminVerificationCounts,
  Driver,
  DriverAvailability,
  DriverLocationUpdate,
  DriverProfile,
  DriverVerificationStatus,
  GeoPoint,
  NearbyDriver,
  Paginated,
  Uuid,
  buildDocuments,
  VehicleWithType,
} from '@sawaari/shared';
import { DomainError } from '../../../common/errors/domain.error';
import { AdminActor, IDriverRepository } from '../../../common/interfaces';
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

  // -- the operations console ------------------------------------------------

  async findManyForAdmin(query: AdminDriverQuery): Promise<Paginated<AdminDriver>> {
    const statuses = query.status
      ? Array.isArray(query.status)
        ? query.status
        : [query.status]
      : null;
    const needle = query.search?.trim().toLowerCase() ?? '';

    const matched = this.store.drivers
      .filter((driver) => (statuses ? statuses.includes(driver.verificationStatus) : true))
      .filter((driver) =>
        query.cities && query.cities.length > 0 ? query.cities.includes(driver.city) : true,
      )
      .filter((driver) => (needle ? this.matchesSearch(driver, needle) : true))
      // Oldest first: a driver who applied a week ago has waited longest.
      .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));

    const page = Math.max(query.page ?? 1, 1);
    const pageSize = Math.min(Math.max(query.pageSize ?? 20, 1), 200);

    const items = matched
      .slice((page - 1) * pageSize, page * pageSize)
      .map((driver) => this.toAdminDriver(driver))
      .filter((driver): driver is AdminDriver => driver !== null);

    return {
      items,
      page,
      pageSize,
      total: matched.length,
      totalPages: Math.max(Math.ceil(matched.length / pageSize), 1),
    };
  }

  async findOneForAdmin(id: Uuid): Promise<AdminDriver | null> {
    const driver = await this.findById(id);
    return driver ? this.toAdminDriver(driver) : null;
  }

  async countByVerificationStatus(cities?: string[]): Promise<AdminVerificationCounts> {
    const inScope = this.store.drivers.filter((driver) =>
      cities && cities.length > 0 ? cities.includes(driver.city) : true,
    );
    const count = (status: DriverVerificationStatus): number =>
      inScope.filter((driver) => driver.verificationStatus === status).length;

    const pending = count('pending');
    const documentsSubmitted = count('documents_submitted');
    return {
      pending,
      documentsSubmitted,
      verified: count('verified'),
      rejected: count('rejected'),
      suspended: count('suspended'),
      awaitingReview: pending + documentsSubmitted,
    };
  }

  async approve(id: Uuid, actor: AdminActor): Promise<AdminDriver> {
    const driver = await this.findById(id);
    if (!driver) throw DomainError.notFound('Driver', id);
    this.assertDecidable(driver);

    // drivers_verified_chk in the schema refuses 'verified' without a
    // timestamp, so these two move together or not at all.
    driver.verificationStatus = 'verified';
    driver.verifiedAt = new Date().toISOString();
    driver.rejectionReason = null;
    driver.onboardedAt ??= driver.verifiedAt;
    driver.updatedAt = driver.verifiedAt;
    this.verifiedBy.set(driver.id, actor.adminId);

    const admin = await this.findOneForAdmin(id);
    if (!admin) throw DomainError.notFound('Driver', id);
    return admin;
  }

  async reject(id: Uuid, reason: string, actor: AdminActor): Promise<AdminDriver> {
    const driver = await this.findById(id);
    if (!driver) throw DomainError.notFound('Driver', id);
    this.assertDecidable(driver);

    driver.verificationStatus = 'rejected';
    driver.rejectionReason = reason;
    driver.verifiedAt = null;
    driver.availability = 'offline';
    driver.updatedAt = new Date().toISOString();
    this.verifiedBy.set(driver.id, actor.adminId);

    const admin = await this.findOneForAdmin(id);
    if (!admin) throw DomainError.notFound('Driver', id);
    return admin;
  }

  /**
   * A driver on a trip cannot be re-decided out from under the rider, and a
   * suspension is OPS-06's business, not the verification queue's.
   */
  private assertDecidable(driver: Driver): void {
    if (driver.availability === 'on_trip') {
      throw DomainError.forbidden(
        'This driver is on a trip. Wait for it to finish before changing their verification.',
      );
    }
    if (driver.verificationStatus === 'suspended') {
      throw DomainError.forbidden(
        'This driver is suspended. Lift the suspension before verifying them.',
      );
    }
  }

  /**
   * drivers.verified_by_admin_id is a real column, but the fixtures are
   * generated from the seed's shape and carry no value for it, so decisions
   * made during a mock session are remembered here.
   */
  private readonly verifiedBy = new Map<Uuid, Uuid>();

  private matchesSearch(driver: Driver, needle: string): boolean {
    const user = this.store.users.find((candidate) => candidate.id === driver.userId);
    const plates = this.store.vehicles
      .filter((vehicle) => vehicle.driverId === driver.id)
      .map((vehicle) => vehicle.registrationNumber);

    return [user?.fullName, user?.phone, driver.licenseNumber, ...plates]
      .filter((value): value is string => typeof value === 'string')
      .some((value) => value.toLowerCase().includes(needle));
  }

  private toAdminDriver(driver: Driver): AdminDriver | null {
    const user = this.store.users.find((candidate) => candidate.id === driver.userId);
    if (!user) return null;

    const vehicles = this.store.vehicles.filter((vehicle) => vehicle.driverId === driver.id);
    const documents = buildDocuments(driver, vehicles, this.store.vehicleTypes);
    const verifiedByAdminId = this.verifiedBy.get(driver.id) ?? null;
    const verifiedByAdmin = verifiedByAdminId
      ? this.store.adminUsers.find((admin) => admin.id === verifiedByAdminId)
      : undefined;

    return {
      id: driver.id,
      userId: driver.userId,
      fullName: user.fullName,
      phone: user.phone,
      email: user.email,
      profilePhotoUrl: user.profilePhotoUrl,
      city: driver.city,
      district: driver.district,
      state: driver.state,
      pincode: driver.pincode,
      addressLine: driver.addressLine,
      dateOfBirth: driver.dateOfBirth,

      verificationStatus: driver.verificationStatus,
      verifiedAt: driver.verifiedAt,
      verifiedByAdminId,
      verifiedByAdminName: verifiedByAdmin?.fullName ?? null,
      rejectionReason: driver.rejectionReason,
      availability: driver.availability,

      licenseNumber: driver.licenseNumber,
      licenseExpiry: driver.licenseExpiry,
      licensePhotoUrl: null,
      aadhaarLast4: driver.aadhaarLast4,
      aadhaarVerified: driver.aadhaarVerified,

      upiId: driver.upiId,
      bankAccountLast4: driver.bankAccountLast4,

      ratingAverage: driver.ratingAverage,
      totalTrips: driver.totalTrips,
      createdAt: driver.createdAt,
      onboardedAt: driver.onboardedAt,

      vehicles: vehicles.map((vehicle) => ({
        id: vehicle.id,
        registrationNumber: vehicle.registrationNumber,
        make: vehicle.make,
        model: vehicle.model,
        colour: vehicle.colour,
        manufactureYear: vehicle.manufactureYear,
        vehicleTypeName:
          this.store.vehicleTypes.find((type) => type.id === vehicle.vehicleTypeId)?.name ??
          'Unknown',
        status: vehicle.status,
        isActive: vehicle.id === driver.activeVehicleId,
      })),
      documents,
      hasBlockingDocumentIssue: documents.some(
        (document) => document.status === 'expired' || document.status === 'missing',
      ),
    };
  }
}
