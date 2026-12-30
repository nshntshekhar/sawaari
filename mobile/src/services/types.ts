import type {
  AuthSession,
  AuthTokens,
  Driver,
  DriverAvailability,
  DriverLocationUpdate,
  DriverProfile,
  EarningsPeriod,
  EarningsSummary,
  IsoDateTime,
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

/**
 * The app's data contracts.
 *
 * Screens never import a mock or an HTTP module. They call hooks, the hooks
 * call these interfaces, and services/index.ts decides once — from
 * EXPO_PUBLIC_USE_MOCK_DATA — which implementation is behind them. Swapping
 * from fixtures to the live API is that one variable and nothing else.
 */

export interface IAuthService {
  requestOtp(input: RequestOtpInput): Promise<RequestOtpResult>;
  verifyOtp(input: VerifyOtpInput): Promise<AuthSession>;
  refresh(refreshToken: string): Promise<AuthTokens>;
  me(): Promise<AuthSession>;
  signOut(): Promise<void>;
}

export interface IUserService {
  me(): Promise<User>;
  update(input: UpdateUserInput): Promise<User>;
  savedPlaces(): Promise<SavedPlace[]>;
}

export interface IPricingService {
  listVehicleTypes(): Promise<VehicleType[]>;
  estimateRide(input: EstimateRideRequest): Promise<RideEstimate>;
  validatePromo(code: string): Promise<PromoCode>;
}

export interface EstimateRideRequest {
  city: string;
  pickupLocation: { longitude: number; latitude: number };
  dropLocation: { longitude: number; latitude: number };
  promoCodeId?: Uuid | null;
  /**
   * Price as at this instant instead of now. The API accepts it, so the
   * interface carries it; screens leave it unset and get the live price.
   */
  at?: IsoDateTime;
}

export interface BookRideRequest {
  city: string;
  vehicleTypeId: Uuid;
  pickupAddress: string;
  pickupLocation: { longitude: number; latitude: number };
  dropAddress: string;
  dropLocation: { longitude: number; latitude: number };
  paymentMethod: Trip['paymentMethod'];
  promoCodeId?: Uuid | null;
}

export interface CompleteTripRequest {
  distanceKm: number;
  durationMinutes: number;
  waitingMinutes?: number;
}

export interface ITripService {
  // rider
  bookRide(input: BookRideRequest): Promise<{ trip: Trip; rideRequest: RideRequest }>;
  getActiveTrip(): Promise<TripDetails | null>;
  getTrip(id: Uuid): Promise<TripDetails>;
  getHistory(query?: TripQuery): Promise<Paginated<Trip>>;
  getStatusHistory(id: Uuid): Promise<TripStatusHistoryEntry[]>;
  cancelTrip(id: Uuid, reason?: string): Promise<Trip>;

  // driver
  getDriverActiveTrip(): Promise<TripDetails | null>;
  acceptTrip(id: Uuid, vehicleId: Uuid): Promise<Trip>;
  markArrived(id: Uuid): Promise<Trip>;
  startTrip(id: Uuid, otp: string): Promise<Trip>;
  completeTrip(id: Uuid, input: CompleteTripRequest): Promise<Trip>;
}

export interface IDriverService {
  me(): Promise<Driver>;
  getProfile(driverId: Uuid): Promise<DriverProfile>;
  setAvailability(availability: Extract<DriverAvailability, 'online' | 'offline'>): Promise<Driver>;
  updateLocation(update: Omit<DriverLocationUpdate, 'driverId'>): Promise<Driver>;
  getEarnings(period: EarningsPeriod): Promise<EarningsSummary>;
}

export interface IRatingService {
  submit(tripId: Uuid, input: Omit<SubmitRatingInput, 'tripId' | 'role' | 'raterUserId'>): Promise<Rating>;
}

export interface IWalletService {
  getWallet(): Promise<Wallet>;
  getTransactions(page?: number, pageSize?: number): Promise<Paginated<WalletTransaction>>;
}

/** Everything the app can ask for, in one bag, so the factory is one object. */
export interface Services {
  auth: IAuthService;
  users: IUserService;
  pricing: IPricingService;
  trips: ITripService;
  drivers: IDriverService;
  ratings: IRatingService;
  wallet: IWalletService;
}
