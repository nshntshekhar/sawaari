import type { GeoPoint, IsoDateTime, Uuid } from './common';
import type { PaymentMethod, SupportedLanguage, UserStatus } from './enums';

/** public.users */
export interface User {
  id: Uuid;
  fullName: string;
  /** E.164, always +91XXXXXXXXXX. */
  phone: string;
  email: string | null;
  profilePhotoUrl: string | null;
  preferredLanguage: SupportedLanguage;
  city: string | null;
  homeAddress: string | null;
  homeLocation: GeoPoint | null;
  workAddress: string | null;
  workLocation: GeoPoint | null;
  defaultPaymentMethod: PaymentMethod;
  referralCode: string | null;
  referredByUserId: Uuid | null;
  /** Maintained by trg_ratings_update_aggregates. Never written by the API. */
  ratingAverage: number;
  ratingCount: number;
  totalTrips: number;
  status: UserStatus;
  phoneVerifiedAt: IsoDateTime | null;
  emailVerifiedAt: IsoDateTime | null;
  lastActiveAt: IsoDateTime | null;
  createdAt: IsoDateTime;
  updatedAt: IsoDateTime;
}

/** What the app shows about the person on the other side of a trip. */
export interface UserSummary {
  id: Uuid;
  fullName: string;
  phone: string;
  profilePhotoUrl: string | null;
  ratingAverage: number;
}

export interface CreateUserInput {
  fullName: string;
  phone: string;
  email?: string | null;
  preferredLanguage?: SupportedLanguage;
  city?: string | null;
  referredByCode?: string | null;
}

export interface UpdateUserInput {
  fullName?: string;
  email?: string | null;
  preferredLanguage?: SupportedLanguage;
  city?: string | null;
  homeAddress?: string | null;
  homeLocation?: GeoPoint | null;
  workAddress?: string | null;
  workLocation?: GeoPoint | null;
  defaultPaymentMethod?: PaymentMethod;
}

export interface SavedPlace {
  label: 'home' | 'work';
  address: string;
  location: GeoPoint;
}
