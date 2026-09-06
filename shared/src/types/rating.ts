import type { IsoDateTime, Money, Uuid } from './common';
import type { RatingRole } from './enums';

/** public.ratings — at most one row per trip per side. */
export interface Rating {
  id: Uuid;
  tripId: Uuid;
  role: RatingRole;
  raterUserId: Uuid;
  rateeUserId: Uuid;
  driverId: Uuid | null;
  score: number;
  tags: string[];
  comment: string | null;
  /** Paid straight to the driver; outside the fare and outside commission. */
  tipAmount: Money;
  createdAt: IsoDateTime;
}

export interface SubmitRatingInput {
  tripId: Uuid;
  role: RatingRole;
  raterUserId: Uuid;
  score: number;
  tags?: string[];
  comment?: string | null;
  tipAmount?: Money;
}

/** The quick-tag chips on the Rate & Pay screen. */
export const RIDER_TO_DRIVER_TAGS = [
  'Safe driving',
  'Clean vehicle',
  'On time',
  'Polite',
  'Knows the routes',
] as const;

export const DRIVER_TO_RIDER_TAGS = [
  'Polite',
  'Ready on time',
  'Clear directions',
  'Fair payment',
] as const;

export const TIP_OPTIONS: readonly Money[] = [0, 10, 20, 30];
