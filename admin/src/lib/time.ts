/**
 * Time, as an operator in Bihar reads it.
 *
 * Everything the API returns is UTC with an offset. Everything on screen is
 * Asia/Kolkata, because that is the only clock anyone in the room is using,
 * and an ops console that shows two timezones causes incidents.
 */

const IST = 'Asia/Kolkata';

const timeFormatter = new Intl.DateTimeFormat('en-IN', {
  timeZone: IST,
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

const secondsFormatter = new Intl.DateTimeFormat('en-IN', {
  timeZone: IST,
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: false,
});

const dateTimeFormatter = new Intl.DateTimeFormat('en-IN', {
  timeZone: IST,
  day: '2-digit',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

const dateFormatter = new Intl.DateTimeFormat('en-IN', {
  timeZone: IST,
  day: '2-digit',
  month: 'short',
  year: 'numeric',
});

/**
 * '31 Jan 2027' — for expiry dates, which are calendar dates, not instants.
 *
 * Strictly a calendar date: handing it a full timestamp builds
 * '...T12:00:00ZT00:00:00Z' and throws. Use formatDay for an instant.
 */
export const formatDate = (isoDate: string): string =>
  dateFormatter.format(new Date(`${isoDate}T00:00:00Z`));

/** '31 Jan 2027' from an instant — the IST day it fell on, without the time. */
export const formatDay = (iso: string): string => dateFormatter.format(new Date(iso));

/** '14:32' */
export const formatTime = (iso: string): string => timeFormatter.format(new Date(iso));

/**
 * '14:32:08'. GPS fixes on a trail can be seconds apart, and "which of these
 * two dots came first" is not answerable to the minute.
 */
export const formatIstTime = (iso: string): string => secondsFormatter.format(new Date(iso));

/** '06 Sep, 14:32' */
export const formatDateTime = (iso: string): string => dateTimeFormatter.format(new Date(iso));

/**
 * '4m ago'. Minutes matter on a live board — a trip waiting 11 minutes for a
 * driver is the one to look at — so this stays coarse above an hour and
 * precise below it.
 */
export function formatAge(iso: string, now = Date.now()): string {
  const seconds = Math.max(Math.round((now - Date.parse(iso)) / 1000), 0);
  if (seconds < 45) return 'just now';
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ${minutes % 60}m ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

/** Minutes between two instants, rounded. */
export const minutesBetween = (fromIso: string, toIso: string | number = Date.now()): number =>
  Math.round(
    ((typeof toIso === 'number' ? toIso : Date.parse(toIso)) - Date.parse(fromIso)) / 60_000,
  );

/** Midnight in IST for the day containing `at`, as an ISO instant. */
export function istDayStartIso(at: Date = new Date()): string {
  const offsetMs = 5.5 * 60 * 60 * 1000;
  const dayMs = 24 * 60 * 60 * 1000;
  const start = Math.floor((at.getTime() + offsetMs) / dayMs) * dayMs - offsetMs;
  return new Date(start).toISOString();
}
