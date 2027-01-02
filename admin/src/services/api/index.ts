import type {
  AdminDriver,
  AdminDriverBoard,
  AdminDriverQuery,
  AdminLiveBoard,
  AdminProfile,
  AdminSession,
  AdminTrip,
  AdminSosAlert,
  AdminSosBoard,
  AdminSosQuery,
  AdminTripOffer,
  AdminTripQuery,
  CreateDriverInput,
  Paginated,
  ResolveSosInput,
  TripLocation,
  TripStatusHistoryEntry,
  UpdateDriverInput,
  Uuid,
  VehicleInput,
  VehicleType,
} from '@sawaari/shared';
import { request } from './client';
import { clearSession, readSession, writeSession } from '../session-store';
import type {
  IAdminAuthService,
  IAdminDriversService,
  IAdminSosService,
  IAdminTripsService,
  Services,
} from '../types';
import { ServiceError } from '../types';

/**
 * The console against the real API.
 *
 * Deliberately thin: each method is one call to one documented endpoint. Any
 * logic that appears here is logic the mock would have to reproduce, and the
 * two would drift — so rules live on the server, and these methods carry
 * nothing but the path.
 */

class ApiAuthService implements IAdminAuthService {
  async login(email: string, password: string): Promise<AdminSession> {
    const session = await request<AdminSession>('/admin/auth/login', {
      method: 'POST',
      body: { email, password },
      anonymous: true,
    });
    writeSession(session);
    return session;
  }

  async me(): Promise<AdminProfile> {
    if (!readSession()) throw new ServiceError(401, 'Not signed in.');
    return request<AdminProfile>('/admin/auth/me');
  }

  async refresh(): Promise<AdminSession> {
    const stored = readSession();
    if (!stored?.refreshToken) throw new ServiceError(401, 'Not signed in.');
    const session = await request<AdminSession>('/admin/auth/refresh', {
      method: 'POST',
      body: { refreshToken: stored.refreshToken },
      anonymous: true,
    });
    writeSession(session);
    return session;
  }

  async logout(): Promise<void> {
    // No server-side session to end yet: the tokens are stateless and short
    // lived. Revocation is SEC-01's problem, not a silent no-op pretending
    // otherwise — when a deny list exists, it gets called from right here.
    clearSession();
  }
}

class ApiTripsService implements IAdminTripsService {
  async liveBoard(city?: string): Promise<AdminLiveBoard> {
    return request<AdminLiveBoard>('/admin/trips/live', {
      params: city ? { city } : {},
    });
  }

  async list(query: AdminTripQuery): Promise<Paginated<AdminTrip>> {
    return request<Paginated<AdminTrip>>('/admin/trips', {
      params: {
        status: query.status
          ? Array.isArray(query.status)
            ? query.status
            : [query.status]
          : undefined,
        cities: query.cities,
        search: query.search,
        riderId: query.riderId,
        driverId: query.driverId,
        fromDate: query.fromDate,
        toDate: query.toDate,
        page: query.page,
        pageSize: query.pageSize,
      },
    });
  }

  async findOne(id: Uuid): Promise<AdminTrip> {
    return request<AdminTrip>(`/admin/trips/${id}`);
  }

  async history(id: Uuid): Promise<TripStatusHistoryEntry[]> {
    return request<TripStatusHistoryEntry[]>(`/admin/trips/${id}/history`);
  }

  async locations(id: Uuid): Promise<TripLocation[]> {
    return request<TripLocation[]>(`/admin/trips/${id}/locations`);
  }

  async offers(id: Uuid): Promise<AdminTripOffer[]> {
    return request<AdminTripOffer[]>(`/admin/trips/${id}/offers`);
  }
}


class ApiSosService implements IAdminSosService {
  async board(query: AdminSosQuery = {}): Promise<AdminSosBoard> {
    return request<AdminSosBoard>('/admin/sos', {
      params: {
        status: query.status,
        cities: query.cities,
        includeClosed: query.includeClosed,
      },
    });
  }

  async acknowledge(id: Uuid): Promise<AdminSosAlert> {
    return request<AdminSosAlert>(`/admin/sos/${id}/acknowledge`, { method: 'POST' });
  }

  async resolve(id: Uuid, input: ResolveSosInput): Promise<AdminSosAlert> {
    return request<AdminSosAlert>(`/admin/sos/${id}/resolve`, { method: 'POST', body: input });
  }
}

class ApiDriversService implements IAdminDriversService {
  async board(query: AdminDriverQuery): Promise<AdminDriverBoard> {
    return request<AdminDriverBoard>('/admin/drivers', {
      params: {
        status: query.status
          ? Array.isArray(query.status)
            ? query.status
            : [query.status]
          : undefined,
        cities: query.cities,
        search: query.search,
        page: query.page,
        pageSize: query.pageSize,
      },
    });
  }

  async findOne(id: Uuid): Promise<AdminDriver> {
    return request<AdminDriver>(`/admin/drivers/${id}`);
  }

  async verify(id: Uuid): Promise<AdminDriver> {
    return request<AdminDriver>(`/admin/drivers/${id}/verify`, { method: 'POST' });
  }

  async reject(id: Uuid, reason: string): Promise<AdminDriver> {
    return request<AdminDriver>(`/admin/drivers/${id}/reject`, {
      method: 'POST',
      body: { reason },
    });
  }

  // -- OPS-06 ---------------------------------------------------------------

  async create(input: CreateDriverInput): Promise<AdminDriver> {
    return request<AdminDriver>('/admin/drivers', { method: 'POST', body: input });
  }

  async update(id: Uuid, input: UpdateDriverInput): Promise<AdminDriver> {
    return request<AdminDriver>(`/admin/drivers/${id}`, { method: 'PATCH', body: input });
  }

  async suspend(id: Uuid, reason: string): Promise<AdminDriver> {
    return request<AdminDriver>(`/admin/drivers/${id}/suspend`, {
      method: 'POST',
      body: { reason },
    });
  }

  async reinstate(id: Uuid): Promise<AdminDriver> {
    return request<AdminDriver>(`/admin/drivers/${id}/reinstate`, { method: 'POST' });
  }

  async addVehicle(id: Uuid, input: VehicleInput): Promise<AdminDriver> {
    return request<AdminDriver>(`/admin/drivers/${id}/vehicles`, { method: 'POST', body: input });
  }

  async updateVehicle(
    id: Uuid,
    vehicleId: Uuid,
    input: Partial<VehicleInput>,
  ): Promise<AdminDriver> {
    return request<AdminDriver>(`/admin/drivers/${id}/vehicles/${vehicleId}`, {
      method: 'PATCH',
      body: input,
    });
  }

  async retireVehicle(id: Uuid, vehicleId: Uuid): Promise<AdminDriver> {
    return request<AdminDriver>(`/admin/drivers/${id}/vehicles/${vehicleId}/retire`, {
      method: 'POST',
    });
  }

  async vehicleTypes(): Promise<VehicleType[]> {
    // Public on the API, because the rider Home screen renders before sign-in.
    return request<VehicleType[]>('/vehicle-types');
  }
}

export const apiServices: Services = {
  auth: new ApiAuthService(),
  trips: new ApiTripsService(),
  drivers: new ApiDriversService(),
  sos: new ApiSosService(),
  kind: 'api',
};
