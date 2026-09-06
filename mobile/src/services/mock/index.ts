import {
  type AuthSession,
  type AuthTokens,
  canTransition,
  DEMO_IDS,
  type Driver,
  type DriverAvailability,
  type DriverLocationUpdate,
  type DriverProfile,
  type EarningsPeriod,
  type EarningsSummary,
  isLiveTripStatus,
  type Paginated,
  type Rating,
  type RequestOtpInput,
  type RequestOtpResult,
  RIDE_REQUEST_TTL_SECONDS,
  type RideRequest,
  round2,
  type SavedPlace,
  type SubmitRatingInput,
  type Trip,
  type TripDetails,
  type TripQuery,
  type TripStatus,
  type TripStatusHistoryEntry,
  type UpdateUserInput,
  type User,
  type Uuid,
  type VerifyOtpInput,
  type Wallet,
  type WalletTransaction,
} from '@sawaari/shared';
import type {
  BookRideRequest,
  CompleteTripRequest,
  IAuthService,
  IDriverService,
  IRatingService,
  ITripService,
  IUserService,
  IWalletService,
  Services,
} from '../types';
import { getSession, requireSession, sessionFromAuth, setSession } from '../session';
import { forbidden, mockError, notFound } from './errors';
import { MockPricingService } from './pricing.service';
import { delay, forgetDemoTimer, mockStore, registerDemoTimer } from './store';

/** The demo OTP. The API returns the same value while USE_MOCK_DATA is on. */
const DEMO_OTP = '0000';
const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
/** How long the mock takes to "find" a driver, so the Searching screen is real. */
const AUTO_ACCEPT_MS = 6000;
const AUTO_ARRIVE_MS = 14000;

const uuid = (): string =>
  'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });

const istDayStart = (epochMs: number): number =>
  Math.floor((epochMs + IST_OFFSET_MS) / DAY_MS) * DAY_MS - IST_OFFSET_MS;

const pricing = new MockPricingService();

// ---------------------------------------------------------------------------
// Auth
// ---------------------------------------------------------------------------

const auth: IAuthService = {
  async requestOtp(input: RequestOtpInput): Promise<RequestOtpResult> {
    await delay();
    const user = mockStore().users.find((candidate) => candidate.phone === input.phone);
    if (!user) throw notFound(`No Sawaari account for ${input.phone}`);
    return {
      phone: input.phone,
      expiresAt: new Date(Date.now() + 5 * 60 * 1000).toISOString(),
      devOtp: DEMO_OTP,
    };
  },

  async verifyOtp(input: VerifyOtpInput): Promise<AuthSession> {
    await delay();
    if (input.otp !== DEMO_OTP) {
      throw mockError(401, 'SAWAARI_FORBIDDEN', 'That code is not correct.');
    }

    const store = mockStore();
    const user = store.users.find((candidate) => candidate.phone === input.phone);
    if (!user) throw notFound(`No Sawaari account for ${input.phone}`);

    const driver = store.drivers.find((candidate) => candidate.userId === user.id) ?? null;
    const session: AuthSession = {
      accessToken: `mock-access-${user.id}`,
      refreshToken: `mock-refresh-${user.id}`,
      expiresIn: 900,
      tokenType: 'Bearer',
      user,
      driver,
      role: driver ? 'driver' : 'rider',
    };
    setSession(sessionFromAuth(session));
    return session;
  },

  async refresh(): Promise<AuthTokens> {
    await delay(40);
    const session = requireSession();
    return {
      accessToken: session.accessToken,
      refreshToken: session.refreshToken,
      expiresIn: 900,
      tokenType: 'Bearer',
    };
  },

  async me(): Promise<AuthSession> {
    await delay(40);
    const session = requireSession();
    const store = mockStore();
    const user = store.users.find((candidate) => candidate.id === session.userId);
    if (!user) throw notFound('User');
    return {
      accessToken: session.accessToken,
      refreshToken: session.refreshToken,
      expiresIn: 900,
      tokenType: 'Bearer',
      user,
      driver: store.drivers.find((candidate) => candidate.id === session.driverId) ?? null,
      role: session.role,
    };
  },

  async signOut(): Promise<void> {
    setSession(null);
  },
};

// ---------------------------------------------------------------------------
// Users
// ---------------------------------------------------------------------------

