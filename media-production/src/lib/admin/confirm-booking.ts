'use server';

import { revalidatePath } from 'next/cache';
import { requireAdmin } from '@/lib/auth/require-admin';
import { callBookingFunction } from '@/lib/booking/rpc';
import { isUuid } from '@/lib/booking/validation';
import { findBooking } from '@/lib/db/queries';
import { emailAlreadyWritten } from '@/lib/email/already-written';
import { queueBookingNotification } from '@/lib/email/notify-booking';

export type ConfirmBookingError =
  | 'NOT_AUTHENTICATED'
  | 'NOT_AUTHORIZED'
  | 'BOOKING_NOT_FOUND'
  | 'ALREADY_DECIDED'
  | 'STALE_STATE'
  | 'INTERNAL';

export type ConfirmBookingResult = { ok: true } | { ok: false; error: ConfirmBookingError };

/**
 * After a lost answer: whether this admin's confirmation of this receipt is saved.
 * False when it is not, or it cannot be read: the outcome stays unknown.
 * AI-authored (Claude Code) under the Principle I exception of 2026-11-30.
 */
async function savedConfirmation(bookingId: string, proofId: string, adminId: string) {
  try {
    const booking = await findBooking(bookingId);
    return (
      booking?.status === 'confirmed' &&
      booking.current_proof_id === proofId &&
      booking.confirmed_by === adminId
    );
  } catch (err) {
    console.error('[confirmBooking] could not check the confirmation:', err);
    return false;
  }
}

/**
 * Confirms a booking whose receipt the admin has reviewed. The database also sets the
 * free-cancellation deadline in the same transaction (T504).
 */
export async function confirmBooking(input: {
  bookingId: string;
  /** The receipt the admin actually looked at. */
  expectedProofId: string;
}): Promise<ConfirmBookingResult> {
  const admin = await requireAdmin();
  if (!admin.ok) return admin;
  if (!isUuid(input.bookingId)) return { ok: false, error: 'BOOKING_NOT_FOUND' };
  if (!isUuid(input.expectedProofId)) return { ok: false, error: 'STALE_STATE' };

  const result = await callBookingFunction('booking_confirm', {
    p_booking_id: input.bookingId,
    p_admin_id: admin.userId,
    p_proof_id: input.expectedProofId,
  });
  if (!result.ok) {
    // Without this check a saved confirmation would never be emailed to the customer.
    const saved =
      result.error === 'INTERNAL' &&
      (await savedConfirmation(input.bookingId, input.expectedProofId, admin.userId));
    if (!saved) return { ok: false, error: result.error as ConfirmBookingError };
  }

  if (result.ok || !(await emailAlreadyWritten(input.bookingId, 'customer_confirmed'))) {
    try {
      await queueBookingNotification(input.bookingId, 'customer_confirmed');
    } catch (err) {
      // An email problem never undoes or fails the decision (004 SC-007).
      console.error('[confirmBooking] notification failed:', err);
    }
  }
  revalidatePath('/[locale]/admin', 'layout');
  return { ok: true };
}
