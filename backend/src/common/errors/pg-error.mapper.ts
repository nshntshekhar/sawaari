import { HttpStatus } from '@nestjs/common';
import { DomainErrorCode } from '@sawaari/shared';
import { DomainError } from './domain.error';

interface PgLikeError {
  code?: string;
  message?: string;
  constraint?: string;
}

const isPgError = (error: unknown): error is PgLikeError =>
  typeof error === 'object' && error !== null && ('code' in error || 'message' in error);

/** Messages raised by the triggers in database/schema.sql. */
const DOMAIN_PREFIXES: Array<{ prefix: string; code: DomainErrorCode; status: HttpStatus }> = [
  { prefix: 'SAWAARI_DRIVER_BUSY', code: 'SAWAARI_DRIVER_BUSY', status: HttpStatus.CONFLICT },
  { prefix: 'SAWAARI_RIDER_BUSY', code: 'SAWAARI_RIDER_BUSY', status: HttpStatus.CONFLICT },
  {
    prefix: 'SAWAARI_INVALID_TRIP_TRANSITION',
    code: 'SAWAARI_INVALID_TRIP_TRANSITION',
    status: HttpStatus.CONFLICT,
  },
  { prefix: 'SAWAARI_OTP_NOT_VERIFIED', code: 'SAWAARI_OTP_NOT_VERIFIED', status: HttpStatus.CONFLICT },
  {
    prefix: 'SAWAARI_NO_FARE_RULE',
    code: 'SAWAARI_NO_FARE_RULE',
    status: HttpStatus.UNPROCESSABLE_ENTITY,
  },
  {
    prefix: 'SAWAARI_NO_COMMISSION_SETTING',
    code: 'SAWAARI_NO_COMMISSION_SETTING',
    status: HttpStatus.UNPROCESSABLE_ENTITY,
  },
  {
    prefix: 'SAWAARI_INSUFFICIENT_BALANCE',
    code: 'SAWAARI_INSUFFICIENT_BALANCE',
    status: HttpStatus.CONFLICT,
  },
  { prefix: 'SAWAARI_WALLET_LOCKED', code: 'SAWAARI_WALLET_LOCKED', status: HttpStatus.CONFLICT },
  { prefix: 'SAWAARI_WALLET_NOT_FOUND', code: 'SAWAARI_WALLET_NOT_FOUND', status: HttpStatus.NOT_FOUND },
  { prefix: 'SAWAARI_APPEND_ONLY', code: 'SAWAARI_APPEND_ONLY', status: HttpStatus.CONFLICT },
  {
    prefix: 'SAWAARI_SOS_INVALID_TRANSITION',
    code: 'SAWAARI_SOS_INVALID_TRANSITION',
    status: HttpStatus.CONFLICT,
  },
  {
    prefix: 'SAWAARI_SOS_NO_REASON',
    code: 'SAWAARI_SOS_NO_REASON',
    status: HttpStatus.BAD_REQUEST,
  },
  {
    prefix: 'SAWAARI_SOS_NO_OPERATOR',
    code: 'SAWAARI_SOS_NO_OPERATOR',
    status: HttpStatus.BAD_REQUEST,
  },
  // The driver lifecycle — raised by fn_drivers_validate and
  // fn_vehicles_validate. A conflict where the row is in the wrong state, a
  // bad request where the caller left something out.
  {
    prefix: 'SAWAARI_DRIVER_INVALID_TRANSITION',
    code: 'SAWAARI_DRIVER_INVALID_TRANSITION',
    status: HttpStatus.CONFLICT,
  },
  { prefix: 'SAWAARI_DRIVER_ON_TRIP', code: 'SAWAARI_DRIVER_ON_TRIP', status: HttpStatus.CONFLICT },
  {
    prefix: 'SAWAARI_DRIVER_NO_REASON',
    code: 'SAWAARI_DRIVER_NO_REASON',
    status: HttpStatus.BAD_REQUEST,
  },
  {
    prefix: 'SAWAARI_DRIVER_NO_OPERATOR',
    code: 'SAWAARI_DRIVER_NO_OPERATOR',
    status: HttpStatus.BAD_REQUEST,
  },
  {
    prefix: 'SAWAARI_DRIVER_NO_VEHICLE',
    code: 'SAWAARI_DRIVER_NO_VEHICLE',
    status: HttpStatus.CONFLICT,
  },
  {
    prefix: 'SAWAARI_VEHICLE_NOT_OWNED',
    code: 'SAWAARI_VEHICLE_NOT_OWNED',
    status: HttpStatus.BAD_REQUEST,
  },
  {
    prefix: 'SAWAARI_VEHICLE_NOT_ACTIVE',
    code: 'SAWAARI_VEHICLE_NOT_ACTIVE',
    status: HttpStatus.CONFLICT,
  },
  { prefix: 'SAWAARI_VEHICLE_IN_USE', code: 'SAWAARI_VEHICLE_IN_USE', status: HttpStatus.CONFLICT },
  // Dispatch — raised by fn_trip_offers_validate.
  {
    prefix: 'SAWAARI_TRIP_NOT_DISPATCHABLE',
    code: 'SAWAARI_TRIP_NOT_DISPATCHABLE',
    status: HttpStatus.CONFLICT,
  },
  {
    prefix: 'SAWAARI_DRIVER_NOT_VERIFIED',
    code: 'SAWAARI_DRIVER_NOT_VERIFIED',
    status: HttpStatus.FORBIDDEN,
  },
  {
    prefix: 'SAWAARI_OFFER_ALREADY_ANSWERED',
    code: 'SAWAARI_OFFER_ALREADY_ANSWERED',
    status: HttpStatus.CONFLICT,
  },
  { prefix: 'SAWAARI_OFFER_EXPIRED', code: 'SAWAARI_OFFER_EXPIRED', status: HttpStatus.CONFLICT },
  {
    prefix: 'SAWAARI_DUPLICATE_REFERENCE',
    code: 'SAWAARI_DUPLICATE_REFERENCE',
    status: HttpStatus.CONFLICT,
  },
];

