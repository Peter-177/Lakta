'use server';

import { auth } from '@clerk/nextjs/server';
import { revalidatePath } from 'next/cache';
import fs from 'fs';
import path from 'path';
import { randomUUID } from 'crypto';
import { readDb, UPLOADS_DIR } from '@/lib/db/json-store';
import { queueBookingNotification } from '@/lib/email/notify-booking';
import { callBookingFunction } from './rpc';
import { inspectProofFile, MAX_PROOF_BYTES } from './proof-file';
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

/**
 * Validates a receipt, stores it in the local filesystem and moves the booking to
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
    const db = readDb();
    const booking = db.bookings.find((b) => b.id === bookingId);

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

    // Receipts are private: they are stored outside public/ and never served by URL.
    const filename = `${bookingId}-${randomUUID()}.${inspection.extension}`;
    const destinationPath = path.join(UPLOADS_DIR, filename);
    try {
      fs.writeFileSync(destinationPath, buffer, { flag: 'wx' });
    } catch (err) {
      console.error('[uploadPaymentProof] could not store the file:', err);
      return { ok: false, error: 'STORAGE_ERROR' };
    }

    const proofUrl = `/uploads/${filename}`;

    let submitted = false;
    try {
      const rpcResult = await callBookingFunction('booking_submit_proof', {
        p_booking_id: bookingId,
        p_customer_id: userId,
        p_payment_proof_url: proofUrl,
      });

      if (!rpcResult.ok) {
        if (rpcResult.error === 'NOT_AUTHORIZED') return { ok: false, error: 'NOT_AUTHORIZED' };
        if (rpcResult.error === 'HOLD_EXPIRED') return { ok: false, error: 'HOLD_EXPIRED' };
        if (rpcResult.error === 'BOOKING_NOT_FOUND') return { ok: false, error: 'BOOKING_NOT_FOUND' };
        // Another upload for this booking got there first.
        if (rpcResult.error === 'INVALID_STATUS') {
          return { ok: false, error: 'BOOKING_NOT_AWAITING_PAYMENT' };
        }
        return { ok: false, error: 'INTERNAL' };
      }
      submitted = true;
    } finally {
      // Do not keep a receipt that no booking points to.
      if (!submitted) fs.rmSync(destinationPath, { force: true });
    }

    try {
      await queueBookingNotification(bookingId, 'admin_proof_uploaded');
    } catch {
      // Best-effort
    }

    revalidatePath('/ar/booking/[bookingId]', 'layout');
    revalidatePath('/en/booking/[bookingId]', 'layout');
    return { ok: true };
  } catch (err) {
    console.error('[uploadPaymentProof] failed:', err);
    return { ok: false, error: 'INTERNAL' };
  }
}
