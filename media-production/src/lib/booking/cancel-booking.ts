'use server';

import { auth } from '@clerk/nextjs/server';
import { revalidatePath } from 'next/cache';
import { queueBookingNotification } from '@/lib/email/notify-booking';
import { callBookingFunction } from './rpc';
import { isUuid, isValidInstapayDestination, normalizeInstapayDestination } from './validation';

export type CancellationAcceptedOutcome = 'refundable' | 'forfeited';

export interface CancelBookingInput {
  bookingId: string;
  /** What the customer saw. The database recomputes and refuses if it differs. */
  acceptedOutcome: CancellationAcceptedOutcome;
  instapayDestination?: string;
  reason?: string;
}

export type CancelBookingError =
  | 'NOT_AUTHENTICATED'
  | 'NOT_AUTHORIZED'
  | 'BOOKING_NOT_FOUND'
  | 'BOOKING_NOT_CONFIRMED'
  | 'SESSION_STARTED'
  | 'OUTCOME_CHANGED'
  | 'INSTAPAY_DESTINATION_REQUIRED'
  | 'INVALID_INSTAPAY_DESTINATION'
  /** Paid from the balance: this path refunds receipts only. */
  | 'NOT_RECEIPT_BOOKING'
  | 'INTERNAL';

export type CancelBookingResult =
  | { ok: true; outcome: CancellationAcceptedOutcome }
  | { ok: false; error: CancelBookingError; actualOutcome?: CancellationAcceptedOutcome };

export async function cancelBooking(input: CancelBookingInput): Promise<CancelBookingResult> {
  const { userId } = await auth();
  if (!userId) return { ok: false, error: 'NOT_AUTHENTICATED' };
  if (!isUuid(input.bookingId)) return { ok: false, error: 'BOOKING_NOT_FOUND' };

  // A refund destination is only collected on the refundable path. Whether it is
  // required, and its format, are enforced inside the database function after it
  // has decided the outcome.
  let destination: string | null = null;
  if (input.acceptedOutcome === 'refundable' && input.instapayDestination?.trim()) {
    destination = normalizeInstapayDestination(input.instapayDestination);
    if (!isValidInstapayDestination(destination)) {
      return { ok: false, error: 'INVALID_INSTAPAY_DESTINATION' };
    }
  }

  const result = await callBookingFunction<{ outcome: CancellationAcceptedOutcome }>(
    'booking_cancel',
    {
      p_booking_id: input.bookingId,
      p_customer_id: userId,
      p_accepted_outcome: input.acceptedOutcome,
      p_destination: destination,
      p_reason: input.reason ?? null,
    },
  );

  if (!result.ok) {
    return {
      ok: false,
      error: result.error as CancelBookingError,
      actualOutcome: result.actual_outcome as CancellationAcceptedOutcome | undefined,
    };
  }

  try {
    await queueBookingNotification(
      input.bookingId,
      result.outcome === 'refundable'
        ? 'customer_cancelled_refundable'
        : 'customer_cancelled_forfeited',
    );
  } catch (err) {
    // An email problem never undoes or fails the cancellation (006 FR-010).
    console.error('[cancelBooking] notification failed:', err);
  }
  revalidatePath('/[locale]/bookings', 'page');

  return { ok: true, outcome: result.outcome };
}
