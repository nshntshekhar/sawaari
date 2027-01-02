import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  AdminDriver,
  AdminDriverBoard,
  AdminDriverQuery,
  CreateDriverInput,
  JwtPayload,
  MAX_SUSPENSION_REASON_LENGTH,
  MIN_SUSPENSION_REASON_LENGTH,
  MAX_REJECTION_REASON_LENGTH,
  MIN_REJECTION_REASON_LENGTH,
  UpdateDriverInput,
  Uuid,
  VehicleInput,
  adminCanSeeCity,
} from '@sawaari/shared';
import { ADMIN_REPOSITORY, DRIVER_REPOSITORY } from '../../common/constants/tokens';
import { DomainError } from '../../common/errors/domain.error';
import { IAdminRepository, IDriverRepository } from '../../common/interfaces';

/**
 * The verification queue.
 *
 * Approving a driver is the first thing this console does that changes
 * anything, so two rules are enforced here rather than left to the screen:
 * an operator only ever sees and decides drivers in their own cities, and a
 * rejection has to carry a reason the driver can act on.
 */
@Injectable()
export class AdminDriversService {
  private readonly logger = new Logger(AdminDriversService.name);

  constructor(
    @Inject(DRIVER_REPOSITORY) private readonly drivers: IDriverRepository,
    @Inject(ADMIN_REPOSITORY) private readonly admins: IAdminRepository,
  ) {}

  async board(caller: JwtPayload, query: AdminDriverQuery): Promise<AdminDriverBoard> {
    const cities = this.resolveCities(caller, query.cities);
    const [page, counts, visibleCities] = await Promise.all([
      this.drivers.findManyForAdmin({ ...query, cities }),
      this.drivers.countByVerificationStatus(cities),
      this.visibleCities(caller),
    ]);

    return {
      drivers: page.items,
      counts,
      cities: visibleCities,
      page: page.page,
      pageSize: page.pageSize,
      total: page.total,
      totalPages: page.totalPages,
    };
  }

  async findOne(caller: JwtPayload, id: Uuid): Promise<AdminDriver> {
    const driver = await this.drivers.findOneForAdmin(id);
    if (!driver) throw DomainError.notFound('Driver', id);
    this.assertCityVisible(caller, driver.city);
    return driver;
  }

  async approve(caller: JwtPayload, id: Uuid): Promise<AdminDriver> {
    // Read first, so a driver outside the operator's cities is refused before
    // anything is written rather than after.
    const before = await this.findOne(caller, id);

    if (before.verificationStatus === 'verified') return before;

    // A hard block, not a warning. An expired licence is the one thing this
    // queue exists to catch, and an operator clicking through a list should
    // not be able to approve one by not reading carefully.
    const blocking = before.documents.filter((document) => document.status === 'expired');
    if (blocking.length > 0) {
      throw DomainError.forbidden(
        `Cannot verify: ${blocking.map((document) => document.label).join(', ')} ` +
          `${blocking.length === 1 ? 'has' : 'have'} expired. Ask the driver to re-submit.`,
      );
    }

    const after = await this.drivers.approve(id, { adminId: caller.sub });
    this.logger.log(
      { driverId: id, adminId: caller.sub, adminRole: caller.adminRole },
      'Driver verified',
    );
    return after;
  }

  async reject(caller: JwtPayload, id: Uuid, reason: string): Promise<AdminDriver> {
    await this.findOne(caller, id);

    const trimmed = reason.trim();
    if (trimmed.length < MIN_REJECTION_REASON_LENGTH) {
      throw new DomainError(
        'SAWAARI_FORBIDDEN',
        `A rejection reason must be at least ${MIN_REJECTION_REASON_LENGTH} characters — the ` +
          'driver is shown it, so it has to say what to fix.',
        400,
      );
    }

    const after = await this.drivers.reject(
      id,
      trimmed.slice(0, MAX_REJECTION_REASON_LENGTH),
      { adminId: caller.sub },
    );
    this.logger.log({ driverId: id, adminId: caller.sub }, 'Driver verification rejected');
    return after;
  }

  // -- OPS-06: creating, editing and taking off the road ---------------------

  /**
   * Put a new driver on the books.
   *
   * The only route onto the platform: there is no signup, and OTP sign-in
   * refuses a phone it does not know. The driver lands at
   * `documents_submitted`, so whoever typed the form has not also decided the
   * driver is fit to drive — that is the verification queue, and it is
   * recorded against the name of whoever makes the call.
   */
  async create(caller: JwtPayload, input: CreateDriverInput): Promise<AdminDriver> {
    // An operator cannot onboard into a city they do not cover; otherwise
    // city scope is a suggestion rather than a boundary.
    this.assertCityVisible(caller, input.city);

    const created = await this.drivers.createWithVehicle(input, { adminId: caller.sub });
    this.logger.log(
      { driverId: created.id, city: created.city, adminId: caller.sub },
      'Driver created',
    );
    return created;
  }

