'use server';

import { auth } from '@clerk/nextjs/server';
import { findBalanceCancellationAmounts, findBooking } from '@/lib/db/queries';
import type { CancellationAmounts } from '@/lib/db/types';
import type { TimeRange } from '@/lib/booking/sessions';

export type CancellationOutcome = 'refundable' | 'forfeited';

export interface CancellationPreview {
  outcome: CancellationOutcome;
  freeCancellationDeadlineUtc: string | null;
  depositEgp: number;
  slotStartUtc: string;
  sessions: TimeRange[];
  /**
   * For a booking paid from the balance: what was taken, and what cancelling now returns
   * and keeps (009). Null for a receipt booking, whose refund goes to InstaPay.
   */
  balance: (CancellationAmounts & { totalPaidEgp: number }) | null;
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

  const shared = {
    freeCancellationDeadlineUtc: booking.free_cancellation_deadline_utc,
    depositEgp: booking.deposit_amount_egp,
    slotStartUtc: booking.slot_start_utc,
    sessions: booking.sessions,
  };

  if (booking.payment_method === 'balance') {
    try {
      const { outcome, returnedEgp, keptEgp } = await findBalanceCancellationAmounts(
        booking,
        now.toISOString(),
      );
      return {
        ok: true,
        preview: {
          ...shared,
          outcome,
          balance: { totalPaidEgp: booking.total_paid_egp!, returnedEgp, keptEgp },
        },
      };
    } catch (err) {
      console.error('[getCancellationPreview] failed:', err);
      return { ok: false, error: 'INTERNAL' };
    }
  }

  const isRefundable =
    booking.free_cancellation_deadline_utc !== null &&
    now <= new Date(booking.free_cancellation_deadline_utc);

  return {
    ok: true,
    preview: { ...shared, outcome: isRefundable ? 'refundable' : 'forfeited', balance: null },
  };
}
