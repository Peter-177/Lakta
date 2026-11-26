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
