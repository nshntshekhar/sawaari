/**
 * @sawaari/shared — the vocabulary both the API and the app speak.
 *
 * Every entity type here mirrors a table in database/schema.sql. When the
 * schema changes, this package changes in the same commit, and the compiler
 * finds the callers.
 */

export * from './types/common';
export * from './types/enums';
export * from './types/user';
export * from './types/driver';
export * from './types/vehicle';
export * from './types/pricing';
export * from './types/trip';
export * from './types/wallet';
export * from './types/payment';
export * from './types/rating';
export * from './types/earnings';
export * from './types/support';
export * from './types/auth';
export * from './types/admin';
export * from './types/dispatch';
export * from './documents';
export * from './money';
export * from './fare';
export * from './constants';
