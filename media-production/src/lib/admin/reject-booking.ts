'use server';

import { revalidatePath } from 'next/cache';
import { requireAdmin } from '@/lib/auth/require-admin';
import { callBookingFunction } from '@/lib/booking/rpc';
import { isUuid } from '@/lib/booking/validation';
import { findBooking, listProofs } from '@/lib/db/queries';
import { emailAlreadyWritten } from '@/lib/email/already-written';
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

/**
 * After a lost answer: when the rejected receipt was uploaded, if this rejection is
 * saved. Null when it is not, or it cannot be read: the outcome stays unknown. A
 * booking does not keep who rejected; the same receipt rejected with the same words is
 * the same decision.
 * AI-authored (Claude Code) under the Principle I exception of 2026-11-30.
 */
async function savedRejection(bookingId: string, proofId: string, reason: string) {
  try {
    const booking = await findBooking(bookingId);
    if (booking?.status !== 'awaiting_payment' || booking.last_rejection_reason !== reason) {
      return null;
    }
    // Newest first. A newer receipt would mean the saved rejection is of that one.
    const [latest] = await listProofs(bookingId);
    return latest?.id === proofId ? latest.uploaded_at : null;
  } catch (err) {
    console.error('[rejectBooking] could not check the rejection:', err);
    return null;
  }
}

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

  // Trimmed again after the cut, as the database does, so the saved reason is this one.
  const reason = (input.reason ?? '').trim().slice(0, MAX_REASON_LENGTH).trim();
  if (!reason) return { ok: false, error: 'REASON_REQUIRED' };

  const result = await callBookingFunction('booking_reject', {
    p_booking_id: input.bookingId,
    p_admin_id: admin.userId,
    p_proof_id: input.expectedProofId,
    p_reason: reason,
  });
  let alreadyWritten = false;
  if (!result.ok) {
    // Without this check the customer would not be told to upload again.
    const uploadedAt =
      result.error === 'INTERNAL'
        ? await savedRejection(input.bookingId, input.expectedProofId, reason)
        : null;
    if (!uploadedAt) return { ok: false, error: result.error as RejectBookingError };
    // An order can be rejected again and again: only an email of this round counts.
    alreadyWritten = await emailAlreadyWritten(input.bookingId, 'customer_rejected', uploadedAt);
  }

  if (!alreadyWritten) {
    try {
      await queueBookingNotification(input.bookingId, 'customer_rejected');
    } catch (err) {
      // An email problem never undoes or fails the decision (004 SC-007).
      console.error('[rejectBooking] notification failed:', err);
    }
  }
  revalidatePath('/[locale]/admin', 'layout');
  return { ok: true };
}