  async update(caller: JwtPayload, id: Uuid, input: UpdateDriverInput): Promise<AdminDriver> {
    // Read first, so a driver outside the operator's cities is refused before
    // anything is written rather than after.
    await this.findOne(caller, id);
    // And moving a driver to a city the operator cannot see would hide them
    // from the person who just edited them.
    if (input.city !== undefined) this.assertCityVisible(caller, input.city);

    const after = await this.drivers.updateForAdmin(id, input, { adminId: caller.sub });
    this.logger.log(
      { driverId: id, adminId: caller.sub, fields: Object.keys(input) },
      'Driver record edited',
    );
    return after;
  }

  /**
   * Take a driver off the road.
   *
   * Refused outright while they are on a trip, by the service, by the
   * repository inside its transaction and by `fn_drivers_validate` — three
   * times, because the failure mode is a rider left in a vehicle whose driver
   * has just been cut off from the platform.
   */
  async suspend(caller: JwtPayload, id: Uuid, reason: string): Promise<AdminDriver> {
    const before = await this.findOne(caller, id);

    const trimmed = reason.trim();
    if (trimmed.length < MIN_SUSPENSION_REASON_LENGTH) {
      throw new DomainError(
        'SAWAARI_DRIVER_NO_REASON',
        `A suspension reason must be at least ${MIN_SUSPENSION_REASON_LENGTH} characters — it ` +
          'is kept permanently and read back long afterwards.',
        400,
      );
    }
    // The real check is in the repository, inside the transaction that holds
    // the row: reading availability here is a cheap way to say no early, and
    // it is a cache that can lag, so it is never the only thing asked.
    if (before.availability === 'on_trip') {
      throw new DomainError(
        'SAWAARI_DRIVER_ON_TRIP',
        'This driver is on a trip. End that ride before suspending them — a rider is in the ' +
          'vehicle.',
        409,
      );
    }

    const after = await this.drivers.suspend(
      id,
      trimmed.slice(0, MAX_SUSPENSION_REASON_LENGTH),
      { adminId: caller.sub },
    );
    // warn, not log: somebody losing their livelihood for the afternoon is
    // worth finding in the logs without knowing to look for it.
    this.logger.warn({ driverId: id, adminId: caller.sub }, 'Driver suspended');
    return after;
  }

  async reinstate(caller: JwtPayload, id: Uuid): Promise<AdminDriver> {
    await this.findOne(caller, id);
    const after = await this.drivers.reinstate(id, { adminId: caller.sub });
    this.logger.warn({ driverId: id, adminId: caller.sub }, 'Driver reinstated');
    return after;
  }

  async addVehicle(caller: JwtPayload, id: Uuid, input: VehicleInput): Promise<AdminDriver> {
    await this.findOne(caller, id);
    const after = await this.drivers.addVehicle(id, input, { adminId: caller.sub });
    this.logger.log({ driverId: id, adminId: caller.sub }, 'Vehicle added');
    return after;
  }

  async updateVehicle(
    caller: JwtPayload,
    id: Uuid,
    vehicleId: Uuid,
    input: Partial<VehicleInput>,
  ): Promise<AdminDriver> {
    await this.findOne(caller, id);
    return this.drivers.updateVehicle(id, vehicleId, input, { adminId: caller.sub });
  }

  /**
   * Retire a vehicle. Soft, always: trips reference it, and the plate on a
   * ride from last month has to stay readable.
   */
  async retireVehicle(caller: JwtPayload, id: Uuid, vehicleId: Uuid): Promise<AdminDriver> {
    await this.findOne(caller, id);
    const after = await this.drivers.retireVehicle(id, vehicleId, { adminId: caller.sub });
    this.logger.log({ driverId: id, vehicleId, adminId: caller.sub }, 'Vehicle retired');
    return after;
  }

  private async visibleCities(caller: JwtPayload): Promise<string[]> {
    const scope = caller.cityScope;
    if (scope && scope.length > 0) return [...scope].sort();
    return this.admins.listCities();
  }

  private resolveCities(caller: JwtPayload, requested?: string[]): string[] | undefined {
    const scope = caller.cityScope;
    if (!requested || requested.length === 0) {
      return scope && scope.length > 0 ? [...scope] : undefined;
    }
    for (const city of requested) this.assertCityVisible(caller, city);
    return requested;
  }

  private assertCityVisible(caller: JwtPayload, city: string): void {
    if (!adminCanSeeCity(caller.cityScope, city)) {
      throw DomainError.forbidden(`Your account does not cover ${city}.`);
    }
  }
}
