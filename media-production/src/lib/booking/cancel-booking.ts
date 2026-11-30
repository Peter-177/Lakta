'use server';

import { auth } from '@clerk/nextjs/server';
import { revalidatePath } from 'next/cache';
import { findBooking, hasBookingEmailRecord } from '@/lib/db/queries';
import { cancellationAmountsOf, type CancellationAmounts } from '@/lib/db/types';
import { queueBookingNotification } from '@/lib/email/notify-booking';
import { callBookingFunction } from './rpc';
import { isUuid, isValidInstapayDestination, normalizeInstapayDestination } from './validation';

export type CancellationAcceptedOutcome = 'refundable' | 'forfeited';

/**
 * What the customer saw and accepted. The database recomputes and refuses if it differs.
 * It also refuses the wrong kind of input for the way the booking was paid.
 */
export type CancelBookingInput = { bookingId: string; reason?: string } & (
  | {
      /** A receipt booking. */
      acceptedOutcome: CancellationAcceptedOutcome;
      instapayDestination?: string;
      acceptedReturnEgp?: undefined;
    }
  | {
      /** A balance booking: the amount going back to the balance. Nothing goes to InstaPay. */
      acceptedReturnEgp: number;
      acceptedOutcome?: undefined;
      instapayDestination?: string;
    }
);

export type CancelBookingError =
  | 'NOT_AUTHENTICATED'
  | 'NOT_AUTHORIZED'
  | 'BOOKING_NOT_FOUND'
  | 'BOOKING_NOT_CONFIRMED'
  | 'SESSION_STARTED'
  | 'OUTCOME_CHANGED'
  | 'INSTAPAY_DESTINATION_REQUIRED'
  | 'INVALID_INSTAPAY_DESTINATION'
  /** Paid from the balance: the receipt path must not refund it. */
  | 'NOT_RECEIPT_BOOKING'
  | 'NOT_BALANCE_BOOKING'
  | 'AMOUNTS_CHANGED'
  | 'INVALID_REQUEST'
  /** No answer was read: the booking may or may not have been cancelled. */
  | 'INTERNAL';

export type CancelBookingResult =
  | {
      ok: true;
      outcome: CancellationAcceptedOutcome;
      /** Set for a balance booking. */
      amounts?: CancellationAmounts;
    }
  | {
      ok: false;
      error: CancelBookingError;
      actualOutcome?: CancellationAcceptedOutcome;
      /** With AMOUNTS_CHANGED: what cancelling would return and keep now. */
      actualAmounts?: CancellationAmounts;
    };

const cancellationEmail = (outcome: CancellationAcceptedOutcome) =>
  outcome === 'refundable' ? 'customer_cancelled_refundable' : 'customer_cancelled_forfeited';

/** An email problem never undoes or fails the cancellation (006 FR-010). */
async function queueCancellationEmail(bookingId: string, outcome: CancellationAcceptedOutcome) {
  try {
    await queueBookingNotification(bookingId, cancellationEmail(outcome));
  } catch (err) {
    console.error('[cancelBooking] notification failed:', err);
  }
}

/**
 * After a lost answer: the amounts, if this customer's booking is saved as cancelled with
 * the accepted return. Null when it is not, or it cannot be read: the outcome stays unknown.
 */
async function savedCancellation(
  bookingId: string,
  customerId: string,
  acceptedReturnEgp: number,
): Promise<CancellationAmounts | null> {
  try {
    const booking = await findBooking(bookingId);
    if (!booking || booking.customer_id !== customerId) return null;
    const amounts = cancellationAmountsOf(booking);
    return amounts?.returnedEgp === acceptedReturnEgp ? amounts : null;
  } catch (err) {
    console.error('[cancelBooking] could not check the cancellation:', err);
    return null;
  }
}

/**
 * After a lost answer, an earlier request may be the one that cancelled and already wrote
 * the email: a second copy could read as a second return. When the records cannot be
 * read, a second copy is still better than none.
 */
async function emailAlreadyWritten(bookingId: string, outcome: CancellationAcceptedOutcome) {
  try {
    return await hasBookingEmailRecord(bookingId, cancellationEmail(outcome));
  } catch (err) {
    console.error('[cancelBooking] could not check the email records:', err);
    return false;
  }
}

/** Cancels a booking paid from the balance. The money returns inside the same change. */
async function cancelBalanceBooking(
  customerId: string,
  bookingId: string,
  acceptedReturnEgp: number,
  reason: string | undefined,
): Promise<CancelBookingResult> {
  if (!Number.isInteger(acceptedReturnEgp) || acceptedReturnEgp < 0) {
    return { ok: false, error: 'INVALID_REQUEST' };
  }

  const result = await callBookingFunction<{ returned_egp: number; kept_egp: number }>(
    'booking_cancel_balance',
    {
      p_booking_id: bookingId,
      p_customer_id: customerId,
      p_accepted_return: acceptedReturnEgp,
      p_reason: reason ?? null,
    },
  );

  let amounts: CancellationAmounts;
  const answerLost = !result.ok;
  if (result.ok) {
    amounts = { returnedEgp: result.returned_egp, keptEgp: result.kept_egp };
  } else {
    const saved =
      result.error === 'INTERNAL'
        ? await savedCancellation(bookingId, customerId, acceptedReturnEgp)
        : null;
    if (!saved) {
      return {
        ok: false,
        error: result.error as CancelBookingError,
        actualAmounts:
          result.error === 'AMOUNTS_CHANGED'
            ? { returnedEgp: result.returned_egp!, keptEgp: result.kept_egp! }
            : undefined,
      };
    }
    amounts = saved;
  }

  // Nothing is kept only inside the free window: outside it the deposit part stays (FR-020).
  const outcome = amounts.keptEgp === 0 ? 'refundable' : 'forfeited';
  if (!answerLost || !(await emailAlreadyWritten(bookingId, outcome))) {
    await queueCancellationEmail(bookingId, outcome);
  }
  revalidatePath('/[locale]/bookings', 'page');
  revalidatePath('/[locale]/wallet', 'page');
  // The hours are free again.
  revalidatePath('/[locale]/studio/[studioId]', 'page');

  return { ok: true, outcome, amounts };
}

export async function cancelBooking(input: CancelBookingInput): Promise<CancelBookingResult> {
  const { userId } = await auth();
  if (!userId) return { ok: false, error: 'NOT_AUTHENTICATED' };
  if (!isUuid(input.bookingId)) return { ok: false, error: 'BOOKING_NOT_FOUND' };

  // Not behind WALLET_ENABLED: this only gives back what the customer already paid.
  if (input.acceptedReturnEgp !== undefined) {
    return cancelBalanceBooking(userId, input.bookingId, input.acceptedReturnEgp, input.reason);
  }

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

  await queueCancellationEmail(input.bookingId, result.outcome);
  revalidatePath('/[locale]/bookings', 'page');

  return { ok: true, outcome: result.outcome };
}
