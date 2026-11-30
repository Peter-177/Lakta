'use server';

// AI-authored (Claude Code) under the Principle I exception for feature 009.
import { randomUUID } from 'crypto';
import { auth, currentUser } from '@clerk/nextjs/server';
import { revalidatePath } from 'next/cache';
import { findLatestTopup, findTopupByStoragePath } from '@/lib/db/queries';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { callBookingFunction } from '@/lib/booking/rpc';
import { inspectProofFile, MAX_PROOF_BYTES } from '@/lib/booking/proof-file';
import { PROOF_BUCKET } from '@/lib/booking/proof-id';
import { normalizeDigits } from '@/lib/i18n/normalize-digits';
import { queueTopUpNotification } from '@/lib/email/notify-wallet';
import { walletEnabled } from './enabled';

export type SubmitTopUpError =
  | 'NOT_AVAILABLE'
  | 'NOT_AUTHENTICATED'
  | 'INVALID_AMOUNT'
  | 'FILE_EMPTY'
  | 'FILE_TOO_LARGE'
  | 'INVALID_FILE_TYPE'
  | 'TOPUP_PENDING'
  | 'STORAGE_ERROR'
  | 'INTERNAL';

export type SubmitTopUpResult = { ok: true } | { ok: false; error: SubmitTopUpError };

/** Whole pounds, 1 to 9,999,999, typed with Western or Arabic digits. */
function wholePounds(value: FormDataEntryValue | null): number | null {
  if (typeof value !== 'string') return null;
  const digits = normalizeDigits(value).trim();
  if (!/^\d{1,7}$/.test(digits)) return null;
  const amount = Number(digits);
  return amount >= 1 ? amount : null;
}

/** Whether the request with this receipt was saved. Null when that cannot be read. */
async function savedRequest(storagePath: string) {
  try {
    return { topup: await findTopupByStoragePath(storagePath) };
  } catch (err) {
    console.error('[submitTopUp] could not check the request:', err);
    return null;
  }
}

/**
 * Asks the studio to add money to the signed-in customer's balance. The balance does
 * not change until an admin approves. FormData fields: amount, file, locale.
 */
export async function submitTopUp(formData: FormData): Promise<SubmitTopUpResult> {
  // An action can be called without its page, so it checks for itself.
  if (!walletEnabled()) return { ok: false, error: 'NOT_AVAILABLE' };

  const { userId } = await auth();
  if (!userId) return { ok: false, error: 'NOT_AUTHENTICATED' };

  const amount = wholePounds(formData.get('amount'));
  if (amount === null) return { ok: false, error: 'INVALID_AMOUNT' };

  const file = formData.get('file');
  if (!file || typeof file === 'string') return { ok: false, error: 'FILE_EMPTY' };
  if (file.size > MAX_PROOF_BYTES) return { ok: false, error: 'FILE_TOO_LARGE' };
  const locale = formData.get('locale') === 'en' ? 'en' : 'ar';

  try {
    // Checked here to avoid storing a file for nothing; the database checks again.
    if ((await findLatestTopup(userId))?.status === 'pending') {
      return { ok: false, error: 'TOPUP_PENDING' };
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    const inspection = await inspectProofFile(buffer);
    if (!inspection.ok) return { ok: false, error: inspection.error };

    // The name and email come from the signed-in account, never from the form.
    const user = await currentUser();
    const name = [user?.firstName, user?.lastName].filter(Boolean).join(' ') || null;
    const email =
      user?.primaryEmailAddress?.emailAddress ?? user?.emailAddresses?.[0]?.emailAddress ?? null;

    // Top-up receipts share the private bucket, under their own folder (research R8).
    const fileName = `${randomUUID()}.${inspection.extension}`;
    const storagePath = `topups/${fileName}`;
    const bucket = createSupabaseServerClient().storage.from(PROOF_BUCKET);
    const stored = await bucket.upload(storagePath, buffer, {
      contentType: inspection.mimeType,
      upsert: false,
    });
    if (stored.error) {
      console.error('[submitTopUp] could not store the file:', stored.error.message);
      return { ok: false, error: 'STORAGE_ERROR' };
    }

    const result = await callBookingFunction<{ topup_id: string }>('wallet_topup_request', {
      p_customer_id: userId,
      p_customer_name: name,
      p_customer_email: email,
      p_locale: locale,
      p_declared_amount: amount,
      p_storage_path: storagePath,
      p_file_name: fileName,
      p_mime_type: inspection.mimeType,
      p_file_size: buffer.byteLength,
    });

    let topupId = result.ok ? result.topup_id : null;
    if (!result.ok) {
      // INTERNAL means the answer was lost: the request may have been saved.
      const check = result.error === 'INTERNAL' ? await savedRequest(storagePath) : { topup: null };
      topupId = check?.topup?.id ?? null;
      if (!topupId) {
        // Remove the file only when it is certain that no request points to it.
        if (check) {
          const removed = await bucket.remove([storagePath]);
          if (removed.error) {
            console.error('[submitTopUp] could not remove an unused file:', removed.error.message);
          }
        }
        const refusal = result.error === 'TOPUP_PENDING' || result.error === 'INVALID_AMOUNT';
        return { ok: false, error: refusal ? (result.error as SubmitTopUpError) : 'INTERNAL' };
      }
    }

    try {
      await queueTopUpNotification(topupId!, 'admin_topup_requested');
    } catch (err) {
      // An email problem never undoes or fails the request (006 FR-010).
      console.error('[submitTopUp] notification failed:', err);
    }

    revalidatePath('/[locale]/wallet', 'page');
    return { ok: true };
  } catch (err) {
    console.error('[submitTopUp] failed:', err);
    return { ok: false, error: 'INTERNAL' };
  }
}
