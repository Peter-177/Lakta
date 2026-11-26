import { readDb } from '@/lib/db/json-store';
import { isUuid } from './validation';
import { releaseExpiredHolds } from '@/lib/booking/hold-expiry';
import { bookingSessions, type TimeRange } from './sessions';
import type { BookingStatus } from '@/lib/db/json-store';

export type { BookingStatus };

export interface BookingForCheckout {
  id: string;
  studioId: string;
  customerId: string;
  status: BookingStatus;
  slotStartUtc: string;
  slotEndUtc: string;
  sessions: TimeRange[];
  depositAmountEgp: number;
  expiresAtUtc: string | null;
  referenceCode: string | null;
  rejectionCount: number;
  lastRejectionReason: string | null;
  freeCancellationDeadlineUtc: string | null;
  studioInstapayDestination: string | null;
  studioInstapayAccountHolder: string | null;
  studioInstapayMobile: string | null;
}

export type GetBookingResult =
  | { ok: true; booking: BookingForCheckout }
  | { ok: false; error: 'NOT_FOUND' | 'INTERNAL' };

/** Server only. Callers MUST check that the signed-in user owns the booking. */
export async function getBooking(bookingId: string): Promise<GetBookingResult> {
  if (!isUuid(bookingId)) return { ok: false, error: 'NOT_FOUND' };

  releaseExpiredHolds();
  const db = readDb();
  const booking = db.bookings.find((b) => b.id === bookingId);
  if (!booking) return { ok: false, error: 'NOT_FOUND' };

  const studio = db.studios.find((s) => s.id === booking.studio_id);

  return {
    ok: true,
    booking: {
      id: booking.id,
      studioId: booking.studio_id,
      customerId: booking.customer_id,
      status: booking.status,
      slotStartUtc: booking.slot_start_utc,
      slotEndUtc: booking.slot_end_utc,
      sessions: bookingSessions(booking),
      depositAmountEgp: booking.deposit_amount_egp,
      expiresAtUtc: booking.expires_at,
      referenceCode: booking.reference_code,
      rejectionCount: booking.rejection_count,
      lastRejectionReason: booking.last_rejection_reason,
      freeCancellationDeadlineUtc: booking.free_cancellation_deadline_utc,
      studioInstapayDestination: studio?.instapay_destination ?? null,
      studioInstapayAccountHolder: studio?.instapay_account_holder ?? null,
      studioInstapayMobile: studio?.instapay_mobile ?? null,
    },
  };
}
