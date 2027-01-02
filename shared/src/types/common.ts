/** A v4 UUID as produced by gen_random_uuid(). */
export type Uuid = string;

/** An ISO-8601 timestamp with offset, e.g. '2026-09-06T09:12:00.000Z'. */
export type IsoDateTime = string;

/** An ISO-8601 calendar date, e.g. '2026-09-06'. */
export type IsoDate = string;

/**
 * Rupees, to two decimal places.
 *
 * Postgres stores money as `numeric`, which the pg driver hands back as a
 * string to avoid float loss. The Postgres repositories parse it exactly once,
 * at the boundary, so nothing above the repository layer ever sees a string
 * where a rupee amount belongs.
 */
export type Money = number;

/** A WGS-84 point. Longitude first, matching ST_MakePoint(lon, lat). */
export interface GeoPoint {
  longitude: number;
  latitude: number;
}

/** Every successful response body from the API has this shape. */
export interface ApiResponse<T> {
  data: T;
  meta?: ResponseMeta;
}

export interface ResponseMeta {
  page?: number;
  pageSize?: number;
  total?: number;
  totalPages?: number;
  [key: string]: unknown;
}

/** Every error response body from the API has this shape. */
export interface ApiErrorResponse {
  statusCode: number;
  message: string | string[];
  error: string;
  timestamp: IsoDateTime;
  path: string;
  /** Stable machine-readable code, e.g. 'SAWAARI_DRIVER_BUSY'. */
  code?: string;
}

export interface PageQuery {
  page?: number;
  pageSize?: number;
}

export interface Paginated<T> {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

/** Domain error codes the API returns in ApiErrorResponse.code. */
export const DOMAIN_ERROR_CODE = [
  'SAWAARI_DRIVER_BUSY',
  'SAWAARI_RIDER_BUSY',
  'SAWAARI_INVALID_TRIP_TRANSITION',
  'SAWAARI_OTP_NOT_VERIFIED',
  'SAWAARI_OTP_MISMATCH',
  'SAWAARI_NO_FARE_RULE',
  'SAWAARI_NO_COMMISSION_SETTING',
  'SAWAARI_INSUFFICIENT_BALANCE',
  'SAWAARI_WALLET_LOCKED',
  'SAWAARI_WALLET_NOT_FOUND',
  'SAWAARI_PROMO_INVALID',
  'SAWAARI_DUPLICATE_REFERENCE',
  'SAWAARI_NOT_FOUND',
  'SAWAARI_FORBIDDEN',
  'SAWAARI_APPEND_ONLY',
  // Dispatch
  'SAWAARI_TRIP_NOT_DISPATCHABLE',
  'SAWAARI_DRIVER_NOT_VERIFIED',
  'SAWAARI_OFFER_ALREADY_SENT',
  'SAWAARI_OFFER_ALREADY_ANSWERED',
  'SAWAARI_OFFER_EXPIRED',
  /** Someone else accepted first. An ordinary outcome, not a failure. */
  'SAWAARI_OFFER_GONE',
  'SAWAARI_SOS_INVALID_TRANSITION',
  'SAWAARI_SOS_NO_REASON',
  'SAWAARI_SOS_NO_OPERATOR',
] as const;
export type DomainErrorCode = (typeof DOMAIN_ERROR_CODE)[number];