const users: IUserService = {
  async me(): Promise<User> {
    await delay();
    const user = mockStore().users.find((candidate) => candidate.id === requireSession().userId);
    if (!user) throw notFound('User');
    return user;
  },

  async update(input: UpdateUserInput): Promise<User> {
    await delay();
    const user = await users.me();
    Object.assign(user, input, { updatedAt: new Date().toISOString() });
    return user;
  },

  async savedPlaces(): Promise<SavedPlace[]> {
    await delay();
    const user = await users.me();
    const places: SavedPlace[] = [];
    if (user.homeAddress && user.homeLocation) {
      places.push({ label: 'home', address: user.homeAddress, location: user.homeLocation });
    }
    if (user.workAddress && user.workLocation) {
      places.push({ label: 'work', address: user.workAddress, location: user.workLocation });
    }
    return places;
  },
};

// ---------------------------------------------------------------------------
// Trips
// ---------------------------------------------------------------------------

let historySeq = 1;

function recordHistory(trip: Trip, from: TripStatus | null, to: TripStatus): void {
  mockStore().tripHistory.push({
    id: historySeq++,
    tripId: trip.id,
    fromStatus: from,
    toStatus: to,
    changedByType: to === 'requested' ? 'rider' : 'driver',
    changedById: null,
    location: null,
    note: to === 'cancelled' ? trip.cancellationReason : null,
    createdAt: new Date().toISOString(),
  });
}

function applyStatus(trip: Trip, next: TripStatus): Trip {
  if (!canTransition(trip.status, next)) {
    throw mockError(
      409,
      'SAWAARI_INVALID_TRIP_TRANSITION',
      `This trip cannot move from ${trip.status} to ${next}`,
    );
  }
  const previous = trip.status;
  trip.status = next;
  trip.updatedAt = new Date().toISOString();
  recordHistory(trip, previous, next);

  const driver = mockStore().drivers.find((candidate) => candidate.id === trip.driverId);
  if (driver) {
    if (['accepted', 'arrived', 'in_progress'].includes(next)) driver.availability = 'on_trip';
    else if (['completed', 'cancelled'].includes(next) && driver.availability === 'on_trip') {
      driver.availability = 'online';
    }
    if (next === 'completed') {
      driver.totalTrips += 1;
      driver.totalEarnings = round2(driver.totalEarnings + trip.driverEarning);
    }
  }
  return trip;
}

function detailsFor(trip: Trip): TripDetails {
  const store = mockStore();
  const rider = store.users.find((user) => user.id === trip.riderId);
  const vehicleType = store.vehicleTypes.find((type) => type.id === trip.vehicleTypeId);
  if (!rider || !vehicleType) throw notFound('Trip');

  return {
    ...trip,
    rider: {
      id: rider.id,
      fullName: rider.fullName,
      phone: rider.phone,
      profilePhotoUrl: rider.profilePhotoUrl,
      ratingAverage: rider.ratingAverage,
    },
    driver: trip.driverId ? driverProfile(trip.driverId) : null,
    vehicleType,
  };
}

function driverProfile(driverId: Uuid): DriverProfile | null {
  const store = mockStore();
  const driver = store.drivers.find((candidate) => candidate.id === driverId);
  if (!driver) return null;
  const user = store.users.find((candidate) => candidate.id === driver.userId);
  if (!user) return null;

  const vehicle = store.vehicles.find((candidate) => candidate.id === driver.activeVehicleId);
  const vehicleType = vehicle
    ? store.vehicleTypes.find((type) => type.id === vehicle.vehicleTypeId)
    : undefined;

  return {
    id: driver.id,
    userId: driver.userId,
    fullName: user.fullName,
    phone: user.phone,
    profilePhotoUrl: user.profilePhotoUrl,
    ratingAverage: driver.ratingAverage,
    totalTrips: driver.totalTrips,
    vehicle: vehicle && vehicleType ? { ...vehicle, vehicleType } : null,
  };
}

/**
 * With no second device in the room, a mock booking would sit in "requested"
 * forever and the Searching screen would never resolve. So the mock plays the
 * driver's part: it assigns Suresh Yadav after a few seconds and has him
 * arrive shortly after. Only in mock mode, and only for a rider's own booking.
 */