/**
 * Turn a Postgres error into the same DomainError the mock repositories throw,
 * so the API answers identically whichever implementation is in play.
 */
export function mapPostgresError(error: unknown): unknown {
  if (!isPgError(error)) return error;

  const message = error.message ?? '';

  for (const { prefix, code, status } of DOMAIN_PREFIXES) {
    if (message.startsWith(prefix)) {
      return new DomainError(code, message.slice(prefix.length + 2).trim() || message, status);
    }
  }

  // The partial unique indexes fire before the trigger can in a race.
  if (error.code === '23505') {
    if (error.constraint === 'uq_trips_one_live_per_driver') return DomainError.driverBusy('unknown');
    if (error.constraint === 'uq_trips_one_live_per_rider') return DomainError.riderBusy('unknown');

    // Onboarding hits these three constantly — the same driver typed in
    // twice, or a plate already on the books. "That record already exists"
    // does not tell an operator which field to fix.
    if (error.constraint === 'uq_users_phone') {
      return new DomainError(
        'SAWAARI_PHONE_IN_USE',
        'That phone number already belongs to an account.',
        HttpStatus.CONFLICT,
      );
    }
    if (error.constraint === 'uq_drivers_license') {
      return new DomainError(
        'SAWAARI_LICENCE_IN_USE',
        'That licence number is already registered to a driver.',
        HttpStatus.CONFLICT,
      );
    }
    if (error.constraint === 'uq_vehicles_regno') {
      return new DomainError(
        'SAWAARI_REGISTRATION_IN_USE',
        'That registration number is already on another vehicle.',
        HttpStatus.CONFLICT,
      );
    }
    return new DomainError('SAWAARI_NOT_FOUND', 'That record already exists', HttpStatus.CONFLICT);
  }

  return error;
}
