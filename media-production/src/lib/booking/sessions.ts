/**
 * Booking rules for hourly, multi-session orders. Pure and safe to import anywhere;
 * the server re-applies every rule, so the browser copy is only for guidance.
 */
export const MIN_SESSION_HOURS = 2;
/**
 * The deposit for every hour booked. The database stores the amount itself (c_deposit_per_hour
 * in booking_create and booking_pay_with_balance, migration 015): change both together.
 */
export const HOURLY_DEPOSIT_EGP = 50;
/** Stops one unpaid order from holding a large part of the calendar. */
export const MAX_ORDER_HOURS = 20;

const HOUR_MS = 3_600_000;

export interface TimeRange {
  startUtc: string;
  endUtc: string;
}

export const depositForHours = (hours: number) => hours * HOURLY_DEPOSIT_EGP;

export const rangeHours = (range: TimeRange) =>
  (Date.parse(range.endUtc) - Date.parse(range.startUtc)) / HOUR_MS;

export const totalHours = (ranges: TimeRange[]) =>
  ranges.reduce((sum, range) => sum + rangeHours(range), 0);

export const shiftHour = (utc: string, hours: number) =>
  new Date(Date.parse(utc) + hours * HOUR_MS).toISOString();

/** Joins selected one-hour starts into continuous sessions, in time order. */
export function mergeHours(hourStarts: string[]): TimeRange[] {
  const sessions: TimeRange[] = [];
  for (const start of [...new Set(hourStarts)].sort()) {
    const last = sessions[sessions.length - 1];
    if (last && last.endUtc === start) last.endUtc = shiftHour(start, 1);
    else sessions.push({ startUtc: start, endUtc: shiftHour(start, 1) });
  }
  return sessions;
}

export const rangesOverlap = (a: TimeRange, b: TimeRange) =>
  Date.parse(a.startUtc) < Date.parse(b.endUtc) && Date.parse(b.startUtc) < Date.parse(a.endUtc);

/** Bookings made before multi-session orders have only their start and end. */
export function bookingSessions(booking: {
  sessions?: { start_utc: string; end_utc: string }[];
  slot_start_utc: string;
  slot_end_utc: string;
}): TimeRange[] {
  if (!booking.sessions?.length) {
    return [{ startUtc: booking.slot_start_utc, endUtc: booking.slot_end_utc }];
  }
  return booking.sessions.map((s) => ({ startUtc: s.start_utc, endUtc: s.end_utc }));
}

/** The one-hour starts that make up a continuous session. */
export const hoursOf = (session: TimeRange) =>
  Array.from({ length: rangeHours(session) }, (_, i) => shiftHour(session.startUtc, i));

/** Whether `duration` back-to-back hours from `start` are all free and not already chosen. */
export function canStartAt(
  start: string,
  duration: number,
  openHours: ReadonlySet<string>,
  selected: ReadonlySet<string>,
): boolean {
  for (let i = 0; i < duration; i++) {
    const hour = shiftHour(start, i);
    if (!openHours.has(hour) || selected.has(hour)) return false;
  }
  return true;
}
