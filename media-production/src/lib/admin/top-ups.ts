'use server';

// AI-authored (Claude Code) under the Principle I exception for feature 009.
// These actions work even when WALLET_ENABLED is off: money a customer has already
// sent must always be approvable or rejectable.
import { revalidatePath } from 'next/cache';
import { requireAdmin } from '@/lib/auth/require-admin';
import { callBookingFunction } from '@/lib/booking/rpc';
import { isUuid } from '@/lib/booking/validation';
import { findTopUpEntry, findTopupById, listPendingTopups } from '@/lib/db/queries';
import { queueTopUpNotification } from '@/lib/email/notify-wallet';
import { comparableReference } from '@/lib/wallet/comparable-reference';
import type { WalletTopup } from '@/lib/wallet/types';
import { createTopUpReceiptLink } from './proof-link';

export interface TopUpRequestForReview {
  id: string;
  customerId: string;
  customerName: string | null;
  customerEmail: string | null;
  /** What the customer says they sent, and what an approval adds. */
  declaredAmountEgp: number;
  createdAtUtc: string;
  /** Private, signed, and valid for 15 minutes. */
  receiptUrl: string;
}

export type GetTopUpQueueResult =
  | { ok: true; requests: TopUpRequestForReview[] }
  | { ok: false; error: 'NOT_AUTHORIZED' | 'INTERNAL' };

/** The waiting requests, oldest first. */
export async function getTopUpQueue(): Promise<GetTopUpQueueResult> {
  if (!(await requireAdmin()).ok) return { ok: false, error: 'NOT_AUTHORIZED' };

  try {
    const requests = (await listPendingTopups()).map((t) => ({
      id: t.id,
      customerId: t.customer_id,
      customerName: t.customer_name,
      customerEmail: t.customer_email,
      declaredAmountEgp: t.declared_amount_egp,
      createdAtUtc: t.created_at,
      receiptUrl: createTopUpReceiptLink(t.id),
    }));
    return { ok: true, requests };
  } catch (err) {
    console.error('[getTopUpQueue] failed:', err);
    return { ok: false, error: 'INTERNAL' };
  }
}

export type TopUpDecisionError =
  | 'NOT_AUTHENTICATED'
  | 'NOT_AUTHORIZED'
  | 'NOT_FOUND'
  | 'ALREADY_DECIDED'
  | 'REFERENCE_REQUIRED'
  | 'REFERENCE_USED'
  | 'REASON_REQUIRED'
  /** No answer was read: the decision may or may not have been saved. */
  | 'INTERNAL';

export type ApproveTopUpResult =
  | { ok: true; balanceEgp: number }
  | { ok: false; error: TopUpDecisionError };

export type RejectTopUpResult = { ok: true } | { ok: false; error: TopUpDecisionError };

async function afterDecision(
  topUpId: string,
  type: 'customer_topup_approved' | 'customer_topup_rejected',
) {
  try {
    await queueTopUpNotification(topUpId, type);
  } catch (err) {
    // An email problem never undoes or fails the decision (006 FR-010).
    console.error('[top-up decision] notification failed:', err);
  }
  revalidatePath('/[locale]/admin/top-ups', 'page');
  revalidatePath('/[locale]/wallet', 'page');
}

/**
 * After a lost answer: the request, if it now holds exactly the decision that was
 * sent. Null when it does not, or cannot be read: the outcome then stays unknown.
 */
async function savedDecision(
  topUpId: string,
  matches: (topup: WalletTopup) => boolean,
): Promise<WalletTopup | null> {
  try {
    const topup = await findTopupById(topUpId);
    return topup && matches(topup) ? topup : null;
  } catch (err) {
    console.error('[top-up decision] could not check the request:', err);
    return null;
  }
}

/** The balance right after a saved approval, or null when it cannot be read. */
async function balanceAfterApproval(topUpId: string): Promise<number | null> {
  try {
    return (await findTopUpEntry(topUpId))?.balance_after_egp ?? null;
  } catch (err) {
    console.error('[top-up decision] could not read the new balance:', err);
    return null;
  }
}

/**
 * Adds the amount written on the request, once (owner's decision, 2026-11-30). The
 * admin confirms that this amount arrived; the browser sends no amount.
 */
export async function approveTopUp(input: {
  topUpId: string;
  reference: string;
}): Promise<ApproveTopUpResult> {
  const admin = await requireAdmin();
  if (!admin.ok) return admin;
  if (!isUuid(input.topUpId)) return { ok: false, error: 'NOT_FOUND' };
  // The database cleans the reference and refuses one that is empty after cleaning.
  const reference = typeof input.reference === 'string' ? input.reference.trim() : '';
  if (!reference) return { ok: false, error: 'REFERENCE_REQUIRED' };

  // Read from the database, which never lets the amount of a request change.
  let request: WalletTopup | null;
  try {
    request = await findTopupById(input.topUpId);
  } catch (err) {
    console.error('[approveTopUp] could not read the request:', err);
    return { ok: false, error: 'INTERNAL' };
  }
  if (!request) return { ok: false, error: 'NOT_FOUND' };
  const amount = request.declared_amount_egp;

  const result = await callBookingFunction<{ balance_egp: number }>('wallet_topup_approve', {
    p_topup_id: input.topUpId,
    p_admin_id: admin.userId,
    p_received_amount: amount,
    p_reference: reference,
  });
  let balanceEgp: number;
  if (result.ok) {
    balanceEgp = result.balance_egp;
  } else {
    // Without this check a saved approval would never be reported to the customer.
    const saved =
      result.error === 'INTERNAL' &&
      (await savedDecision(
        input.topUpId,
        (t) =>
          t.status === 'approved' &&
          t.decided_by === admin.userId &&
          t.received_amount_egp === amount &&
          comparableReference(t.transfer_reference ?? '') === comparableReference(reference),
      ));
    const balance = saved ? await balanceAfterApproval(input.topUpId) : null;
    if (balance === null) return { ok: false, error: result.error as TopUpDecisionError };
    balanceEgp = balance;
  }

  await afterDecision(input.topUpId, 'customer_topup_approved');
  return { ok: true, balanceEgp };
}

/** Closes a request without adding anything. The customer reads the reason. */
export async function rejectTopUp(input: {
  topUpId: string;
  reason: string;
}): Promise<RejectTopUpResult> {
  const admin = await requireAdmin();
  if (!admin.ok) return admin;
  if (!isUuid(input.topUpId)) return { ok: false, error: 'NOT_FOUND' };
  const reason = typeof input.reason === 'string' ? input.reason.trim().slice(0, 500) : '';
  if (!reason) return { ok: false, error: 'REASON_REQUIRED' };

  const result = await callBookingFunction('wallet_topup_reject', {
    p_topup_id: input.topUpId,
    p_admin_id: admin.userId,
    p_reason: reason,
  });
  if (!result.ok) {
    const saved =
      result.error === 'INTERNAL' &&
      (await savedDecision(
        input.topUpId,
        (t) => t.status === 'rejected' && t.decided_by === admin.userId && t.rejection_reason === reason,
      ));
    if (!saved) return { ok: false, error: result.error as TopUpDecisionError };
  }

  await afterDecision(input.topUpId, 'customer_topup_rejected');
  return { ok: true };
}
