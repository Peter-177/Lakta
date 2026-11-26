import { readDb } from '@/lib/db/json-store';
import { readStudioContent } from '@/lib/content/studio-content';
import { bookingSessions, type TimeRange } from '@/lib/booking/sessions';
import type { NotificationPayload, NotificationType } from '@/types/notifications';
import { sendNotification, type SendAttempt } from './send-notification';

export interface NotifiableBooking {
  id: string;
  status: string;
  customer_name: string | null;
  customer_email: string | null;
  customer_phone: string | null;
  customer_locale: string | null;
  slot_start_utc: string;
  sessions: TimeRange[];
  reference_code: string | null;
  deposit_amount_egp: number;
  free_cancellation_deadline_utc: string | null;
  last_rejection_reason: string | null;
  last_rejection_at: string | null;
  expires_at: string | null;
}

export async function loadNotifiableBooking(bookingId: string): Promise<NotifiableBooking | null> {
  const db = readDb();
  const b = db.bookings.find((item) => item.id === bookingId);
  if (!b) return null;
  return {
    id: b.id,
    status: b.status,
    customer_name: b.customer_name,
    customer_email: b.customer_email ?? null,
    customer_phone: b.customer_phone,
    customer_locale: b.customer_locale ?? 'ar',
    slot_start_utc: b.slot_start_utc,
    sessions: bookingSessions(b),
    reference_code: b.reference_code,
    deposit_amount_egp: b.deposit_amount_egp,
    free_cancellation_deadline_utc: b.free_cancellation_deadline_utc,
    last_rejection_reason: b.last_rejection_reason,
    // ISO strings sort by time. Tells a retry whether a newer rejection replaced it.
    last_rejection_at:
      [
        ...(b.audit_log ?? []).filter((e) => e.action === 'rejected').map((e) => e.created_at),
        ...(b.proof_history ?? []).map((p) => p.rejected_at),
      ]
        .sort()
        .at(-1) ?? null,
    expires_at: b.expires_at,
  };
}

export async function buildPayload(
  booking: NotifiableBooking,
  type: NotificationType,
): Promise<NotificationPayload> {
  const locale = booking.customer_locale === 'en' ? 'en' : 'ar';
  const isConfirmation = type === 'customer_confirmed';
  return {
    type,
    bookingId: booking.id,
    customerEmail: booking.customer_email ?? '',
    customerName: booking.customer_name ?? '',
    customerPhone: booking.customer_phone ?? undefined,
    customerLocale: locale,
    slotStartUtc: booking.slot_start_utc,
    sessions: booking.sessions,
    referenceCode: booking.reference_code ?? undefined,
    depositAmountEgp: Number(booking.deposit_amount_egp),
    freeCancellationDeadlineUtc: booking.free_cancellation_deadline_utc,
    rejectionReason: booking.last_rejection_reason ?? undefined,
    reuploadDeadlineUtc:
      type === 'customer_rejected' ? (booking.expires_at ?? undefined) : undefined,
    studioDirections: isConfirmation
      ? await readStudioContent('studio-directions', locale)
      : undefined,
    preparationGuidelines: isConfirmation
      ? await readStudioContent('preparation-guidelines', locale)
      : undefined,
  };
}

export async function queueBookingNotification(
  bookingId: string,
  type: NotificationType,
  attempt?: SendAttempt,
): Promise<void> {
  const booking = await loadNotifiableBooking(bookingId);
  if (!booking) return;
  const payload = await buildPayload(booking, type);
  // Send asynchronously without blocking
  void sendNotification(payload, attempt);
}
