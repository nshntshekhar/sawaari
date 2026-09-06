import { HttpStatus } from '@nestjs/common';
import { DomainErrorCode } from '@sawaari/shared';

/**
 * A rule the domain enforces, thrown by services and repositories alike.
 *
 * Carrying the HTTP status and a stable machine code here means the exception
 * filter stays dumb, and the mobile app can branch on `code` instead of
 * pattern-matching English.
 */
export class DomainError extends Error {
  constructor(
    readonly code: DomainErrorCode,
    message: string,
    readonly status: HttpStatus = HttpStatus.BAD_REQUEST,
    readonly details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'DomainError';
  }

  static notFound(entity: string, id: string): DomainError {
    return new DomainError('SAWAARI_NOT_FOUND', `${entity} ${id} was not found`, HttpStatus.NOT_FOUND, {
      entity,
      id,
    });
  }

  static forbidden(message: string): DomainError {
    return new DomainError('SAWAARI_FORBIDDEN', message, HttpStatus.FORBIDDEN);
  }

  static driverBusy(driverId: string, tripCode?: string): DomainError {
    return new DomainError(
      'SAWAARI_DRIVER_BUSY',
      `Driver already has a live trip${tripCode ? ` (${tripCode})` : ''}`,
      HttpStatus.CONFLICT,
      { driverId, tripCode },
    );
  }

  static riderBusy(riderId: string, tripCode?: string): DomainError {
    return new DomainError(
      'SAWAARI_RIDER_BUSY',
      `Rider already has a live trip${tripCode ? ` (${tripCode})` : ''}`,
      HttpStatus.CONFLICT,
      { riderId, tripCode },
    );
  }

  static invalidTransition(tripCode: string, from: string, to: string): DomainError {
    return new DomainError(
      'SAWAARI_INVALID_TRIP_TRANSITION',
      `Trip ${tripCode} cannot move from ${from} to ${to}`,
      HttpStatus.CONFLICT,
      { tripCode, from, to },
    );
  }

  static otpMismatch(tripCode: string): DomainError {
    return new DomainError(
      'SAWAARI_OTP_MISMATCH',
      `The OTP entered for trip ${tripCode} is not correct`,
      HttpStatus.BAD_REQUEST,
      { tripCode },
    );
  }

  static otpNotVerified(tripCode: string): DomainError {
    return new DomainError(
      'SAWAARI_OTP_NOT_VERIFIED',
      `Trip ${tripCode} cannot start before the start OTP is verified`,
      HttpStatus.CONFLICT,
      { tripCode },
    );
  }

  static insufficientBalance(walletId: string, balance: number, amount: number): DomainError {
    return new DomainError(
      'SAWAARI_INSUFFICIENT_BALANCE',
      `Wallet balance ₹${balance} is less than the ₹${amount} debit`,
      HttpStatus.CONFLICT,
      { walletId, balance, amount },
    );
  }

  static noFareRule(city: string, vehicleTypeId: string): DomainError {
    return new DomainError(
      'SAWAARI_NO_FARE_RULE',
      `No active fare rule for ${city} and that vehicle type`,
      HttpStatus.UNPROCESSABLE_ENTITY,
      { city, vehicleTypeId },
    );
  }

  static noCommissionSetting(city: string, vehicleTypeId: string): DomainError {
    return new DomainError(
      'SAWAARI_NO_COMMISSION_SETTING',
      `No active commission setting for ${city} and that vehicle type`,
      HttpStatus.UNPROCESSABLE_ENTITY,
      { city, vehicleTypeId },
    );
  }

  static promoInvalid(reason: string): DomainError {
    return new DomainError('SAWAARI_PROMO_INVALID', reason, HttpStatus.UNPROCESSABLE_ENTITY);
  }
}
