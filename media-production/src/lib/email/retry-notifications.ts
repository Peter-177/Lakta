import type { NotificationPayload, NotificationType } from '@/types/notifications';
import { readDb, writeDb, type NotificationLog } from '@/lib/db/json-store';
import { buildPayload, loadNotifiableBooking, type NotifiableBooking } from './notify-booking';
import { MAX_ATTEMPTS, RETRY_WINDOW_MS, sendNotification } from './send-notification';

export function isStillRelevant(
  type: NotificationType,
  booking: NotifiableBooking,
  firstAttemptAt: string,
  nowMs: number,
): boolean {
  switch (type) {
    case 'admin_proof_uploaded':
      return booking.status === 'proof_uploaded';
    case 'customer_confirmed':
      return booking.status === 'confirmed';
    case 'customer_rejected':
      return (
        booking.status === 'awaiting_payment' &&
        booking.expires_at !== null &&
        Date.parse(booking.expires_at) > nowMs &&
        (booking.last_rejection_at === null ||
          Date.parse(booking.last_rejection_at) <= Date.parse(firstAttemptAt))
      );
    case 'customer_cancelled_refundable':
      return booking.status === 'cancelled_refundable';
    case 'customer_cancelled_forfeited':
      return booking.status === 'cancelled_forfeited';
  }
}

export interface RetrySummary {
  attempted: number;
  skipped: number;
}

/**
 * Takes a waiting row so no other run can send it again (006 FR-014). It works
 * inside one Node process only: there is no await between the read and the write.
 */
function claim(id: string): boolean {
  const db = readDb();
  const row = db.notification_logs.find((item) => item.id === id);
  if (!row?.is_retry_eligible) return false;
  row.is_retry_eligible = false;
  row.next_retry_at = null;
  row.updated_at = new Date().toISOString();
  writeDb(db);
  return true;
}

/** The email to resend, or null when it must not be sent any more. */
async function payloadForRetry(row: NotificationLog): Promise<NotificationPayload | null> {
  const firstAttemptAt = row.first_attempt_at ?? row.created_at;
  const now = Date.now();
  if (row.attempts >= MAX_ATTEMPTS || now > Date.parse(firstAttemptAt) + RETRY_WINDOW_MS) {
    return null;
  }
  const type = row.event as NotificationType;
  const booking = await loadNotifiableBooking(row.booking_id);
  if (!booking || !isStillRelevant(type, booking, firstAttemptAt, now)) return null;

  const payload = await buildPayload(booking, type);
  return { ...payload, customerLocale: row.customer_locale ?? payload.customerLocale };
}

export async function retryDueNotifications(): Promise<
  { ok: true; summary: RetrySummary } | { ok: false }
> {
  try {
    const now = Date.now();
    const due = readDb().notification_logs.filter(
      (row) =>
        row.status === 'failed' &&
        row.is_retry_eligible === true &&
        typeof row.next_retry_at === 'string' &&
        Date.parse(row.next_retry_at) <= now,
    );
    const summary: RetrySummary = { attempted: 0, skipped: 0 };

    for (const row of due) {
      // Built before the claim, so a read error leaves the row waiting for the next run.
      const payload = await payloadForRetry(row);
      if (!claim(row.id)) continue;
      if (!payload) {
        summary.skipped++;
        continue;
      }
      summary.attempted++;
      // Saves the new pending row before its first await.
      await sendNotification(payload, {
        attemptNumber: row.attempts + 1,
        parentId: row.parent_id ?? row.id,
        firstAttemptAt: row.first_attempt_at ?? row.created_at,
      });
    }
    return { ok: true, summary };
  } catch (err) {
    console.error('[retryDueNotifications] failed:', err);
    return { ok: false };
  }
}
