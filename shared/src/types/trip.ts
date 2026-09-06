import type { GeoPoint, IsoDateTime, Money, Uuid } from './common';
import type {
  ActorType,
  PaymentMethod,
  PaymentStatus,
  RideRequestStatus,
  TripStatus,
} from './enums';
import type { DriverProfile } from './driver';
import type { UserSummary } from './user';
import type { VehicleType } from './vehicle';

/** public.ride_requests */
export interface RideRequest {
  id: Uuid;
  riderId: Uuid;
  vehicleTypeId: Uuid;
  city: string;
  pickupAddress: string;
  pickupLocation: GeoPoint;
  dropAddress: string;
  dropLocation: GeoPoint;
  estimatedDistanceKm: number;
  estimatedDurationMinutes: number;
  estimatedFare: Money;
  surgeMultiplier: number;
  paymentMethod: PaymentMethod;
  promoCodeId: Uuid | null;
  status: RideRequestStatus;
  searchRadiusMetres: number;
  driversNotified: number;
  dispatchAttempts: number;
  matchedTripId: Uuid | null;
  cancellationReason: string | null;
  expiresAt: IsoDateTime;
  createdAt: IsoDateTime;
  updatedAt: IsoDateTime;
}

/**
 * public.trips
 *
 * Money columns are written by trg_trips_30_price when a trip reaches
 * 'completed'. Nothing above the repository layer should assign them.
 */
export interface Trip {
  id: Uuid;
  tripCode: string;
  rideRequestId: Uuid | null;
  riderId: Uuid;
  driverId: Uuid | null;
  vehicleId: Uuid | null;
  vehicleTypeId: Uuid;
  city: string;

  pickupAddress: string;
  pickupLocation: GeoPoint;
  dropAddress: string;
  dropLocation: GeoPoint;
  actualDropAddress: string | null;
  actualDropLocation: GeoPoint | null;

  status: TripStatus;
  /** Four digits. Only ever sent to the rider, never to the driver. */
  otp: string;
  otpVerifiedAt: IsoDateTime | null;

  requestedAt: IsoDateTime;
  acceptedAt: IsoDateTime | null;
  arrivedAt: IsoDateTime | null;
  startedAt: IsoDateTime | null;
  completedAt: IsoDateTime | null;
  cancelledAt: IsoDateTime | null;
  cancelledByType: ActorType | null;
  cancelledById: Uuid | null;
  cancellationReason: string | null;

  estimatedDistanceKm: number;
  estimatedDurationMinutes: number;
  distanceKm: number;
  durationMinutes: number;
  waitingMinutes: number;

  fareRuleId: Uuid | null;
  surgeMultiplier: number;
  baseFare: Money;
  distanceFare: Money;
  timeFare: Money;
  waitingCharge: Money;
  nightSurcharge: Money;
  surgeAmount: Money;
  platformFee: Money;
  promoCodeId: Uuid | null;
  discountAmount: Money;
  totalFare: Money;

  commissionPercent: number;
  commissionAmount: Money;
  gstOnCommission: Money;
  driverEarning: Money;

  paymentMethod: PaymentMethod;
  paymentStatus: PaymentStatus;

  createdAt: IsoDateTime;
  updatedAt: IsoDateTime;
}

/** A trip with everything the rider and driver screens render. */
export interface TripDetails extends Trip {
  rider: UserSummary;
  driver: DriverProfile | null;
  vehicleType: VehicleType;
}

/** public.trip_status_history */
export interface TripStatusHistoryEntry {
  id: number;
  tripId: Uuid;
  fromStatus: TripStatus | null;
  toStatus: TripStatus;
  changedByType: ActorType;
  changedById: Uuid | null;
  location: GeoPoint | null;
  note: string | null;
  createdAt: IsoDateTime;
}

/** public.trip_locations */
export interface TripLocation {
  id: number;
  tripId: Uuid;
  driverId: Uuid;
  location: GeoPoint;
  bearing: number | null;
  speedKmph: number | null;
  accuracyM: number | null;
  recordedAt: IsoDateTime;
}

// ---------------------------------------------------------------------------
// Inputs
// ---------------------------------------------------------------------------

export interface BookRideInput {
  riderId: Uuid;
  vehicleTypeId: Uuid;
  city: string;
  pickupAddress: string;
  pickupLocation: GeoPoint;
  dropAddress: string;
  dropLocation: GeoPoint;
  paymentMethod: PaymentMethod;
  promoCodeId?: Uuid | null;
}

export interface CreateTripInput extends BookRideInput {
  rideRequestId?: Uuid | null;
  estimatedDistanceKm: number;
  estimatedDurationMinutes: number;
  surgeMultiplier: number;
}

export interface AcceptTripInput {
  driverId: Uuid;
  vehicleId: Uuid;
}

export interface StartTripInput {
  otp: string;
}

export interface CompleteTripInput {
  distanceKm: number;
  durationMinutes: number;
  waitingMinutes?: number;
  actualDropAddress?: string | null;
  actualDropLocation?: GeoPoint | null;
}

export interface CancelTripInput {
  cancelledByType: ActorType;
  cancelledById: Uuid;
  reason?: string | null;
}

export interface TripQuery {
  riderId?: Uuid;
  driverId?: Uuid;
  status?: TripStatus | TripStatus[];
  fromDate?: IsoDateTime;
  toDate?: IsoDateTime;
  page?: number;
  pageSize?: number;
}
