import type { Uuid } from '@sawaari/shared';

export type AuthStackParamList = {
  SignIn: undefined;
};

export type RiderStackParamList = {
  Home: undefined;
  Searching: { tripId: Uuid };
  DriverAssigned: { tripId: Uuid };
  OnTrip: { tripId: Uuid };
  Rating: { tripId: Uuid };
};

export type DriverTabParamList = {
  Dashboard: undefined;
  Earnings: undefined;
};

export type DriverStackParamList = {
  DriverTabs: undefined;
  RideRequest: { tripId: Uuid };
  ActiveTrip: { tripId: Uuid };
};