function scheduleAutoAccept(tripId: Uuid): void {
  const accept = setTimeout(() => {
    forgetDemoTimer(accept);
    const trip = mockStore().trips.find((candidate) => candidate.id === tripId);
    if (!trip || trip.status !== 'requested') return;

    trip.driverId = DEMO_IDS.driver.sureshYadav;
    trip.vehicleId = DEMO_IDS.vehicle.br01pa1234;
    trip.acceptedAt = new Date().toISOString();
    applyStatus(trip, 'accepted');

    const request = mockStore().rideRequests.find((r) => r.id === trip.rideRequestId);
    if (request && request.status === 'searching') {
      request.status = 'matched';
      request.matchedTripId = trip.id;
    }

    const arrive = setTimeout(() => {
      forgetDemoTimer(arrive);
      const live = mockStore().trips.find((candidate) => candidate.id === tripId);
      if (live?.status === 'accepted') {
        live.arrivedAt = new Date().toISOString();
        applyStatus(live, 'arrived');
      }
    }, AUTO_ARRIVE_MS - AUTO_ACCEPT_MS);
    registerDemoTimer(arrive);
  }, AUTO_ACCEPT_MS);
  registerDemoTimer(accept);
}

const trips: ITripService = {
  async bookRide(input: BookRideRequest): Promise<{ trip: Trip; rideRequest: RideRequest }> {
    await delay();
    const session = requireSession();
    const store = mockStore();

    const live = store.trips.find(
      (trip) => trip.riderId === session.userId && isLiveTripStatus(trip.status),
    );
    if (live) {
      throw mockError(409, 'SAWAARI_RIDER_BUSY', `You already have a ride in progress (${live.tripCode})`);
    }

    const at = new Date().toISOString();
    const route = pricing.route(input.pickupLocation, input.dropLocation);
    const estimate = await pricing.estimateRide({
      city: input.city,
      pickupLocation: input.pickupLocation,
      dropLocation: input.dropLocation,
      promoCodeId: input.promoCodeId,
    });
    const quote = estimate.quotes.find((candidate) => candidate.vehicleTypeId === input.vehicleTypeId);
    if (!quote) throw mockError(422, 'SAWAARI_NO_FARE_RULE', 'That ride type is not available here');

    const rideRequest: RideRequest = {
      id: uuid(),
      riderId: session.userId,
      vehicleTypeId: input.vehicleTypeId,
      city: input.city,
      pickupAddress: input.pickupAddress,
      pickupLocation: input.pickupLocation,
      dropAddress: input.dropAddress,
      dropLocation: input.dropLocation,
      estimatedDistanceKm: route.distanceKm,
      estimatedDurationMinutes: route.durationMinutes,
      estimatedFare: quote.fare.totalFare,
      surgeMultiplier: quote.surgeMultiplier,
      paymentMethod: input.paymentMethod,
      promoCodeId: input.promoCodeId ?? null,
      status: 'searching',
      searchRadiusMetres: 3000,
      driversNotified: 4,
      dispatchAttempts: 1,
      matchedTripId: null,
      cancellationReason: null,
      expiresAt: new Date(Date.now() + RIDE_REQUEST_TTL_SECONDS * 1000).toISOString(),
      createdAt: at,
      updatedAt: at,
    };
    store.rideRequests.push(rideRequest);

    const trip: Trip = {
      id: uuid(),
      tripCode: `SWR-${Math.random().toString(36).slice(2, 8).toUpperCase()}`,
      rideRequestId: rideRequest.id,
      riderId: session.userId,
      driverId: null,
      vehicleId: null,
      vehicleTypeId: input.vehicleTypeId,
      city: input.city,
      pickupAddress: input.pickupAddress,
      pickupLocation: input.pickupLocation,
      dropAddress: input.dropAddress,
      dropLocation: input.dropLocation,
      actualDropAddress: null,
      actualDropLocation: null,
      status: 'requested',
      otp: String(1 + Math.floor(Math.random() * 9999)).padStart(4, '0'),
      otpVerifiedAt: null,
      requestedAt: at,
      acceptedAt: null,
      arrivedAt: null,
      startedAt: null,
      completedAt: null,
      cancelledAt: null,
      cancelledByType: null,
      cancelledById: null,
      cancellationReason: null,
      estimatedDistanceKm: route.distanceKm,
      estimatedDurationMinutes: route.durationMinutes,
      distanceKm: 0,
      durationMinutes: 0,
      waitingMinutes: 0,
      fareRuleId: null,
      surgeMultiplier: quote.surgeMultiplier,
      baseFare: 0,
      distanceFare: 0,
      timeFare: 0,
      waitingCharge: 0,
      nightSurcharge: 0,
      surgeAmount: 0,
      platformFee: 0,
      promoCodeId: input.promoCodeId ?? null,
      discountAmount: 0,
      totalFare: 0,
      commissionPercent: 0,
      commissionAmount: 0,
      gstOnCommission: 0,
      driverEarning: 0,
      paymentMethod: input.paymentMethod,
      paymentStatus: 'pending',
      createdAt: at,
      updatedAt: at,
    };
    store.trips.push(trip);
    recordHistory(trip, null, 'requested');
    scheduleAutoAccept(trip.id);

    return { trip, rideRequest };
  },

  async getActiveTrip(): Promise<TripDetails | null> {
    await delay(60);
    const session = requireSession();
    const trip = mockStore().trips.find(
      (candidate) => candidate.riderId === session.userId && isLiveTripStatus(candidate.status),
    );
    return trip ? detailsFor(trip) : null;
  },

  async getTrip(id: Uuid): Promise<TripDetails> {
    await delay(60);
    const trip = mockStore().trips.find((candidate) => candidate.id === id);
    if (!trip) throw notFound('Trip');
    return detailsFor(trip);
  },

  async getHistory(query?: TripQuery): Promise<Paginated<Trip>> {
    await delay();
    const session = requireSession();
    const page = query?.page ?? 1;
    const pageSize = query?.pageSize ?? 20;

    const matched = mockStore()
      .trips.filter((trip) =>
        session.role === 'driver' ? trip.driverId === session.driverId : trip.riderId === session.userId,
      )
      .filter((trip) => (query?.status ? trip.status === query.status : true))
      .sort((a, b) => Date.parse(b.requestedAt) - Date.parse(a.requestedAt));

    return {
      items: matched.slice((page - 1) * pageSize, page * pageSize),
      page,
      pageSize,
      total: matched.length,
      totalPages: Math.max(Math.ceil(matched.length / pageSize), 1),
    };
  },

  async getStatusHistory(id: Uuid): Promise<TripStatusHistoryEntry[]> {
    await delay(60);
    return mockStore().tripHistory.filter((entry) => entry.tripId === id);
  },

  async cancelTrip(id: Uuid, reason?: string): Promise<Trip> {
    await delay();
    const session = requireSession();
    const trip = mockStore().trips.find((candidate) => candidate.id === id);
    if (!trip) throw notFound('Trip');

    trip.cancelledAt = new Date().toISOString();
    trip.cancelledByType = session.role === 'driver' ? 'driver' : 'rider';
    trip.cancelledById = session.driverId ?? session.userId;
    trip.cancellationReason = reason ?? null;
    return applyStatus(trip, 'cancelled');
  },

  async getDriverActiveTrip(): Promise<TripDetails | null> {
    await delay(60);
    const session = requireSession();
    if (!session.driverId) return null;
    const trip = mockStore().trips.find(
      (candidate) => candidate.driverId === session.driverId && isLiveTripStatus(candidate.status),
    );
    return trip ? detailsFor(trip) : null;
  },

  async acceptTrip(id: Uuid, vehicleId: Uuid): Promise<Trip> {
    await delay();
    const session = requireSession();
    if (!session.driverId) throw forbidden('This account is not registered as a driver');

    const store = mockStore();
    const clash = store.trips.find(
      (candidate) =>
        candidate.driverId === session.driverId &&
        candidate.id !== id &&
        isLiveTripStatus(candidate.status),
    );
    if (clash) {
      throw mockError(409, 'SAWAARI_DRIVER_BUSY', `You already have a live trip (${clash.tripCode})`);
    }

    const trip = store.trips.find((candidate) => candidate.id === id);
    if (!trip) throw notFound('Trip');

    trip.driverId = session.driverId;
    trip.vehicleId = vehicleId;
    trip.acceptedAt = new Date().toISOString();
    return applyStatus(trip, 'accepted');
  },

  async markArrived(id: Uuid): Promise<Trip> {
    await delay();
    const trip = mockStore().trips.find((candidate) => candidate.id === id);
    if (!trip) throw notFound('Trip');
    trip.arrivedAt = new Date().toISOString();
    return applyStatus(trip, 'arrived');
  },

  async startTrip(id: Uuid, otp: string): Promise<Trip> {
    await delay();
    const trip = mockStore().trips.find((candidate) => candidate.id === id);
    if (!trip) throw notFound('Trip');
    if (trip.otp !== otp) {
      throw mockError(400, 'SAWAARI_OTP_MISMATCH', 'That OTP does not match. Ask the rider again.');
    }
    const now = new Date().toISOString();
    trip.otpVerifiedAt = now;
    trip.startedAt = now;
    return applyStatus(trip, 'in_progress');
  },

  async completeTrip(id: Uuid, input: CompleteTripRequest): Promise<Trip> {
    await delay();
    const trip = mockStore().trips.find((candidate) => candidate.id === id);
    if (!trip) throw notFound('Trip');

    const completedAt = new Date().toISOString();
    trip.distanceKm = input.distanceKm;
    trip.durationMinutes = input.durationMinutes;
    trip.waitingMinutes = input.waitingMinutes ?? 0;
    trip.completedAt = completedAt;
    trip.actualDropAddress = trip.dropAddress;
    trip.actualDropLocation = trip.dropLocation;

    // The database prices a trip on completion; the mock does the same, with
    // the same shared formula.
    const fare = pricing.priceTrip(
      trip.city,
      trip.vehicleTypeId,
      {
        distanceKm: trip.distanceKm,
        durationMinutes: trip.durationMinutes,
        waitingMinutes: trip.waitingMinutes,
        surgeMultiplier: trip.surgeMultiplier,
      },
      trip.promoCodeId,
      completedAt,
    );
    Object.assign(trip, fare);
    Object.assign(trip, pricing.commissionFor(trip.city, trip.vehicleTypeId, fare.totalFare, completedAt));

    trip.paymentStatus = trip.paymentMethod === 'cash' ? 'success' : 'pending';
    return applyStatus(trip, 'completed');
  },
};

