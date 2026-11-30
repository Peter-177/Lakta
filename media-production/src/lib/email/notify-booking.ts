import { findBooking, findBookingPaymentEntry } from '@/lib/db/queries';
import { readStudioContent } from '@/lib/content/studio-content';
import type { TimeRange } from '@/lib/booking/sessions';
import type { BookingNotificationType, NotificationPayload } from '@/types/notifications';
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
  payment_method: 'receipt' | 'balance';
  total_paid_egp: number | null;
  returned_egp: number | null;
  kept_egp: number | null;
}

export async function loadNotifiableBooking(bookingId: string): Promise<NotifiableBooking | null> {
  const b = await findBooking(bookingId);
  if (!b) return null;
  return {
    id: b.id,
    status: b.status,
    customer_name: b.customer_name,
    customer_email: b.customer_email,
    customer_phone: b.customer_phone,
    customer_locale: b.customer_locale,
    slot_start_utc: b.slot_start_utc,
    sessions: b.sessions,
    reference_code: b.reference_code,
    deposit_amount_egp: b.deposit_amount_egp,
    free_cancellation_deadline_utc: b.free_cancellation_deadline_utc,
    last_rejection_reason: b.last_rejection_reason,
    // Tells a retry whether a newer rejection replaced the one it reports.
    last_rejection_at: b.last_rejection_at,
    expires_at: b.expires_at,
    payment_method: b.payment_method,
    total_paid_egp: b.total_paid_egp,
    returned_egp: b.returned_egp,
    kept_egp: b.kept_egp,
  };
}

/**
 * The balance right after this payment, read from its history entry, so an email sent
 * later still states it. Throws rather than send a confirmation without it.
 */
async function balancePaymentOf(booking: NotifiableBooking) {
  const entry = await findBookingPaymentEntry(booking.id);
  if (!entry || booking.total_paid_egp === null) {
    throw new Error(`[email] balance booking ${booking.id} has no payment record`);
  }
  return { totalPaidEgp: booking.total_paid_egp, balanceAfterEgp: entry.balance_after_egp };
}

/**
 * What this cancellation returned and kept, as the database saved it, so a retry states
 * the same amounts. Throws rather than send a cancellation email without them.
 */
function balanceCancellationOf(booking: NotifiableBooking) {
  if (booking.returned_egp === null || booking.kept_egp === null) {
    throw new Error(`[email] balance booking ${booking.id} has no cancellation record`);
  }
  return { returnedEgp: booking.returned_egp, keptEgp: booking.kept_egp };
}

export async function buildPayload(
  booking: NotifiableBooking,
  type: BookingNotificationType,
): Promise<NotificationPayload> {
  const locale = booking.customer_locale === 'en' ? 'en' : 'ar';
  const isConfirmation = type === 'customer_confirmed';
  const isCancellation =
    type === 'customer_cancelled_refundable' || type === 'customer_cancelled_forfeited';
  return {
    balanceCancellation:
      isCancellation && booking.payment_method === 'balance'
        ? balanceCancellationOf(booking)
        : undefined,
    balancePayment:
      isConfirmation && booking.payment_method === 'balance'
        ? await balancePaymentOf(booking)
        : undefined,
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
  type: BookingNotificationType,
  attempt?: SendAttempt,
): Promise<void> {
  const booking = await loadNotifiableBooking(bookingId);
  if (!booking) return;
  const payload = await buildPayload(booking, type);
  // Send asynchronously without blocking
  void sendNotification(payload, attempt);
}
