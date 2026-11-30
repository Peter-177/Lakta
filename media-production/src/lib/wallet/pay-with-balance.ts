'use server';

// AI-authored (Claude Code) under the Principle I exception for feature 009.
import { currentUser } from '@clerk/nextjs/server';
import { revalidatePath } from 'next/cache';
import { findBookingByRequestId } from '@/lib/db/queries';
import { callBookingFunction } from '@/lib/booking/rpc';
import { isUuid } from '@/lib/booking/validation';
import { contactFor, readHours } from '@/lib/booking/order-input';
import { hoursOf } from '@/lib/booking/sessions';
import { queueBookingNotification } from '@/lib/email/notify-booking';
import { walletEnabled } from './enabled';

export type PayWithBalanceError =
  | 'NOT_AVAILABLE'
  | 'NOT_AUTHENTICATED'
  | 'INVALID_REQUEST'
  | 'STUDIO_NOT_FOUND'
  | 'FRIDAY_CLOSED'
  | 'INVALID_SLOT_TIME'
  | 'SLOT_IN_PAST'
  | 'SESSION_TOO_SHORT'
  | 'TOO_MANY_HOURS'
  | 'MISSING_PHONE'
  | 'SLOT_CONFLICT'
  | 'PRICE_CHANGED'
  | 'INSUFFICIENT_BALANCE'
  /** This request id already paid for something else. */
  | 'REQUEST_ALREADY_USED'
  /** No answer was read: the booking may or may not have been made. */
  | 'INTERNAL';

export type PayWithBalanceResult =
  | { ok: true; bookingId: string }
  | {
      ok: false;
      error: PayWithBalanceError;
      totalEgp?: number;
      balanceEgp?: number;
      bookingId?: string;
    };

/**
 * After a lost answer: the id of the booking, if this request made exactly the one
 * asked for. Null when it did not, or it cannot be read: the outcome stays unknown.
 */
async function savedPayment(
  requestId: string,
  customerId: string,
  hours: string[],
  totalEgp: number,
): Promise<string | null> {
  try {
    const booking = await findBookingByRequestId(requestId);
    const same =
      booking &&
      booking.customer_id === customerId &&
      booking.payment_method === 'balance' &&
      booking.total_paid_egp === totalEgp &&
      booking.sessions.flatMap(hoursOf).join() === [...new Set(hours)].sort().join();
    return same ? booking.id : null;
  } catch (err) {
    console.error('[payWithBalance] could not check the payment:', err);
    return null;
  }
}

/**
 * Books the hours and takes the full price from the signed-in customer's balance.
 * `requestId` is made once for a summary: sending it again never pays twice.
 */
export async function payWithBalance(input: {
  studioId: string;
  hourStartsUtc: string[];
  /** The total the customer saw. It is only compared, never used as the price. */
  expectedTotalEgp: number;
  requestId: string;
  phoneNumber?: string;
  locale?: 'ar' | 'en';
}): Promise<PayWithBalanceResult> {
  if (!walletEnabled()) return { ok: false, error: 'NOT_AVAILABLE' };

  try {
    const user = await currentUser();
    if (!user) return { ok: false, error: 'NOT_AUTHENTICATED' };

    if (!isUuid(input.studioId)) return { ok: false, error: 'STUDIO_NOT_FOUND' };
    if (!isUuid(input.requestId) || !Number.isInteger(input.expectedTotalEgp)) {
      return { ok: false, error: 'INVALID_REQUEST' };
    }
    const chosen = readHours(input.hourStartsUtc);
    if (!chosen.ok) return chosen;
    const { name, email, phone } = contactFor(user, input.phoneNumber);
    if (!phone) return { ok: false, error: 'MISSING_PHONE' };

    const result = await callBookingFunction<{ booking_id: string }>('booking_pay_with_balance', {
      p_studio_id: input.studioId,
      p_customer_id: user.id,
      p_hour_starts: chosen.hours,
      p_customer_name: name,
      p_customer_email: email,
      p_customer_phone: phone,
      p_locale: input.locale === 'en' ? 'en' : 'ar',
      p_expected_total: input.expectedTotalEgp,
      p_request_id: input.requestId,
    });

    let bookingId = result.ok ? result.booking_id : null;
    if (!result.ok) {
      bookingId =
        result.error === 'INTERNAL'
          ? await savedPayment(input.requestId, user.id, chosen.hours, input.expectedTotalEgp)
          : null;
      if (!bookingId) {
        return {
          ok: false,
          error: result.error as PayWithBalanceError,
          totalEgp: result.total_egp,
          balanceEgp: result.balance_egp,
          bookingId: result.booking_id,
        };
      }
    }

    try {
      await queueBookingNotification(bookingId!, 'customer_confirmed');
    } catch (err) {
      // An email problem never undoes or fails the booking (006 FR-010).
      console.error('[payWithBalance] notification failed:', err);
    }
    revalidatePath('/[locale]/studio/[studioId]', 'page');
    revalidatePath('/[locale]/bookings', 'page');
    revalidatePath('/[locale]/wallet', 'page');

    return { ok: true, bookingId: bookingId! };
  } catch (err) {
    console.error('[payWithBalance] failed:', err);
    return { ok: false, error: 'INTERNAL' };
  }
}