// ---------------------------------------------------------------------------
// Drivers and earnings
// ---------------------------------------------------------------------------

const drivers: IDriverService = {
  async me(): Promise<Driver> {
    await delay();
    const session = requireSession();
    const driver = mockStore().drivers.find((candidate) => candidate.id === session.driverId);
    if (!driver) throw forbidden('This account is not registered as a driver');
    return driver;
  },

  async getProfile(driverId: Uuid): Promise<DriverProfile> {
    await delay(60);
    const profile = driverProfile(driverId);
    if (!profile) throw notFound('Driver');
    return profile;
  },

  async setAvailability(availability: Extract<DriverAvailability, 'online' | 'offline'>): Promise<Driver> {
    await delay();
    const driver = await drivers.me();
    if (driver.availability === 'on_trip') {
      throw forbidden('Finish your current trip before going offline');
    }
    driver.availability = availability;
    driver.updatedAt = new Date().toISOString();
    return driver;
  },

  async updateLocation(update: Omit<DriverLocationUpdate, 'driverId'>): Promise<Driver> {
    const driver = await drivers.me();
    driver.currentLocation = update.location;
    driver.currentBearing = update.bearing ?? driver.currentBearing;
    driver.locationUpdatedAt = new Date().toISOString();
    return driver;
  },

  async getEarnings(period: EarningsPeriod): Promise<EarningsSummary> {
    await delay();
    const driver = await drivers.me();
    const store = mockStore();

    const todayStart = istDayStart(Date.now());
    const fromMs =
      period === 'today' ? todayStart : period === 'week' ? todayStart - 6 * DAY_MS : todayStart - 29 * DAY_MS;
    const toMs = todayStart + DAY_MS - 1;

    const completed = store.trips.filter(
      (trip) =>
        trip.driverId === driver.id &&
        trip.status === 'completed' &&
        trip.completedAt !== null &&
        Date.parse(trip.completedAt) >= fromMs &&
        Date.parse(trip.completedAt) <= toMs,
    );

    const tripIds = new Set(completed.map((trip) => trip.id));
    const tips = round2(
      store.ratings
        .filter((rating) => rating.driverId === driver.id && tripIds.has(rating.tripId))
        .reduce((total, rating) => total + rating.tipAmount, 0),
    );

    const sum = (pick: (trip: Trip) => number): number =>
      round2(completed.reduce((total, trip) => total + pick(trip), 0));

    const netTripEarning = sum((trip) => trip.driverEarning);
    const cashCollected = sum((trip) => (trip.paymentMethod === 'cash' ? trip.totalFare : 0));
    const totalTakeHome = round2(netTripEarning + tips);

    const byDay = new Map<string, EarningsSummary['daily'][number]>();
    for (const trip of completed) {
      const key = new Date(Date.parse(trip.completedAt as string) + IST_OFFSET_MS)
        .toISOString()
        .slice(0, 10);
      const day = byDay.get(key) ?? {
        driverId: driver.id,
        earningDate: key,
        tripsCount: 0,
        distanceKm: 0,
        onlineMinutes: 0,
        grossFare: 0,
        commission: 0,
        netEarning: 0,
        cashCollected: 0,
      };
      day.tripsCount += 1;
      day.distanceKm = round2(day.distanceKm + trip.distanceKm);
      day.onlineMinutes += trip.durationMinutes;
      day.grossFare = round2(day.grossFare + trip.totalFare);
      day.commission = round2(day.commission + trip.commissionAmount);
      day.netEarning = round2(day.netEarning + trip.driverEarning);
      if (trip.paymentMethod === 'cash') day.cashCollected = round2(day.cashCollected + trip.totalFare);
      byDay.set(key, day);
    }

    return {
      driverId: driver.id,
      period,
      fromDate: new Date(fromMs + IST_OFFSET_MS).toISOString().slice(0, 10),
      toDate: new Date(toMs + IST_OFFSET_MS).toISOString().slice(0, 10),
      tripsCount: completed.length,
      distanceKm: sum((trip) => trip.distanceKm),
      grossFare: sum((trip) => trip.totalFare),
      commission: sum((trip) => trip.commissionAmount),
      netTripEarning,
      tips,
      totalTakeHome,
      cashCollected,
      settlementDue: round2(totalTakeHome - cashCollected),
      daily: [...byDay.values()].sort((a, b) => a.earningDate.localeCompare(b.earningDate)),
    };
  },
};

