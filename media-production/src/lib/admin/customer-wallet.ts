'use server';

// AI-authored (Claude Code) under the Principle I exception for feature 009.
// These actions work even when WALLET_ENABLED is off: money a customer sent must
// always be returnable.
import { revalidatePath } from 'next/cache';
import { requireAdmin } from '@/lib/auth/require-admin';
import { callBookingFunction } from '@/lib/booking/rpc';
import { isUuid } from '@/lib/booking/validation';
import {
  findEntryByRequestId,
  findLatestTopup,
  listApprovedTopupContacts,
  listBookingReferences,
  listWalletEntries,
  listWalletsWithMoney,
  type TopupContact,
} from '@/lib/db/queries';
import { wholePounds } from '@/lib/wallet/amount';
import { comparableReference } from '@/lib/wallet/comparable-reference';
import type { WalletEntryType } from '@/lib/wallet/types';

/** What the admin sees of one change. */
export interface AdminHistoryEntry {
  id: string;
  type: WalletEntryType;
  /** Positive when money came in, negative when it went out. */
  amountEgp: number;
  balanceAfterEgp: number;
  createdAtUtc: string;
  booking: { id: string; referenceCode: string | null } | null;
  /** Both set for a payment back. */
  reason: string | null;
  transferReference: string | null;
  /** The admin who recorded the change, or null for a change the customer made. */
  recordedBy: { adminId: string; isMe: boolean } | null;
}

export interface CustomerWallet {
  customerId: string;
  /** From the customer's latest request. */
  customerName: string | null;
  customerEmail: string | null;
  balanceEgp: number;
  /** Newest first. */
  history: AdminHistoryEntry[];
}

export type GetCustomerWalletResult =
  /** `wallet` is null when this id never asked to add money: it may be mistyped. */
  | { ok: true; wallet: CustomerWallet | null }
  | { ok: false; error: 'NOT_AUTHORIZED' | 'INTERNAL' };

/** A customer id (the Supabase user id): one word. */
const isCustomerId = (value: unknown): value is string =>
  typeof value === 'string' && /^\S{1,200}$/.test(value);

/** One customer's balance and history, for an admin only (FR-024). */
export async function getCustomerWallet(customerId: string): Promise<GetCustomerWalletResult> {
  const admin = await requireAdmin();
  if (!admin.ok) return { ok: false, error: 'NOT_AUTHORIZED' };
  if (!isCustomerId(customerId)) return { ok: true, wallet: null };

  try {
    const [entries, topup] = await Promise.all([
      listWalletEntries(customerId),
      findLatestTopup(customerId),
    ]);
    if (!topup && entries.length === 0) return { ok: true, wallet: null };
    // Read after the entries, so every booking they name is already saved.
    const references = entries.some((entry) => entry.booking_id)
      ? await listBookingReferences(customerId)
      : new Map<string, string>();

    return {
      ok: true,
      wallet: {
        customerId,
        customerName: topup?.customer_name ?? null,
        customerEmail: topup?.customer_email ?? null,
        // The balance after the newest change, from the same read as the list.
        balanceEgp: entries[0]?.balance_after_egp ?? 0,
        history: entries.map((entry) => ({
          id: entry.id,
          type: entry.type,
          amountEgp: entry.amount_egp,
          balanceAfterEgp: entry.balance_after_egp,
          createdAtUtc: entry.created_at,
          booking: entry.booking_id
            ? { id: entry.booking_id, referenceCode: references.get(entry.booking_id) ?? null }
            : null,
          reason: entry.reason,
          transferReference: entry.transfer_reference,
          recordedBy:
            entry.actor_type === 'admin'
              ? { adminId: entry.actor_id, isMe: entry.actor_id === admin.userId }
              : null,
        })),
      },
    };
  } catch (err) {
    console.error('[getCustomerWallet] failed:', err);
    return { ok: false, error: 'INTERNAL' };
  }
}

export interface CustomerBalance {
  customerId: string;
  name: string | null;
  email: string | null;
  balanceEgp: number;
}

export type GetCustomerBalancesResult =
  | { ok: true; customers: CustomerBalance[] }
  | { ok: false; error: 'NOT_AUTHORIZED' | 'INTERNAL' };

/**
 * Every customer the studio holds money for, largest balance first. Without it a
 * customer who added money and never booked could not be found (FR-024).
 */
