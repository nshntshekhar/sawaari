import type { AxiosInstance } from 'axios';
import type {
  AuthSession,
  AuthTokens,
  Driver,
  DriverAvailability,
  DriverLocationUpdate,
  DriverProfile,
  EarningsPeriod,
  EarningsSummary,
  Paginated,
  PromoCode,
  Rating,
  RequestOtpInput,
  RequestOtpResult,
  RideEstimate,
  RideRequest,
  SavedPlace,
  SubmitRatingInput,
  Trip,
  TripDetails,
  TripQuery,
  TripStatusHistoryEntry,
  UpdateUserInput,
  User,
  Uuid,
  VehicleType,
  VerifyOtpInput,
  Wallet,
  WalletTransaction,
} from '@sawaari/shared';
import type {
  BookRideRequest,
  CompleteTripRequest,
  EstimateRideRequest,
  IAuthService,
  IDriverService,
  IPricingService,
  IRatingService,
  ITripService,
  IUserService,
  IWalletService,
  Services,
} from '../types';
import { createApiClient, unwrap } from './client';
import { sessionFromAuth, setSession } from '../session';

/**
 * The real implementations, one thin method per endpoint in the OpenAPI
 * document the backend publishes at /api/v1/docs. Nothing here decides
 * anything; the API does.
 */
function buildServices(http: AxiosInstance): Services {
  const auth: IAuthService = {
    async requestOtp(input: RequestOtpInput) {
      const { data } = await http.post('/auth/otp/request', input);
      return unwrap<RequestOtpResult>(data);
    },
    async verifyOtp(input: VerifyOtpInput) {
      const { data } = await http.post('/auth/otp/verify', input);
      const session = unwrap<AuthSession>(data);
      setSession(sessionFromAuth(session));
      return session;
    },
    async refresh(refreshToken: string) {
      const { data } = await http.post('/auth/refresh', { refreshToken });
      return unwrap<AuthTokens>(data);
    },
    async me() {
      const { data } = await http.get('/auth/me');
      return unwrap<AuthSession>(data);
    },
    async signOut() {
      setSession(null);
    },
  };

  const users: IUserService = {
    async me() {
      const { data } = await http.get('/users/me');
      return unwrap<User>(data);
    },
    async update(input: UpdateUserInput) {
      const { data } = await http.patch('/users/me', input);
      return unwrap<User>(data);
    },
    async savedPlaces() {
      const { data } = await http.get('/users/me/saved-places');
      return unwrap<SavedPlace[]>(data);
    },
  };

  const pricing: IPricingService = {
    async listVehicleTypes() {
      const { data } = await http.get('/vehicle-types');
      return unwrap<VehicleType[]>(data);
    },
    async estimateRide(input: EstimateRideRequest) {
      const { data } = await http.post('/pricing/estimate', input);
      return unwrap<RideEstimate>(data);
    },
    async validatePromo(code: string) {
      const { data } = await http.get(`/pricing/promo/${encodeURIComponent(code)}`);
      return unwrap<PromoCode>(data);
    },
  };

  const trips: ITripService = {
    async bookRide(input: BookRideRequest) {
      const { data } = await http.post('/trips', input);
      return unwrap<{ trip: Trip; rideRequest: RideRequest }>(data);
    },
    async getActiveTrip() {
      const { data } = await http.get('/trips/active');
      return unwrap<TripDetails | null>(data);
    },
    async getTrip(id: Uuid) {
      const { data } = await http.get(`/trips/${id}`);
      return unwrap<TripDetails>(data);
    },
    async getHistory(query?: TripQuery) {
      const { data } = await http.get('/trips', { params: query });
      const items = unwrap<Trip[]>(data);
      const meta = data.meta ?? {};
      return {
        items,
        page: meta.page ?? 1,
        pageSize: meta.pageSize ?? items.length,
        total: meta.total ?? items.length,
        totalPages: meta.totalPages ?? 1,
      } satisfies Paginated<Trip>;
    },
    async getStatusHistory(id: Uuid) {
      const { data } = await http.get(`/trips/${id}/history`);
      return unwrap<TripStatusHistoryEntry[]>(data);
    },
    async cancelTrip(id: Uuid, reason?: string) {
      const { data } = await http.post(`/trips/${id}/cancel`, { reason });
      return unwrap<Trip>(data);
    },
    async getDriverActiveTrip() {
      const { data } = await http.get('/driver/trips/active');
      return unwrap<TripDetails | null>(data);
    },
    async acceptTrip(id: Uuid, vehicleId: Uuid) {
      const { data } = await http.post(`/trips/${id}/accept`, { vehicleId });
      return unwrap<Trip>(data);
    },
    async markArrived(id: Uuid) {
      const { data } = await http.post(`/trips/${id}/arrive`, {});
      return unwrap<Trip>(data);
    },
    async startTrip(id: Uuid, otp: string) {
      const { data } = await http.post(`/trips/${id}/start`, { otp });
      return unwrap<Trip>(data);
    },
    async completeTrip(id: Uuid, input: CompleteTripRequest) {
      const { data } = await http.post(`/trips/${id}/complete`, input);
      return unwrap<Trip>(data);
    },
  };

  const drivers: IDriverService = {
    async me() {
      const { data } = await http.get('/drivers/me');
      return unwrap<Driver>(data);
    },
    async getProfile(driverId: Uuid) {
      const { data } = await http.get(`/drivers/${driverId}/profile`);
      return unwrap<DriverProfile>(data);
    },
    async setAvailability(availability: Extract<DriverAvailability, 'online' | 'offline'>) {
      const { data } = await http.patch('/drivers/me/availability', { availability });
      return unwrap<Driver>(data);
    },
    async updateLocation(update: Omit<DriverLocationUpdate, 'driverId'>) {
      const { data } = await http.post('/drivers/me/location', update);
      return unwrap<Driver>(data);
    },
    async getEarnings(period: EarningsPeriod) {
      const { data } = await http.get('/drivers/me/earnings', { params: { period } });
      return unwrap<EarningsSummary>(data);
    },
  };

  const ratings: IRatingService = {
    async submit(tripId: Uuid, input: Omit<SubmitRatingInput, 'tripId' | 'role' | 'raterUserId'>) {
      const { data } = await http.post(`/trips/${tripId}/rating`, input);
      return unwrap<Rating>(data);
    },
  };

  const wallet: IWalletService = {
    async getWallet() {
      const { data } = await http.get('/wallet');
      return unwrap<Wallet>(data);
    },
    async getTransactions(page = 1, pageSize = 20) {
      const { data } = await http.get('/wallet/transactions', { params: { page, pageSize } });
      const items = unwrap<WalletTransaction[]>(data);
      const meta = data.meta ?? {};
      return {
        items,
        page: meta.page ?? page,
        pageSize: meta.pageSize ?? pageSize,
        total: meta.total ?? items.length,
        totalPages: meta.totalPages ?? 1,
      } satisfies Paginated<WalletTransaction>;
    },
  };

  return { auth, users, pricing, trips, drivers, ratings, wallet };
}

export const apiServices: Services = buildServices(createApiClient());
