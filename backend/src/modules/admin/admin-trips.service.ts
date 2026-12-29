import { Inject, Injectable } from '@nestjs/common';
import {
  AdminLiveBoard,
  AdminTrip,
  AdminTripCounts,
  AdminTripQuery,
  JwtPayload,
  LIVE_TRIP_STATUSES,
  Paginated,
  TripStatusHistoryEntry,
  Uuid,
  adminCanSeeCity,
} from '@sawaari/shared';
import { ADMIN_REPOSITORY, TRIP_REPOSITORY } from '../../common/constants/tokens';
import { DomainError } from '../../common/errors/domain.error';
import { IAdminRepository, ITripRepository } from '../../common/interfaces';

/** A live board page should never silently truncate; ops needs all of them. */
const LIVE_PAGE_SIZE = 200;

/**
 * Trips, read by the console.
 *
 * The only thing this adds over the rider and driver views is scope: an admin
 * whose admin_users.city_scope is set sees their cities and nothing else, and
 * that is resolved here rather than in a repository or a controller, so there
 * is exactly one place to read when asking "who can see which trips".
 */
@Injectable()
export class AdminTripsService {
  constructor(
    @Inject(TRIP_REPOSITORY) private readonly trips: ITripRepository,
    @Inject(ADMIN_REPOSITORY) private readonly admins: IAdminRepository,
  ) {}

  async list(caller: JwtPayload, query: AdminTripQuery): Promise<Paginated<AdminTrip>> {
    return this.trips.findManyForAdmin({
      ...query,
      cities: this.resolveCities(caller, query.cities),
    });
  }

  async liveBoard(caller: JwtPayload, city?: string): Promise<AdminLiveBoard> {
    const cities = this.resolveCities(caller, city ? [city] : undefined);

    const page = await this.trips.findManyForAdmin({
      status: [...LIVE_TRIP_STATUSES],
      cities,
      pageSize: LIVE_PAGE_SIZE,
    });

    return {
      trips: page.items,
      counts: countByStatus(page.items),
      cities: await this.visibleCities(caller),
      asOf: new Date().toISOString(),
    };
  }

  async detail(caller: JwtPayload, id: Uuid): Promise<AdminTrip> {
    const trip = await this.trips.findDetailsForAdmin(id);
    if (!trip) throw DomainError.notFound('Trip', id);
    this.assertCityVisible(caller, trip.city);
    return trip;
  }

  async history(caller: JwtPayload, id: Uuid): Promise<TripStatusHistoryEntry[]> {
    const trip = await this.trips.findDetails(id);
    if (!trip) throw DomainError.notFound('Trip', id);
    this.assertCityVisible(caller, trip.city);
    return this.trips.findStatusHistory(id);
  }

  /** Every city this admin may look at. */
  async visibleCities(caller: JwtPayload): Promise<string[]> {
    const scope = caller.cityScope;
    if (scope && scope.length > 0) return [...scope].sort();
    return this.admins.listCities();
  }

  /**
   * Narrows a requested city filter to what the caller is allowed to see.
   * Asking for a city outside the scope is refused rather than quietly
   * returning nothing — a blank screen looks like "no trips", which is a
   * dangerous thing for an ops console to imply.
   */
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

function countByStatus(trips: readonly AdminTrip[]): AdminTripCounts {
  return {
    requested: trips.filter((trip) => trip.status === 'requested').length,
    accepted: trips.filter((trip) => trip.status === 'accepted').length,
    arrived: trips.filter((trip) => trip.status === 'arrived').length,
    inProgress: trips.filter((trip) => trip.status === 'in_progress').length,
    unassigned: trips.filter((trip) => trip.driverId === null).length,
  };
}
