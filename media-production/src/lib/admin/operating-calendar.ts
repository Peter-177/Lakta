import { DateTime } from 'luxon';

const CAIRO_TZ = 'Africa/Cairo';

/**
 * The operating day in progress, as YYYY-MM-DD. Sessions run until 04:00, so the
 * hours before 04:00 Cairo still belong to the previous day.
 */
export function currentOperatingDay(now: DateTime = DateTime.now()): string {
  const cairo = now.setZone(CAIRO_TZ);
  return (cairo.hour < 4 ? cairo.minus({ days: 1 }) : cairo).toISODate()!;
}

/** The operating day a session belongs to; after-midnight sessions count for the day before. */
export function operatingDayOf(slotStartUtc: string): string {
  return currentOperatingDay(DateTime.fromISO(slotStartUtc, { zone: 'utc' }));
}

/** When an operating day's sessions can start: 04:00 Cairo until 04:00 the next day. */
export function operatingDayBoundsUtc(day: string): { from: string; to: string } {
  const start = DateTime.fromISO(day, { zone: CAIRO_TZ }).set({ hour: 4 });
  return { from: start.toUTC().toISO()!, to: start.plus({ days: 1 }).toUTC().toISO()! };
}

/** The Saturday-to-Friday week containing the current operating day (004 FR-022). */
export function currentOperatingWeek(now: DateTime = DateTime.now()): {
  from: string;
  to: string;
} {
  const day = DateTime.fromISO(currentOperatingDay(now), { zone: CAIRO_TZ });
  // luxon weekday: Monday=1 … Saturday=6, Sunday=7
  const saturday = day.minus({ days: (day.weekday + 1) % 7 });
  return { from: saturday.toISODate()!, to: saturday.plus({ days: 6 }).toISODate()! };
}
