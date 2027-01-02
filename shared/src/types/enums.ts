/**
 * Every enum here is a 1:1 mirror of a PostgreSQL ENUM type in
 * database/schema.sql. The string values ARE the database values — do not
 * rename one without a migration.
 */

export const USER_STATUS = ['active', 'suspended', 'deleted'] as const;
export type UserStatus = (typeof USER_STATUS)[number];

export const DRIVER_VERIFICATION_STATUS = [
  'pending',
  'documents_submitted',
  'verified',
  'rejected',
  'suspended',
] as const;
export type DriverVerificationStatus = (typeof DRIVER_VERIFICATION_STATUS)[number];

export const DRIVER_AVAILABILITY = ['offline', 'online', 'on_trip'] as const;
export type DriverAvailability = (typeof DRIVER_AVAILABILITY)[number];

export const VEHICLE_STATUS = ['pending', 'active', 'inactive', 'rejected'] as const;
export type VehicleStatus = (typeof VEHICLE_STATUS)[number];

export const RIDE_REQUEST_STATUS = [
  'searching',
  'matched',
  'no_drivers',
  'expired',
  'cancelled',
] as const;
export type RideRequestStatus = (typeof RIDE_REQUEST_STATUS)[number];

export const TRIP_STATUS = [
  'requested',
  'accepted',
  'arrived',
  'in_progress',
  'completed',
  'cancelled',
] as const;
export type TripStatus = (typeof TRIP_STATUS)[number];

/** Statuses in which a trip occupies a driver and a rider. */
export const LIVE_TRIP_STATUSES: readonly TripStatus[] = [
  'requested',
  'accepted',
  'arrived',
  'in_progress',
];

export const isLiveTripStatus = (status: TripStatus): boolean =>
  LIVE_TRIP_STATUSES.includes(status);

/**
 * Legal transitions, mirroring fn_trips_validate_transition. The API checks
 * this table so it can answer 409 with a readable message; the database
 * enforces the same rule regardless.
 */
export const TRIP_TRANSITIONS: Readonly<Record<TripStatus, readonly TripStatus[]>> = {
  requested: ['accepted', 'cancelled'],
  accepted: ['arrived', 'cancelled'],
  arrived: ['in_progress', 'cancelled'],
  in_progress: ['completed', 'cancelled'],
  completed: [],
  cancelled: [],
};

export const canTransition = (from: TripStatus, to: TripStatus): boolean =>
  TRIP_TRANSITIONS[from].includes(to);

export const ACTOR_TYPE = ['rider', 'driver', 'admin', 'system'] as const;
export type ActorType = (typeof ACTOR_TYPE)[number];

export const PAYMENT_METHOD = ['cash', 'upi', 'card', 'wallet'] as const;
export type PaymentMethod = (typeof PAYMENT_METHOD)[number];

export const PAYMENT_STATUS = [
  'pending',
  'processing',
  'success',
  'failed',
  'refunded',
] as const;
export type PaymentStatus = (typeof PAYMENT_STATUS)[number];

export const WALLET_OWNER_TYPE = ['rider', 'driver'] as const;
export type WalletOwnerType = (typeof WALLET_OWNER_TYPE)[number];

export const WALLET_TXN_TYPE = ['credit', 'debit'] as const;
export type WalletTxnType = (typeof WALLET_TXN_TYPE)[number];

export const WALLET_TXN_CATEGORY = [
  'topup',
  'trip_payment',
  'trip_earning',
  'commission',
  'refund',
  'promo_cashback',
  'payout',
  'adjustment',
  'cancellation_fee',
] as const;
export type WalletTxnCategory = (typeof WALLET_TXN_CATEGORY)[number];

export const PROMO_DISCOUNT_TYPE = ['flat', 'percentage'] as const;
export type PromoDiscountType = (typeof PROMO_DISCOUNT_TYPE)[number];

export const RATING_ROLE = ['rider_to_driver', 'driver_to_rider'] as const;
export type RatingRole = (typeof RATING_ROLE)[number];

export const SOS_STATUS = ['raised', 'acknowledged', 'resolved', 'false_alarm'] as const;
export type SosStatus = (typeof SOS_STATUS)[number];

export const NOTIFICATION_CHANNEL = ['push', 'sms', 'email', 'in_app'] as const;
export type NotificationChannel = (typeof NOTIFICATION_CHANNEL)[number];

export const NOTIFICATION_STATUS = ['queued', 'sent', 'delivered', 'failed'] as const;
export type NotificationStatus = (typeof NOTIFICATION_STATUS)[number];

export const TICKET_STATUS = [
  'open',
  'in_progress',
  'waiting_on_user',
  'resolved',
  'closed',
] as const;
export type TicketStatus = (typeof TICKET_STATUS)[number];

export const TICKET_PRIORITY = ['low', 'medium', 'high', 'urgent'] as const;
export type TicketPriority = (typeof TICKET_PRIORITY)[number];

export const ADMIN_ROLE = [
  'super_admin',
  'ops_manager',
  'support_agent',
  'finance',
  'read_only',
] as const;
export type AdminRole = (typeof ADMIN_ROLE)[number];

export const AUDIT_ACTION = ['insert', 'update', 'delete', 'login', 'logout', 'export'] as const;
export type AuditAction = (typeof AUDIT_ACTION)[number];

/** Vehicle type codes seeded by database/reference_data.sql. */
export const VEHICLE_TYPE_CODE = ['bike', 'auto', 'cab_mini', 'cab_sedan', 'suv'] as const;
export type VehicleTypeCode = (typeof VEHICLE_TYPE_CODE)[number];

export const SUPPORTED_LANGUAGE = ['en', 'hi', 'bho'] as const;
export type SupportedLanguage = (typeof SUPPORTED_LANGUAGE)[number];
