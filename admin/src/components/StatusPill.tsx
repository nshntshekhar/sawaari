import type { TripStatus } from '@sawaari/shared';

/**
 * How a trip status reads on screen.
 *
 * The labels are the operator's words, not the database's: the enum value is
 * `in_progress`, what ops says is "on trip". The mapping lives here so every
 * screen says the same thing.
 */
const STATUS: Record<TripStatus, { label: string; tone: string }> = {
  requested: { label: 'Waiting for driver', tone: 'warning' },
  accepted: { label: 'Driver on the way', tone: 'info' },
  arrived: { label: 'At pickup', tone: 'brand' },
  in_progress: { label: 'On trip', tone: 'success' },
  completed: { label: 'Completed', tone: 'neutral' },
  cancelled: { label: 'Cancelled', tone: 'danger' },
};

export function StatusPill({ status }: { status: TripStatus }): JSX.Element {
  const { label, tone } = STATUS[status];
  return (
    <span className={`pill pill--${tone}`} title={status}>
      {label}
    </span>
  );
}

export const statusLabel = (status: TripStatus): string => STATUS[status].label;