// ---------------------------------------------------------------------------
// Ratings and wallet
// ---------------------------------------------------------------------------

const ratings: IRatingService = {
  async submit(
    tripId: Uuid,
    input: Omit<SubmitRatingInput, 'tripId' | 'role' | 'raterUserId'>,
  ): Promise<Rating> {
    await delay();
    const session = requireSession();
    const store = mockStore();
    const trip = store.trips.find((candidate) => candidate.id === tripId);
    if (!trip) throw notFound('Trip');
    if (trip.status !== 'completed') throw forbidden('You can only rate a completed trip');

    const role = session.role === 'driver' ? 'driver_to_rider' : 'rider_to_driver';
    if (store.ratings.some((rating) => rating.tripId === tripId && rating.role === role)) {
      throw forbidden('You have already rated this trip');
    }

    const driver = store.drivers.find((candidate) => candidate.id === trip.driverId);
    const rating: Rating = {
      id: uuid(),
      tripId,
      role,
      raterUserId: session.userId,
      rateeUserId: role === 'rider_to_driver' ? (driver?.userId ?? trip.riderId) : trip.riderId,
      driverId: role === 'rider_to_driver' ? trip.driverId : null,
      score: input.score,
      tags: input.tags ?? [],
      comment: input.comment ?? null,
      tipAmount: input.tipAmount ?? 0,
      createdAt: new Date().toISOString(),
    };
    store.ratings.push(rating);

    if (role === 'rider_to_driver' && driver) {
      driver.ratingAverage = round2(
        (driver.ratingAverage * driver.ratingCount + rating.score) / (driver.ratingCount + 1),
      );
      driver.ratingCount += 1;
    }
    return rating;
  },
};

