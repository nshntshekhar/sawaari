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
  Paginated,
  ResolveSosInput,
  TripLocation,
  TripStatusHistoryEntry,
  Uuid,
} from '@sawaari/shared';

/**
 * Every data access point in the console.
 *
 * Screens never import a concrete service. They call React Query hooks, the
 * hooks call these interfaces, and src/services/index.ts decides once — from
 * VITE_USE_MOCK_DATA — which implementation is behind them. Adding a method
 * here forces both implementations to answer for it, which is the point.
 */

export interface IAdminAuthService {
  login(email: string, password: string): Promise<AdminSession>;
  /** The signed-in operator, or a rejection if the stored token is no good. */
  me(): Promise<AdminProfile>;
  refresh(): Promise<AdminSession>;
  logout(): Promise<void>;
}

export interface IAdminTripsService {
  liveBoard(city?: string): Promise<AdminLiveBoard>;
  list(query: AdminTripQuery): Promise<Paginated<AdminTrip>>;
  findOne(id: Uuid): Promise<AdminTrip>;
  history(id: Uuid): Promise<TripStatusHistoryEntry[]>;
  /** The driver's recorded positions, oldest first. Empty for a trip with no trail. */
  locations(id: Uuid): Promise<TripLocation[]>;
  /** Who was offered this ride, who declined, who took it. Empty before DSP-01. */
  offers(id: Uuid): Promise<AdminTripOffer[]>;
}

export interface IAdminDriversService {
  board(query: AdminDriverQuery): Promise<AdminDriverBoard>;
  findOne(id: Uuid): Promise<AdminDriver>;
  /** Approve. Refused by the API if any document has expired. */
  verify(id: Uuid): Promise<AdminDriver>;
  reject(id: Uuid, reason: string): Promise<AdminDriver>;
}

export interface IAdminSosService {
  /** The inbox. Open alerts first, oldest-open first within them. */
  board(query?: AdminSosQuery): Promise<AdminSosBoard>;
  acknowledge(id: Uuid): Promise<AdminSosAlert>;
  resolve(id: Uuid, input: ResolveSosInput): Promise<AdminSosAlert>;
}

export interface Services {
  auth: IAdminAuthService;
  trips: IAdminTripsService;
  drivers: IAdminDriversService;
  sos: IAdminSosService;
  /** Which implementation is in play. Rendered in the header, never branched on. */
  readonly kind: 'mock' | 'api';
}

/**
 * What a failed call looks like to a screen, whichever implementation threw
 * it. Mirrors the API's ApiErrorResponse so the mock cannot be kinder than
 * the real thing.
 */
export class ServiceError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly code?: string,
  ) {
    super(message);
    this.name = 'ServiceError';
  }

  get isAuthFailure(): boolean {
    return this.status === 401;
  }

  get isForbidden(): boolean {
    return this.status === 403;
  }
}
