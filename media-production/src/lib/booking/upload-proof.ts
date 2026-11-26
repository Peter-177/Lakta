'use server';

import { auth } from '@clerk/nextjs/server';
import { revalidatePath } from 'next/cache';
import { randomUUID } from 'crypto';
import { findBooking, findProofByStoragePath } from '@/lib/db/queries';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { queueBookingNotification } from '@/lib/email/notify-booking';
import { callBookingFunction } from './rpc';
import { inspectProofFile, MAX_PROOF_BYTES } from './proof-file';
import { PROOF_BUCKET, proofStoragePath } from './proof-id';
import { isUuid } from './validation';
import { HOLD_GRACE_MS } from './hold-expiry';

export type UploadPaymentProofError =
  | 'NOT_AUTHENTICATED'
  | 'NOT_AUTHORIZED'
  | 'BOOKING_NOT_FOUND'
  | 'BOOKING_NOT_AWAITING_PAYMENT'
  | 'HOLD_EXPIRED'
  | 'INVALID_FILE_TYPE'
  | 'FILE_TOO_LARGE'
  | 'FILE_EMPTY'
  | 'STORAGE_ERROR'
  | 'INTERNAL';

export type UploadPaymentProofResult =
  | { ok: true }
  | { ok: false; error: UploadPaymentProofError };

/** The database refusals the customer can be told about. */
const REFUSALS: UploadPaymentProofError[] = [
  'NOT_AUTHORIZED',
  'BOOKING_NOT_FOUND',
  'BOOKING_NOT_AWAITING_PAYMENT',
  'HOLD_EXPIRED',
];

/**
 * Whether the receipt is saved on a booking. Null when that cannot be read, so the
 * file must be kept.
 */
async function isRecorded(storagePath: string): Promise<boolean | null> {
  try {
    return (await findProofByStoragePath(storagePath)) !== null;
  } catch (err) {
    console.error('[uploadPaymentProof] could not check the receipt:', err);
    return null;
  }
}

/**
 * Validates a receipt, stores it in the private bucket and moves the booking to
 * "proof_uploaded". FormData fields: bookingId, file.
 */
export async function uploadPaymentProof(formData: FormData): Promise<UploadPaymentProofResult> {
  const { userId } = await auth();
  if (!userId) return { ok: false, error: 'NOT_AUTHENTICATED' };

  const bookingId = formData.get('bookingId');
  const file = formData.get('file');
  if (!isUuid(bookingId)) return { ok: false, error: 'BOOKING_NOT_FOUND' };
  if (!file || typeof file === 'string') return { ok: false, error: 'FILE_EMPTY' };
  if (file.size > MAX_PROOF_BYTES) return { ok: false, error: 'FILE_TOO_LARGE' };

  try {
    // Checked here to avoid storing a file for nothing; the database checks again.
    const booking = await findBooking(bookingId);

    if (!booking) return { ok: false, error: 'BOOKING_NOT_FOUND' };
    if (booking.customer_id !== userId) return { ok: false, error: 'NOT_AUTHORIZED' };
    if (booking.status === 'expired') return { ok: false, error: 'HOLD_EXPIRED' };
    if (booking.status !== 'awaiting_payment') {
      return { ok: false, error: 'BOOKING_NOT_AWAITING_PAYMENT' };
    }
    if (booking.expires_at && Date.now() > Date.parse(booking.expires_at) + HOLD_GRACE_MS) {
      return { ok: false, error: 'HOLD_EXPIRED' };
    }

    const arrayBuffer = await file.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);
    const inspection = await inspectProofFile(buffer);
    if (!inspection.ok) return { ok: false, error: inspection.error };

    // Receipts are private: only the server reads or writes the bucket.
    const fileName = `${bookingId}-${randomUUID()}.${inspection.extension}`;
    const storagePath = proofStoragePath(fileName);
    const bucket = createSupabaseServerClient().storage.from(PROOF_BUCKET);

    const stored = await bucket.upload(storagePath, buffer, {
      contentType: inspection.mimeType,
      upsert: false,
    });
    if (stored.error) {
      console.error('[uploadPaymentProof] could not store the file:', stored.error.message);
      return { ok: false, error: 'STORAGE_ERROR' };
    }

    const result = await callBookingFunction('booking_submit_proof', {
      p_booking_id: bookingId,
      p_customer_id: userId,
      p_storage_path: storagePath,
      p_file_name: fileName,
      p_mime_type: inspection.mimeType,
      p_file_size: buffer.byteLength,
    });

    if (!result.ok) {
      // INTERNAL means the answer was lost: the receipt may have been saved.
      const recorded = result.error === 'INTERNAL' ? await isRecorded(storagePath) : false;
      if (recorded !== true) {
        // Remove it only when it is certain that no booking points to it.
        if (recorded === false) {
          const removed = await bucket.remove([storagePath]);
          if (removed.error) {
            console.error('[uploadPaymentProof] could not remove an unused file:', removed.error.message);
          }
        }
        return { ok: false, error: REFUSALS.find((error) => error === result.error) ?? 'INTERNAL' };
      }
    }

    try {
      await queueBookingNotification(bookingId, 'admin_proof_uploaded');
    } catch (err) {
      // An email problem never undoes or fails the upload (006 FR-010).
      console.error('[uploadPaymentProof] notification failed:', err);
    }

    revalidatePath('/ar/booking/[bookingId]', 'layout');
    revalidatePath('/en/booking/[bookingId]', 'layout');
    return { ok: true };
  } catch (err) {
    console.error('[uploadPaymentProof] failed:', err);
    return { ok: false, error: 'INTERNAL' };
  }
}
