'use server';

import { revalidatePath } from 'next/cache';
import { requireAdmin } from '@/lib/auth/require-admin';
import { callBookingFunction } from '@/lib/booking/rpc';
import { isUuid } from '@/lib/booking/validation';

export type MarkRefundCompleteError =
  | 'NOT_AUTHENTICATED'
  | 'NOT_AUTHORIZED'
  | 'REFUND_NOT_FOUND'
  | 'REFERENCE_REQUIRED'
  | 'ALREADY_COMPLETED'
  | 'INTERNAL';

export type MarkRefundCompleteResult =
  | { ok: true }
  | { ok: false; error: MarkRefundCompleteError };

/** Records a refund the admin has already sent by hand. Sends no money. */
export async function markRefundComplete(input: {
  refundId: string;
  adminReference: string;
}): Promise<MarkRefundCompleteResult> {
  const admin = await requireAdmin();
  if (!admin.ok) return admin;
  if (!isUuid(input.refundId)) return { ok: false, error: 'REFUND_NOT_FOUND' };

  const reference = (input.adminReference ?? '').trim().slice(0, 100);
  if (!reference) return { ok: false, error: 'REFERENCE_REQUIRED' };

  const result = await callBookingFunction('refund_complete', {
    p_refund_id: input.refundId,
    p_admin_id: admin.userId,
    p_reference: reference,
  });
  if (!result.ok) return { ok: false, error: result.error as MarkRefundCompleteError };

  revalidatePath('/[locale]/admin/refunds', 'page');
  return { ok: true };
}
