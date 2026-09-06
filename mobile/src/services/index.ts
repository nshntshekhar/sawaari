import { env } from '../config/env';
import { apiServices } from './api';
import { mockServices } from './mock';
import * as mockDemo from './mock';
import type { Services } from './types';

/**
 * The one place the app decides where its data comes from.
 *
 * Everything above this line — hooks, screens, components — imports the
 * services below and cannot tell which implementation it got. Flipping
 * EXPO_PUBLIC_USE_MOCK_DATA is the whole change; no other file differs between
 * a demo running on fixtures and the app talking to the API.
 */
const services: Services = env.useMockData ? mockServices : apiServices;

export const authService = services.auth;
export const userService = services.users;
export const pricingService = services.pricing;
export const tripService = services.trips;
export const driverService = services.drivers;
export const ratingService = services.ratings;
export const walletService = services.wallet;

export { services };
export * from './types';
export { ApiError } from './api/client';
export { getSession, requireSession, setSession, subscribeToSession, type Session } from './session';

/**
 * Demo affordances that exist only while the app runs on fixtures. Screens
 * check `env.useMockData` before offering them, so nothing here reaches a build
 * pointed at the real API.
 */
export const demo = env.useMockData
  ? {
      accounts: mockDemo.demoAccounts,
      createIncomingRequest: mockDemo.demoCreateIncomingRequest,
    }
  : null;
