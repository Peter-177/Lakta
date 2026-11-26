import { randomUUID } from 'crypto';
import { readDb, writeDb, type JsonDatabase } from '@/lib/db/json-store';

/** An upload that arrives just after the deadline is still accepted (003 FR-003). */
export const HOLD_GRACE_MS = 60_000;

/** Marks every overdue unpaid booking in `db` as expired. Returns how many changed. */
export function expireOverdueHolds(db: JsonDatabase, now: Date = new Date()): number {
  const nowIso = now.toISOString();
  let expired = 0;
  for (const booking of db.bookings) {
    if (
      booking.status !== 'awaiting_payment' ||
      !booking.expires_at ||
      now.getTime() <= Date.parse(booking.expires_at) + HOLD_GRACE_MS
    ) {
      continue;
    }
    booking.status = 'expired';
    booking.updated_at = nowIso;
    (booking.audit_log ??= []).push({
      id: randomUUID(),
      actor_type: 'system',
      actor_id: null,
      action: 'expired',
      previous_status: 'awaiting_payment',
      new_status: 'expired',
      reason: null,
      created_at: nowIso,
    });
    expired++;
  }
  return expired;
}

/**
 * Applies expiry to the stored data. Call it before reading booking state, so freed
 * hours show as available without waiting for a scheduled job.
 */
export function releaseExpiredHolds(): number {
  const db = readDb();
  const expired = expireOverdueHolds(db);
  // No await between the read and the write, so one Node process cannot lose an update.
  if (expired > 0) writeDb(db);
  return expired;
}
