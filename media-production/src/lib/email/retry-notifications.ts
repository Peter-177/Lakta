import type { BookingNotificationType, NotificationPayload } from '@/types/notifications';
import { listDueNotifications } from '@/lib/db/queries';
import type { NotificationLog } from '@/lib/db/types';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { buildPayload, loadNotifiableBooking, type NotifiableBooking } from './notify-booking';
import { MAX_ATTEMPTS, RETRY_WINDOW_MS, sendNotification } from './send-notification';

export function isStillRelevant(
  type: BookingNotificationType,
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
 * Takes a waiting row so no other run can send it again (006 FR-014). One update
 * with the condition in it: of any number of runs, the database lets one succeed.
 */
async function claim(id: string): Promise<boolean> {
  const { data, error } = await createSupabaseServerClient()
    .from('notification_logs')
    .update({ is_retry_eligible: false, next_retry_at: null, updated_at: new Date().toISOString() })
    .eq('id', id)
    .eq('is_retry_eligible', true)
    .select('id');
  if (error) throw new Error(`[db] claiming a retry failed: ${error.message}`);
  return (data ?? []).length === 1;
}

/** A record about a booking. Its type is then one of the booking emails (012). */
type BookingEmailLog = NotificationLog & {
  booking_id: string;
  notification_type: BookingNotificationType;
};

const isBookingEmail = (row: NotificationLog): row is BookingEmailLog => row.booking_id !== null;

/** The email to resend, or null when it must not be sent any more. */
async function payloadForRetry(row: BookingEmailLog): Promise<NotificationPayload | null> {
  const now = Date.now();
  if (
    row.attempt_number >= MAX_ATTEMPTS ||
    now > Date.parse(row.first_attempt_at) + RETRY_WINDOW_MS
  ) {
    return null;
  }
  const type = row.notification_type;
  const booking = await loadNotifiableBooking(row.booking_id);
  if (!booking || !isStillRelevant(type, booking, row.first_attempt_at, now)) return null;

  const payload = await buildPayload(booking, type);
  return { ...payload, customerLocale: row.customer_locale };
}

export async function retryDueNotifications(): Promise<
  { ok: true; summary: RetrySummary } | { ok: false }
> {
  try {
    const due = await listDueNotifications(new Date().toISOString());
    const summary: RetrySummary = { attempted: 0, skipped: 0 };

    for (const row of due) {
      // Top-up emails stay waiting until the code that rebuilds them exists (US1, US2).
      if (!isBookingEmail(row)) continue;
      // Built before the claim, so a read error leaves the row waiting for the next run.
      const payload = await payloadForRetry(row);
      if (!(await claim(row.id))) continue;
      if (!payload) {
        summary.skipped++;
        continue;
      }
      summary.attempted++;
      await sendNotification(payload, {
        attemptNumber: row.attempt_number + 1,
        parentId: row.parent_id ?? row.id,
        firstAttemptAt: row.first_attempt_at,
      });
    }
    return { ok: true, summary };
  } catch (err) {
    console.error('[retryDueNotifications] failed:', err);
    return { ok: false };
  }
}
