'use server';

// AI-authored (Claude Code), reels orders (2026-12-18), under the owner's Principle I exception.
import { randomUUID } from 'crypto';
import { revalidatePath } from 'next/cache';
import { currentUser } from '@/lib/auth/session';
import { requireAdmin } from '@/lib/auth/require-admin';
import { callBookingFunction } from '@/lib/booking/rpc';
import { contactFor } from '@/lib/booking/order-input';
import { inspectProofFile, MAX_PROOF_BYTES } from '@/lib/booking/proof-file';
import { PROOF_BUCKET } from '@/lib/booking/proof-id';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { MAX_REEL_NOTES, PACKAGES } from '@/lib/packages';
import { findReelOrderByStoragePath } from './read';

export type SubmitReelOrderError =
  | 'NOT_AUTHENTICATED'
  | 'PACKAGE_NOT_FOUND'
  | 'MISSING_PHONE'
  | 'NOTES_TOO_LONG'
  | 'FILE_EMPTY'
  | 'FILE_TOO_LARGE'
  | 'INVALID_FILE_TYPE'
  | 'ORDER_PENDING'
  | 'STORAGE_ERROR'
  | 'INTERNAL';

export type SubmitReelOrderResult = { ok: true } | { ok: false; error: SubmitReelOrderError };



/** Whether the order with this receipt was saved. Null when that cannot be read. */
async function savedOrder(storagePath: string) {
  try {
    return { order: await findReelOrderByStoragePath(storagePath) };
  } catch (err) {
    console.error('[submitReelOrder] could not check the order:', err);
    return null;
  }
}

/**
 * Orders a reels package for the signed-in customer, with the InstaPay receipt of its whole
 * price. The price is the database's. FormData fields: package, phone, notes, file, locale.
 */
export async function submitReelOrder(formData: FormData): Promise<SubmitReelOrderResult> {
  const user = await currentUser();
  if (!user) return { ok: false, error: 'NOT_AUTHENTICATED' };

  const code = formData.get('package');
  const pkg = PACKAGES.find((p) => p.code === code && p.kind === 'reels');
  if (!pkg) return { ok: false, error: 'PACKAGE_NOT_FOUND' };

  const typedPhone = formData.get('phone');
  const { name, email, phone } = contactFor(user, typeof typedPhone === 'string' ? typedPhone : undefined);
  if (!phone) return { ok: false, error: 'MISSING_PHONE' };

  const rawNotes = formData.get('notes');
  const notes = typeof rawNotes === 'string' && rawNotes.trim() ? rawNotes.trim() : null;
  if (notes && notes.length > MAX_REEL_NOTES) return { ok: false, error: 'NOTES_TOO_LONG' };

  const file = formData.get('file');
  if (!file || typeof file === 'string' || file.size === 0) return { ok: false, error: 'FILE_EMPTY' };
  if (file.size > MAX_PROOF_BYTES) return { ok: false, error: 'FILE_TOO_LARGE' };
  const locale = formData.get('locale') === 'en' ? 'en' : 'ar';

  try {
    const buffer = Buffer.from(await file.arrayBuffer());
    const inspection = await inspectProofFile(buffer);
    if (!inspection.ok) return { ok: false, error: inspection.error };

    // Reels receipts share the private bucket, under their own folder.
    const fileName = `${randomUUID()}.${inspection.extension}`;
    const storagePath = `reels/${fileName}`;
    const bucket = createSupabaseServerClient().storage.from(PROOF_BUCKET);
    const stored = await bucket.upload(storagePath, buffer, { contentType: inspection.mimeType, upsert: false });
    if (stored.error) {
      console.error('[submitReelOrder] could not store the file:', stored.error.message);
      return { ok: false, error: 'STORAGE_ERROR' };
    }

    const result = await callBookingFunction<{ order_id: string }>('reel_order_create', {
      p_customer_id: user.id,
      p_customer_name: name,
      p_customer_email: email || null,
      p_customer_phone: phone,
      p_locale: locale,
      p_package_code: pkg.code,
      p_notes: notes,
      p_storage_path: storagePath,
      p_file_name: fileName,
      p_mime_type: inspection.mimeType,
      p_file_size: buffer.byteLength,
    });

    if (!result.ok) {
      // INTERNAL means the answer was lost: the order may have been saved.
      const check = result.error === 'INTERNAL' ? await savedOrder(storagePath) : { order: null };
      if (!check?.order) {
        // Remove the file only when it is certain that no order points to it.
        if (check) {
          const removed = await bucket.remove([storagePath]);
          if (removed.error) console.error('[submitReelOrder] could not remove an unused file:', removed.error.message);
        }
        const known: SubmitReelOrderError[] = ['ORDER_PENDING', 'MISSING_PHONE', 'NOTES_TOO_LONG', 'PACKAGE_NOT_FOUND'];
        const error = known.includes(result.error as SubmitReelOrderError) ? (result.error as SubmitReelOrderError) : 'INTERNAL';
        return { ok: false, error };
      }
    }

    revalidatePath('/[locale]/bookings', 'page');
    revalidatePath('/[locale]/admin/reels', 'page');
    return { ok: true };
  } catch (err) {
    console.error('[submitReelOrder] failed:', err);
    return { ok: false, error: 'INTERNAL' };
  }
}

export type DecideReelOrderError =
  | 'NOT_AUTHORIZED'
  | 'NOT_FOUND'
  | 'ALREADY_DECIDED'
  | 'REASON_REQUIRED'
  | 'INTERNAL';

/** The admin confirms the money arrived, or rejects the order with a reason the customer sees. */
export async function decideReelOrder(input: {
  orderId: string;
  decision: 'confirmed' | 'rejected';
  reason?: string;
}): Promise<{ ok: true } | { ok: false; error: DecideReelOrderError }> {
  const admin = await requireAdmin();
  if (!admin.ok) return { ok: false, error: 'NOT_AUTHORIZED' };
  if (input.decision !== 'confirmed' && input.decision !== 'rejected') return { ok: false, error: 'INTERNAL' };

  const reason = input.decision === 'rejected' ? (input.reason ?? '').trim() : '';
  if (input.decision === 'rejected' && !reason) return { ok: false, error: 'REASON_REQUIRED' };

  const result = await callBookingFunction('reel_order_decide', {
    p_order_id: input.orderId,
    p_admin_id: admin.userId,
    p_decision: input.decision,
    p_reason: reason || null,
  });
  if (!result.ok) {
    const known: DecideReelOrderError[] = ['NOT_FOUND', 'ALREADY_DECIDED', 'REASON_REQUIRED'];
    return { ok: false, error: known.includes(result.error as DecideReelOrderError) ? (result.error as DecideReelOrderError) : 'INTERNAL' };
  }

  revalidatePath('/[locale]/admin/reels', 'page');
  revalidatePath('/[locale]/bookings', 'page');
  return { ok: true };
}
