'use server';

import { revalidatePath } from 'next/cache';
import { requireAdmin } from '@/lib/auth/require-admin';
import { callBookingFunction } from '@/lib/booking/rpc';
import { isUuid } from '@/lib/booking/validation';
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
  if (!result.ok) return { ok: false, error: result.error as ConfirmBookingError };

  try {
    await queueBookingNotification(input.bookingId, 'customer_confirmed');
  } catch (err) {
    // An email problem never undoes or fails the decision (004 SC-007).
    console.error('[confirmBooking] notification failed:', err);
  }
  revalidatePath('/[locale]/admin', 'layout');
  return { ok: true };
}