export async function getCustomerBalances(): Promise<GetCustomerBalancesResult> {
  if (!(await requireAdmin()).ok) return { ok: false, error: 'NOT_AUTHORIZED' };

  try {
    const wallets = await listWalletsWithMoney();
    // Read after the wallets: money only arrives through an approved request.
    const contacts = wallets.length ? await listApprovedTopupContacts() : [];
    const latest = new Map<string, TopupContact>();
    for (const contact of contacts) {
      if (!latest.has(contact.customer_id)) latest.set(contact.customer_id, contact);
    }
    return {
      ok: true,
      customers: wallets
        .map((wallet) => ({
          customerId: wallet.customer_id,
          name: latest.get(wallet.customer_id)?.customer_name ?? null,
          email: latest.get(wallet.customer_id)?.customer_email ?? null,
          balanceEgp: wallet.balance_egp,
        }))
        .sort((a, b) => b.balanceEgp - a.balanceEgp),
    };
  } catch (err) {
    console.error('[getCustomerBalances] failed:', err);
    return { ok: false, error: 'INTERNAL' };
  }
}

export type PayBackError =
  | 'NOT_AUTHENTICATED'
  | 'NOT_AUTHORIZED'
  | 'INVALID_REQUEST'
  | 'INVALID_AMOUNT'
  | 'REFERENCE_REQUIRED'
  | 'REFERENCE_USED'
  | 'REASON_REQUIRED'
  | 'INSUFFICIENT_BALANCE'
  /** This request id already recorded something else. */
  | 'REQUEST_ALREADY_USED'
  /** No answer was read: it may or may not have been recorded. */
  | 'INTERNAL';

export type PayBackResult =
  | { ok: true; balanceEgp: number }
  /** `balanceEgp` comes with INSUFFICIENT_BALANCE: what the customer has now. */
  | { ok: false; error: PayBackError; balanceEgp?: number };

/**
 * After a lost answer: the balance after the entry, if this request recorded exactly
 * what was sent. Null when it did not, or it cannot be read: the outcome stays unknown.
 */
async function savedPayBack(sent: {
  requestId: string;
  customerId: string;
  adminId: string;
  amount: number;
  reference: string;
}): Promise<number | null> {
  try {
    const entry = await findEntryByRequestId(sent.requestId);
    const same =
      entry &&
      entry.type === 'pay_back' &&
      entry.customer_id === sent.customerId &&
      entry.actor_id === sent.adminId &&
      entry.amount_egp === -sent.amount &&
      comparableReference(entry.transfer_reference ?? '') === comparableReference(sent.reference);
    return same ? entry.balance_after_egp : null;
  } catch (err) {
    console.error('[payBackBalance] could not check the entry:', err);
    return null;
  }
}

/**
 * Records money the admin has already sent to the customer by InstaPay, and lowers the
 * balance. It sends no money. Nothing on the site removes the record afterwards.
 * `requestId` is made once for an amount and reference: sending it again records nothing more.
 */
export async function payBackBalance(input: {
  customerId: string;
  amount: string;
  reference: string;
  /** The customer reads it in their history. */
  reason: string;
  requestId: string;
}): Promise<PayBackResult> {
  const admin = await requireAdmin();
  if (!admin.ok) return admin;
  if (!isCustomerId(input.customerId) || !isUuid(input.requestId)) {
    return { ok: false, error: 'INVALID_REQUEST' };
  }
  const amount = wholePounds(input.amount);
  if (amount === null) return { ok: false, error: 'INVALID_AMOUNT' };
  // The database cleans the reference and refuses one that is empty after cleaning.
  const reference = typeof input.reference === 'string' ? input.reference.trim() : '';
  if (!reference) return { ok: false, error: 'REFERENCE_REQUIRED' };
  const reason = typeof input.reason === 'string' ? input.reason.trim().slice(0, 500) : '';
  if (!reason) return { ok: false, error: 'REASON_REQUIRED' };

  const result = await callBookingFunction<{ balance_egp: number }>('wallet_pay_back', {
    p_customer_id: input.customerId,
    p_admin_id: admin.userId,
    p_amount: amount,
    p_reference: reference,
    p_reason: reason,
    p_request_id: input.requestId,
  });

  let balanceEgp: number;
  if (result.ok) {
    balanceEgp = result.balance_egp;
  } else {
    const saved =
      result.error === 'INTERNAL'
        ? await savedPayBack({
            requestId: input.requestId,
            customerId: input.customerId,
            adminId: admin.userId,
            amount,
            reference,
          })
        : null;
    if (saved === null) {
      return {
        ok: false,
        error: result.error as PayBackError,
        ...(result.error === 'INSUFFICIENT_BALANCE' ? { balanceEgp: result.balance_egp } : {}),
      };
    }
    balanceEgp = saved;
  }

  revalidatePath('/[locale]/admin/wallets/[customerId]', 'page');
  revalidatePath('/[locale]/admin/top-ups', 'page');
  revalidatePath('/[locale]/wallet', 'page');

  return { ok: true, balanceEgp };
}
