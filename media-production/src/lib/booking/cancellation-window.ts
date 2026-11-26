import { DateTime } from 'luxon';

/**
 * Returns the free-cancellation deadline (UTC ISO string), or null if no free window.
 * Formula: MIN(confirmedAt + 24h, slotStartUtc - 24h)
 * Returns null if the computed deadline is at or before confirmedAt (no window exists).
 *
 * Constitution Principle I: THIS IS THE SINGLE SOURCE OF TRUTH.
 * This value is computed server-side only and stored in free_cancellation_deadline_utc.
 * It is NEVER recomputed on the client.
 */
export function computeFreeCancellationDeadline(
  confirmedAtUtc: string,
  slotStartUtc: string,
): string | null {
  const confirmed = DateTime.fromISO(confirmedAtUtc, { zone: 'utc' });
  const slotStart = DateTime.fromISO(slotStartUtc, { zone: 'utc' });
  const deadline1 = confirmed.plus({ hours: 24 });
  const deadline2 = slotStart.minus({ hours: 24 });
  const deadline = DateTime.min(deadline1, deadline2);
  if (deadline <= confirmed) return null;
  return deadline.toISO()!;
}