const wallet: IWalletService = {
  async getWallet(): Promise<Wallet> {
    await delay();
    const session = requireSession();
    const ownerType = session.role === 'driver' ? 'driver' : 'rider';
    const ownerId = session.role === 'driver' ? (session.driverId as string) : session.userId;

    const existing = mockStore().wallets.find(
      (candidate) => candidate.ownerType === ownerType && candidate.ownerId === ownerId,
    );
    if (existing) return existing;

    const created: Wallet = {
      id: uuid(),
      ownerType,
      ownerId,
      balance: 0,
      currency: 'INR',
      isLocked: false,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    mockStore().wallets.push(created);
    return created;
  },

  async getTransactions(page = 1, pageSize = 20): Promise<Paginated<WalletTransaction>> {
    await delay();
    const current = await wallet.getWallet();
    const matched = mockStore()
      .walletTransactions.filter((txn) => txn.walletId === current.id)
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));

    return {
      items: matched.slice((page - 1) * pageSize, page * pageSize),
      page,
      pageSize,
      total: matched.length,
      totalPages: Math.max(Math.ceil(matched.length / pageSize), 1),
    };
  },
};

export const mockServices: Services = {
  auth,
  users,
  pricing: pricing as Services['pricing'],
  trips,
  drivers,
  ratings,
  wallet,
};

