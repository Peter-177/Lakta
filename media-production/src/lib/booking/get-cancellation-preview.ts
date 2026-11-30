'use server';

import { auth } from '@clerk/nextjs/server';
import { findBooking } from '@/lib/db/queries';
import type { TimeRange } from '@/lib/booking/sessions';

export type CancellationOutcome = 'refundable' | 'forfeited';

export interface CancellationPreview {
  outcome: CancellationOutcome;
  freeCancellationDeadlineUtc: string | null;
  depositEgp: number;
  slotStartUtc: string;
  sessions: TimeRange[];
}

export type GetCancellationPreviewResult =
  | { ok: true; preview: CancellationPreview }
  | {
      ok: false;
      error:
        | 'NOT_AUTHORIZED'
        | 'NOT_FOUND'
        | 'NOT_CONFIRMED'
        | 'SESSION_STARTED'
        /** Paid from the balance: the site cannot cancel it before Phase 7 (009). */
        | 'BALANCE_CANCEL_UNAVAILABLE'
        | 'INTERNAL';
    };

export async function getCancellationPreview(input: {
  bookingId: string;
}): Promise<GetCancellationPreviewResult> {
  const { userId } = await auth();
  if (!userId) {
    return { ok: false, error: 'NOT_AUTHORIZED' };
  }

  let booking;
  try {
    booking = await findBooking(input.bookingId);
  } catch (err) {
    console.error('[getCancellationPreview] failed:', err);
    return { ok: false, error: 'INTERNAL' };
  }

  if (!booking) {
    return { ok: false, error: 'NOT_FOUND' };
  }

  if (booking.customer_id !== userId) {
    return { ok: false, error: 'NOT_AUTHORIZED' };
  }

  if (booking.status !== 'confirmed') {
    return { ok: false, error: 'NOT_CONFIRMED' };
  }

  const now = new Date();
  if (new Date(booking.slot_start_utc) <= now) {
    return { ok: false, error: 'SESSION_STARTED' };
  }

  // The preview below promises an InstaPay refund, which a balance booking never gets.
  if (booking.payment_method === 'balance') {
    return { ok: false, error: 'BALANCE_CANCEL_UNAVAILABLE' };
  }

  const isRefundable =
    booking.free_cancellation_deadline_utc !== null &&
    now <= new Date(booking.free_cancellation_deadline_utc);

  return {
    ok: true,
    preview: {
      outcome: isRefundable ? 'refundable' : 'forfeited',
      freeCancellationDeadlineUtc: booking.free_cancellation_deadline_utc,
      depositEgp: booking.deposit_amount_egp,
      slotStartUtc: booking.slot_start_utc,
      sessions: booking.sessions,
    },
  };
}
