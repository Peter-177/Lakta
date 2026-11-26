'use server';

import { revalidatePath } from 'next/cache';
import { requireAdmin } from '@/lib/auth/require-admin';
import { callBookingFunction } from '@/lib/booking/rpc';
import { isUuid } from '@/lib/booking/validation';
import { queueBookingNotification } from '@/lib/email/notify-booking';

const MAX_REASON_LENGTH = 500;

export type RejectBookingError =
  | 'NOT_AUTHENTICATED'
  | 'NOT_AUTHORIZED'
  | 'BOOKING_NOT_FOUND'
  | 'ALREADY_DECIDED'
  | 'STALE_STATE'
  | 'REASON_REQUIRED'
  | 'SESSION_ALREADY_STARTED'
  | 'INTERNAL';

export type RejectBookingResult = { ok: true } | { ok: false; error: RejectBookingError };

/** Returns the booking to "awaiting_payment" with a fresh hold for a new upload. */
export async function rejectBooking(input: {
  bookingId: string;
  expectedProofId: string;
  reason: string;
}): Promise<RejectBookingResult> {
  const admin = await requireAdmin();
  if (!admin.ok) return admin;
  if (!isUuid(input.bookingId)) return { ok: false, error: 'BOOKING_NOT_FOUND' };
  if (!isUuid(input.expectedProofId)) return { ok: false, error: 'STALE_STATE' };

  const reason = (input.reason ?? '').trim().slice(0, MAX_REASON_LENGTH);
  if (!reason) return { ok: false, error: 'REASON_REQUIRED' };

  const result = await callBookingFunction('booking_reject', {
    p_booking_id: input.bookingId,
    p_admin_id: admin.userId,
    p_proof_id: input.expectedProofId,
    p_reason: reason,
  });
  if (!result.ok) return { ok: false, error: result.error as RejectBookingError };

  try {
    await queueBookingNotification(input.bookingId, 'customer_rejected');
  } catch (err) {
    // An email problem never undoes or fails the decision (004 SC-007).
    console.error('[rejectBooking] notification failed:', err);
  }
  revalidatePath('/[locale]/admin', 'layout');
  return { ok: true };
}