/**
 * Demo-only helpers. Not part of the Services contract, and every call site is
 * guarded by env.useMockData — the driver screens have no such button when the
 * app is talking to the real API, where requests arrive by push.
 */

/**
 * Puts a ride request in front of the driver.
 *
 * With one device in the room there is no rider to book a ride while the driver
 * watches, so the Dashboard offers this instead — the same "Simulate a ride
 * request" affordance the HTML mockup has. It deliberately does not schedule
 * the auto-accept, so the driver gets to accept it.
 */
export async function demoCreateIncomingRequest(): Promise<Trip> {
  await delay(200);
  const store = mockStore();
  const rider = store.users.find((user) => user.id === DEMO_IDS.user.rahulKumar);
  if (!rider) throw notFound('Demo rider');

  // Close out anything of the rider's still live, so the new one is bookable.
  store.trips
    .filter((trip) => trip.riderId === rider.id && isLiveTripStatus(trip.status))
    .forEach((trip) => {
      trip.status = 'cancelled';
      trip.cancelledAt = new Date().toISOString();
      trip.cancelledByType = 'system';
      trip.cancellationReason = 'Replaced by a new demo request';
    });

  const at = new Date().toISOString();
  const pickup = { longitude: 85.1445, latitude: 25.6127 };
  const drop = { longitude: 85.1372, latitude: 25.6015 };
  const route = pricing.route(pickup, drop);
  const rule = pricing.fareRule('Patna', DEMO_IDS.vehicleType.auto, at);
  const estimated = rule
    ? pricing.priceTrip('Patna', DEMO_IDS.vehicleType.auto, route, null, at).totalFare
    : 0;

  const trip: Trip = {
    id: uuid(),
    tripCode: `SWR-${Math.random().toString(36).slice(2, 8).toUpperCase()}`,
    rideRequestId: null,
    riderId: rider.id,
    driverId: null,
    vehicleId: null,
    vehicleTypeId: DEMO_IDS.vehicleType.auto,
    city: 'Patna',
    pickupAddress: 'Gandhi Maidan, Patna',
    pickupLocation: pickup,
    dropAddress: 'Patna Junction, Patna',
    dropLocation: drop,
    actualDropAddress: null,
    actualDropLocation: null,
    status: 'requested',
    otp: '3457',
    otpVerifiedAt: null,
    requestedAt: at,
    acceptedAt: null,
    arrivedAt: null,
    startedAt: null,
    completedAt: null,
    cancelledAt: null,
    cancelledByType: null,
    cancelledById: null,
    cancellationReason: null,
    estimatedDistanceKm: route.distanceKm,
    estimatedDurationMinutes: route.durationMinutes,
    distanceKm: 0,
    durationMinutes: 0,
    waitingMinutes: 0,
    fareRuleId: rule?.id ?? null,
    surgeMultiplier: 1,
    baseFare: 0,
    distanceFare: 0,
    timeFare: 0,
    waitingCharge: 0,
    nightSurcharge: 0,
    surgeAmount: 0,
    platformFee: 0,
    promoCodeId: null,
    discountAmount: 0,
    totalFare: estimated,
    commissionPercent: 0,
    commissionAmount: 0,
    gstOnCommission: 0,
    driverEarning: 0,
    paymentMethod: 'cash',
    paymentStatus: 'pending',
    createdAt: at,
    updatedAt: at,
  };
  store.trips.push(trip);
  recordHistory(trip, null, 'requested');
  return trip;
}

/** Exposed for the demo sign-in screen; not part of the service contract. */
export const demoAccounts = (): Array<{ label: string; phone: string; role: 'rider' | 'driver' }> => {
  const store = mockStore();
  return store.users.slice(0, 8).map((user) => ({
    label: user.fullName,
    phone: user.phone,
    role: store.drivers.some((driver) => driver.userId === user.id) ? 'driver' : 'rider',
  }));
};

export { getSession };
