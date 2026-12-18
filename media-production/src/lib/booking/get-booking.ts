import { findBooking, findStudio } from '@/lib/db/queries';
import { isUuid } from './validation';
import { releaseExpiredHolds } from '@/lib/booking/hold-expiry';
import type { TimeRange } from './sessions';
import {
  cancellationAmountsOf,
  paidFromBalanceOf,
  type BookingStatus,
  type CancellationAmounts,
} from '@/lib/db/types';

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
  /** Set when the booking is an hours package: then the amount is its whole price. */
  packageCode?: string | null;
  /** Null for a booking paid by receipt. */
  paidFromBalanceEgp: number | null;
  /** Set once a balance booking is cancelled. */
  balanceCancellation: CancellationAmounts | null;
  expiresAtUtc: string | null;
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

  try {
    await releaseExpiredHolds();
    const booking = await findBooking(bookingId);
    if (!booking) return { ok: false, error: 'NOT_FOUND' };

    const studio = await findStudio(booking.studio_id);

    return {
      ok: true,
      booking: {
        id: booking.id,
        studioId: booking.studio_id,
        customerId: booking.customer_id,
        status: booking.status,
        slotStartUtc: booking.slot_start_utc,
        slotEndUtc: booking.slot_end_utc,
        sessions: booking.sessions,
        depositAmountEgp: booking.deposit_amount_egp,
        packageCode: booking.package_code ?? null,
        paidFromBalanceEgp: paidFromBalanceOf(booking),
        balanceCancellation: cancellationAmountsOf(booking),
        expiresAtUtc: booking.expires_at,
        rejectionCount: booking.rejection_count,
        lastRejectionReason: booking.last_rejection_reason,
        freeCancellationDeadlineUtc: booking.free_cancellation_deadline_utc,
        studioInstapayDestination: studio?.instapay_destination ?? null,
        studioInstapayAccountHolder: studio?.instapay_account_holder ?? null,
        studioInstapayMobile: studio?.instapay_mobile ?? null,
      },
    };
  } catch (err) {
    console.error('[getBooking] failed:', err);
    return { ok: false, error: 'INTERNAL' };
  }
}
