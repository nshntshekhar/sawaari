import { randomUUID } from 'node:crypto';
import { HttpStatus, Injectable } from '@nestjs/common';
import {
  AdminDriver,
  AdminDriverQuery,
  AdminVerificationCounts,
  CreateDriverInput,
  Driver,
  DriverAvailability,
  DriverLocationUpdate,
  DriverProfile,
  DriverVerificationStatus,
  GeoPoint,
  NearbyDriver,
  MIN_SUSPENSION_REASON_LENGTH,
  Paginated,
  UpdateDriverInput,
  Uuid,
  Vehicle,
  VehicleInput,
  VehicleWithType,
  buildDocuments,
  normaliseRegistrationNumber,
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

  // -- OPS-06: creating, editing and suspending ------------------------------
  //
  // Every refusal below is also enforced by fn_drivers_validate and
  // fn_vehicles_validate. They are repeated here so the fixtures demo cannot
  // teach an operator a workflow the real database forbids.

  async createWithVehicle(input: CreateDriverInput, _actor: AdminActor): Promise<AdminDriver> {
    const phone = input.phone.trim();
    if (this.store.users.some((user) => user.phone === phone)) {
      throw new DomainError(
        'SAWAARI_PHONE_IN_USE',
        'That phone number already belongs to an account.',
        HttpStatus.CONFLICT,
      );
    }
    const licence = input.licenseNumber.trim().toUpperCase();
    if (this.store.drivers.some((driver) => driver.licenseNumber.toUpperCase() === licence)) {
      throw new DomainError(
        'SAWAARI_LICENCE_IN_USE',
        'That licence number is already registered to a driver.',
        HttpStatus.CONFLICT,
      );
    }
    this.assertPlateFree(input.vehicle.registrationNumber);

    const now = new Date().toISOString();
    const userId = randomUUID();
    const driverId = randomUUID();

    this.store.users.push({
      id: userId,
      fullName: input.fullName.trim(),
      phone,
      email: input.email?.trim() || null,
      profilePhotoUrl: null,
      preferredLanguage: 'en',
      city: input.city.trim(),
      homeAddress: input.addressLine?.trim() || null,
      homeLocation: null,
      workAddress: null,
      workLocation: null,
      defaultPaymentMethod: 'cash',
      referralCode: null,
      referredByUserId: null,
      ratingAverage: 5,
      ratingCount: 0,
      totalTrips: 0,
      status: 'active',
      phoneVerifiedAt: null,
      emailVerifiedAt: null,
      lastActiveAt: null,
      createdAt: now,
      updatedAt: now,
    });

    this.store.drivers.push({
      id: driverId,
      userId,
      licenseNumber: licence,
      licenseExpiry: input.licenseExpiry,
      aadhaarLast4: input.aadhaarLast4 || null,
      aadhaarVerified: false,
      dateOfBirth: input.dateOfBirth || null,
      addressLine: input.addressLine?.trim() || null,
      city: input.city.trim(),
      district: input.district?.trim() || null,
      state: input.state?.trim() || 'Bihar',
      pincode: input.pincode || null,
      // Never 'verified'. Whoever typed the form is not the person who
      // decides the driver is fit to drive.
      verificationStatus: 'documents_submitted',
      verifiedAt: null,
      rejectionReason: null,
      suspensionReason: null,
      suspendedAt: null,
      availability: 'offline',
      activeVehicleId: null,
      currentLocation: null,
      currentBearing: null,
      locationUpdatedAt: null,
      ratingAverage: 5,
      ratingCount: 0,
      totalTrips: 0,
      totalEarnings: 0,
      acceptanceRate: 100,
      cancellationRate: 0,
      bankAccountName: input.bankAccountName?.trim() || null,
      bankAccountLast4: input.bankAccountLast4 || null,
      bankIfsc: input.bankIfsc?.trim().toUpperCase() || null,
      upiId: input.upiId?.trim() || null,
      onboardedAt: null,
      createdAt: now,
      updatedAt: now,
    });

    const vehicle = this.pushVehicle(driverId, input.vehicle, now);
    const driver = this.store.drivers.find((candidate) => candidate.id === driverId) as Driver;
    driver.activeVehicleId = vehicle.id;

    return this.requireAdmin(driverId);
  }

  async updateForAdmin(
    id: Uuid,
    input: UpdateDriverInput,
    _actor: AdminActor,
  ): Promise<AdminDriver> {
    const driver = await this.findById(id);
    if (!driver) throw DomainError.notFound('Driver', id);
    const user = this.store.users.find((candidate) => candidate.id === driver.userId);
    if (!user) throw DomainError.notFound('User', driver.userId);

    if (input.phone !== undefined) {
      const phone = input.phone.trim();
      if (
        this.store.users.some(
          (candidate) => candidate.phone === phone && candidate.id !== user.id,
        )
      ) {
        throw new DomainError(
          'SAWAARI_PHONE_IN_USE',
          'That phone number already belongs to an account.',
          HttpStatus.CONFLICT,
        );
      }
      user.phone = phone;
    }
    if (input.licenseNumber !== undefined) {
      const licence = input.licenseNumber.trim().toUpperCase();
      if (
        this.store.drivers.some(
          (candidate) => candidate.licenseNumber.toUpperCase() === licence && candidate.id !== id,
        )
      ) {
        throw new DomainError(
          'SAWAARI_LICENCE_IN_USE',
          'That licence number is already registered to a driver.',
          HttpStatus.CONFLICT,
        );
      }
      driver.licenseNumber = licence;
    }

    if (input.activeVehicleId !== undefined) {
      this.assertOwnActiveVehicle(driver, input.activeVehicleId);
      driver.activeVehicleId = input.activeVehicleId;
    }

    if (input.fullName !== undefined) user.fullName = input.fullName.trim();
    if (input.email !== undefined) user.email = input.email?.trim() || null;
    if (input.city !== undefined) {
      user.city = input.city.trim();
      driver.city = input.city.trim();
    }
    if (input.licenseExpiry !== undefined) driver.licenseExpiry = input.licenseExpiry;
    if (input.aadhaarLast4 !== undefined) driver.aadhaarLast4 = input.aadhaarLast4 || null;
    if (input.aadhaarVerified !== undefined) driver.aadhaarVerified = input.aadhaarVerified;
    if (input.dateOfBirth !== undefined) driver.dateOfBirth = input.dateOfBirth ?? null;
    if (input.addressLine !== undefined) driver.addressLine = input.addressLine?.trim() || null;
    if (input.district !== undefined) driver.district = input.district?.trim() || null;
    if (input.state !== undefined) driver.state = input.state.trim();
    if (input.pincode !== undefined) driver.pincode = input.pincode || null;
    if (input.upiId !== undefined) driver.upiId = input.upiId?.trim() || null;
    if (input.bankAccountName !== undefined) {
      driver.bankAccountName = input.bankAccountName?.trim() || null;
    }
    if (input.bankAccountLast4 !== undefined) {
      driver.bankAccountLast4 = input.bankAccountLast4 || null;
    }
    if (input.bankIfsc !== undefined) driver.bankIfsc = input.bankIfsc?.trim().toUpperCase() || null;

    driver.updatedAt = new Date().toISOString();
    user.updatedAt = driver.updatedAt;
    return this.requireAdmin(id);
  }

  async suspend(id: Uuid, reason: string, actor: AdminActor): Promise<AdminDriver> {
    const driver = await this.findById(id);
    if (!driver) throw DomainError.notFound('Driver', id);

    if (driver.verificationStatus === 'suspended') {
      throw new DomainError(
        'SAWAARI_DRIVER_INVALID_TRANSITION',
        'This driver is already suspended.',
        HttpStatus.CONFLICT,
      );
    }
    if (driver.verificationStatus !== 'verified') {
      throw new DomainError(
        'SAWAARI_DRIVER_INVALID_TRANSITION',
        `A ${driver.verificationStatus.replace('_', ' ')} driver is not on the road, so there is ` +
          'nothing to suspend. Reject them instead.',
        HttpStatus.CONFLICT,
      );
    }
    // There is a rider in the vehicle.
    if (driver.availability === 'on_trip' || this.hasLiveTrip(id)) {
      throw new DomainError(
        'SAWAARI_DRIVER_ON_TRIP',
        'This driver is on a trip. End that ride before suspending them.',
        HttpStatus.CONFLICT,
      );
    }
    if (reason.trim().length < MIN_SUSPENSION_REASON_LENGTH) {
      throw new DomainError(
        'SAWAARI_DRIVER_NO_REASON',
        `A suspension reason must be at least ${MIN_SUSPENSION_REASON_LENGTH} characters.`,
        HttpStatus.BAD_REQUEST,
      );
    }

    driver.verificationStatus = 'suspended';
    driver.suspensionReason = reason.trim();
    driver.suspendedAt = new Date().toISOString();
    // Not verified means not available, exactly as the trigger forces.
    driver.availability = 'offline';
    driver.updatedAt = driver.suspendedAt;
    this.suspendedBy.set(id, actor.adminId);

    return this.requireAdmin(id);
  }

  async reinstate(id: Uuid, actor: AdminActor): Promise<AdminDriver> {
    const driver = await this.findById(id);
    if (!driver) throw DomainError.notFound('Driver', id);
    if (driver.verificationStatus !== 'suspended') {
      throw new DomainError(
        'SAWAARI_DRIVER_INVALID_TRANSITION',
        `This driver is ${driver.verificationStatus.replace('_', ' ')}, not suspended.`,
        HttpStatus.CONFLICT,
      );
    }

    driver.verificationStatus = 'verified';
    driver.verifiedAt ??= new Date().toISOString();
    // The reason goes with the suspension, so nobody carries a stale one.
    driver.suspensionReason = null;
    driver.suspendedAt = null;
    driver.updatedAt = new Date().toISOString();
    this.suspendedBy.delete(id);
    this.verifiedBy.set(id, actor.adminId);

    return this.requireAdmin(id);
  }

  async addVehicle(driverId: Uuid, input: VehicleInput, _actor: AdminActor): Promise<AdminDriver> {
    const driver = await this.findById(driverId);
    if (!driver) throw DomainError.notFound('Driver', driverId);
    this.assertPlateFree(input.registrationNumber);
    this.pushVehicle(driverId, input, new Date().toISOString());
    return this.requireAdmin(driverId);
  }

  async updateVehicle(
    driverId: Uuid,
    vehicleId: Uuid,
    input: Partial<VehicleInput>,
    _actor: AdminActor,
  ): Promise<AdminDriver> {
    const vehicle = this.requireVehicle(driverId, vehicleId);

    if (input.registrationNumber !== undefined) {
      this.assertPlateFree(input.registrationNumber, vehicleId);
      vehicle.registrationNumber = normaliseRegistrationNumber(input.registrationNumber);
    }
    if (input.vehicleTypeId !== undefined) vehicle.vehicleTypeId = input.vehicleTypeId;
    if (input.make !== undefined) vehicle.make = input.make?.trim() || null;
    if (input.model !== undefined) vehicle.model = input.model?.trim() || null;
    if (input.colour !== undefined) vehicle.colour = input.colour?.trim() || null;
    if (input.manufactureYear !== undefined) vehicle.manufactureYear = input.manufactureYear ?? null;
    if (input.rcNumber !== undefined) vehicle.rcNumber = input.rcNumber?.trim() || null;
    if (input.rcExpiry !== undefined) vehicle.rcExpiry = input.rcExpiry ?? null;
    if (input.insurancePolicyNumber !== undefined) {
      vehicle.insurancePolicyNumber = input.insurancePolicyNumber?.trim() || null;
    }
    if (input.insuranceExpiry !== undefined) vehicle.insuranceExpiry = input.insuranceExpiry ?? null;
    if (input.permitNumber !== undefined) vehicle.permitNumber = input.permitNumber?.trim() || null;
    if (input.permitExpiry !== undefined) vehicle.permitExpiry = input.permitExpiry ?? null;
    if (input.fitnessExpiry !== undefined) vehicle.fitnessExpiry = input.fitnessExpiry ?? null;
    if (input.pucExpiry !== undefined) vehicle.pucExpiry = input.pucExpiry ?? null;
    vehicle.updatedAt = new Date().toISOString();

    return this.requireAdmin(driverId);
  }

  async retireVehicle(
    driverId: Uuid,
    vehicleId: Uuid,
    _actor: AdminActor,
  ): Promise<AdminDriver> {
    const vehicle = this.requireVehicle(driverId, vehicleId);
    const driver = await this.findById(driverId);

    if (driver?.activeVehicleId === vehicleId) {
      throw new DomainError(
        'SAWAARI_VEHICLE_IN_USE',
        'This is the driver\'s active vehicle. Make another one active first.',
        HttpStatus.CONFLICT,
      );
    }

    vehicle.status = 'inactive';
    vehicle.updatedAt = new Date().toISOString();
    return this.requireAdmin(driverId);
  }

  // -- shared refusals -------------------------------------------------------

  private async requireAdmin(id: Uuid): Promise<AdminDriver> {
    const admin = await this.findOneForAdmin(id);
    if (!admin) throw DomainError.notFound('Driver', id);
    return admin;
  }

  private requireVehicle(driverId: Uuid, vehicleId: Uuid): Vehicle {
    const vehicle = this.store.vehicles.find(
      (candidate) =>
        candidate.id === vehicleId && candidate.driverId === driverId,
    );
    if (!vehicle) throw DomainError.notFound('Vehicle', vehicleId);
    return vehicle;
  }

  private assertPlateFree(registration: string, exceptId?: Uuid): void {
    const plate = normaliseRegistrationNumber(registration);
    const clash = this.store.vehicles.some(
      (vehicle) =>
        vehicle.id !== exceptId &&
        normaliseRegistrationNumber(vehicle.registrationNumber) === plate,
    );
    if (clash) {
      throw new DomainError(
        'SAWAARI_REGISTRATION_IN_USE',
        'That registration number is already on another vehicle.',
        HttpStatus.CONFLICT,
      );
    }
  }

  /** The hole fn_drivers_validate closes: an active vehicle someone else owns. */
  private assertOwnActiveVehicle(driver: Driver, vehicleId: Uuid | null): void {
    if (vehicleId === null) return;
    const vehicle = this.store.vehicles.find((candidate) => candidate.id === vehicleId);
    if (!vehicle || vehicle.driverId !== driver.id) {
      throw new DomainError(
        'SAWAARI_VEHICLE_NOT_OWNED',
        'That vehicle does not belong to this driver.',
        HttpStatus.BAD_REQUEST,
      );
    }
    if (vehicle.status !== 'active') {
      throw new DomainError(
        'SAWAARI_VEHICLE_NOT_ACTIVE',
        `That vehicle is ${vehicle.status}, so it cannot be the active one.`,
        HttpStatus.CONFLICT,
      );
    }
  }

  private hasLiveTrip(driverId: Uuid): boolean {
    return this.store.trips.some(
      (trip) =>
        trip.driverId === driverId &&
        (trip.status === 'accepted' || trip.status === 'arrived' || trip.status === 'in_progress'),
    );
  }

  private pushVehicle(driverId: Uuid, input: VehicleInput, now: string): Vehicle {
    const vehicle: Vehicle = {
      id: randomUUID(),
      driverId,
      vehicleTypeId: input.vehicleTypeId,
      registrationNumber: normaliseRegistrationNumber(input.registrationNumber),
      make: input.make?.trim() || null,
      model: input.model?.trim() || null,
      colour: input.colour?.trim() || null,
      manufactureYear: input.manufactureYear ?? null,
      rcNumber: input.rcNumber?.trim() || null,
      rcExpiry: input.rcExpiry ?? null,
      insurancePolicyNumber: input.insurancePolicyNumber?.trim() || null,
      insuranceExpiry: input.insuranceExpiry ?? null,
      permitNumber: input.permitNumber?.trim() || null,
      permitExpiry: input.permitExpiry ?? null,
      fitnessExpiry: input.fitnessExpiry ?? null,
      pucExpiry: input.pucExpiry ?? null,
      status: 'active',
      createdAt: now,
      updatedAt: now,
    };
    this.store.vehicles.push(vehicle);
    return vehicle;
  }

  /**
   * A driver on a trip cannot be re-decided out from under the rider, and a
   * suspension is OPS-06's business, not the verification queue's.
   */
  private assertDecidable(driver: Driver): void {
    // hasLiveTrip, not availability alone: the column is a cache the trip
    // trigger maintains, and OPS-06 found it can lag behind the trips table.
    if (driver.availability === 'on_trip' || this.hasLiveTrip(driver.id)) {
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
  /*
   * Who suspended whom. In Postgres this is a column; the fixtures' Driver
   * shape has no room for it, and adding one would mean every fixture file
   * carrying a field only the console ever reads.
   */
  private readonly suspendedBy = new Map<Uuid, Uuid>();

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
    const suspendedByAdminId = this.suspendedBy.get(driver.id) ?? null;
    const suspendedByAdmin = suspendedByAdminId
      ? this.store.adminUsers.find((admin) => admin.id === suspendedByAdminId)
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

      suspensionReason: driver.suspensionReason,
      suspendedAt: driver.suspendedAt,
      suspendedByAdminId: suspendedByAdminId ?? null,
      suspendedByAdminName: suspendedByAdmin?.fullName ?? null,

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
        vehicleTypeId: vehicle.vehicleTypeId,
        vehicleTypeName:
          this.store.vehicleTypes.find((type) => type.id === vehicle.vehicleTypeId)?.name ??
          'Unknown',
        status: vehicle.status,
        isActive: vehicle.id === driver.activeVehicleId,
        rcNumber: vehicle.rcNumber,
        rcExpiry: vehicle.rcExpiry,
        insurancePolicyNumber: vehicle.insurancePolicyNumber,
        insuranceExpiry: vehicle.insuranceExpiry,
        permitNumber: vehicle.permitNumber,
        permitExpiry: vehicle.permitExpiry,
        fitnessExpiry: vehicle.fitnessExpiry,
        pucExpiry: vehicle.pucExpiry,
      })),
      documents,
      hasBlockingDocumentIssue: documents.some(
        (document) => document.status === 'expired' || document.status === 'missing',
      ),
    };
  }
}
