import { env } from '../config/env';
import { apiServices } from './api';
import { mockServices } from './mock';
import type { Services } from './types';

/**
 * The switch.
 *
 * One line decides whether the whole console reads JSON fixtures or calls the
 * API. Nothing else in src/ imports from ./mock or ./api — screens call React
 * Query hooks, the hooks call `services`, and flipping VITE_USE_MOCK_DATA
 * changes the data source without changing a single other file.
 */
export const services: Services = env.useMockData ? mockServices : apiServices;

export type { IAdminAuthService, IAdminTripsService, Services } from './types';
export { ServiceError } from './types';
