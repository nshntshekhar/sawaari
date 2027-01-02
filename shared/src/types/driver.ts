import type { GeoPoint, IsoDate, IsoDateTime, Money, Uuid } from './common';
import type { DriverAvailability, DriverVerificationStatus } from './enums';
import type { VehicleWithType } from './vehicle';

/** public.drivers */
export interface Driver {
  id: Uuid;
  /** A driver is also a users row — one phone, one login, both apps. */
  userId: Uuid;
  licenseNumber: string;
  licenseExpiry: IsoDate;
  /** Last four digits only; full government IDs are never persisted. */
  aadhaarLast4: string | null;
  aadhaarVerified: boolean;
  dateOfBirth: IsoDate | null;
  addressLine: string | null;
  city: string;
  district: string | null;
  state: string;
  pincode: string | null;
  verificationStatus: DriverVerificationStatus;
  verifiedAt: IsoDateTime | null;
  rejectionReason: string | null;
  /** Why they are off the road, cleared by fn_drivers_validate on reinstate. */
  suspensionReason: string | null;
  suspendedAt: IsoDateTime | null;
  availability: DriverAvailability;
  activeVehicleId: Uuid | null;
  currentLocation: GeoPoint | null;
  currentBearing: number | null;
  locationUpdatedAt: IsoDateTime | null;
  ratingAverage: number;
  ratingCount: number;
  totalTrips: number;
  totalEarnings: Money;
  acceptanceRate: number;
  cancellationRate: number;
  upiId: string | null;
  bankAccountName: string | null;
  bankAccountLast4: string | null;
  bankIfsc: string | null;
  onboardedAt: IsoDateTime | null;
  createdAt: IsoDateTime;
  updatedAt: IsoDateTime;
}

/** What the rider sees on the Driver Assigned and On Trip screens. */
export interface DriverProfile {
  id: Uuid;
  userId: Uuid;
  fullName: string;
  phone: string;
  profilePhotoUrl: string | null;
  ratingAverage: number;
  totalTrips: number;
  vehicle: VehicleWithType | null;
}

export interface DriverLocationUpdate {
  driverId: Uuid;
  location: GeoPoint;
  bearing?: number | null;
  speedKmph?: number | null;
  accuracyMetres?: number | null;
  recordedAt?: IsoDateTime;
}

/** One row of fn_nearby_drivers. */
export interface NearbyDriver {
  driverId: Uuid;
  vehicleId: Uuid;
  fullName: string;
  ratingAverage: number;
  distanceMetres: number;
}

export interface SetAvailabilityInput {
  availability: Extract<DriverAvailability, 'online' | 'offline'>;
}
