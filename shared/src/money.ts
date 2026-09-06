import type { Money } from './types/common';

/** Round to paise. Used everywhere a component of a fare is computed. */
export const round2 = (value: number): Money => Math.round((value + Number.EPSILON) * 100) / 100;

/** Round to whole rupees, matching ROUND(numeric, 0) in fn_calculate_fare. */
export const roundRupees = (value: number): Money => Math.round(value + Number.EPSILON);

/**
 * The pg driver returns `numeric` as a string so no precision is lost in
 * transit. Repositories call this once, at the boundary.
 */
export const parseMoney = (value: string | number | null | undefined): Money => {
  if (value === null || value === undefined) return 0;
  const parsed = typeof value === 'number' ? value : Number.parseFloat(value);
  return Number.isFinite(parsed) ? round2(parsed) : 0;
};

/** '₹1,187.45' — paise dropped when the amount is whole rupees. */
export const formatInr = (amount: Money, options?: { alwaysPaise?: boolean }): string => {
  const showPaise = options?.alwaysPaise === true || !Number.isInteger(amount);
  return `₹${amount.toLocaleString('en-IN', {
    minimumFractionDigits: showPaise ? 2 : 0,
    maximumFractionDigits: showPaise ? 2 : 0,
  })}`;
};
