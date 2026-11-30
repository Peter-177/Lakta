// AI-authored (Claude Code), feature 009.
import { auth } from '@clerk/nextjs/server';
import { findLatestTopup, listBookingReferences, listWalletEntries } from '@/lib/db/queries';
import type { TopupStatus, WalletEntryType } from './types';

/** What a customer sees of a request. No receipt path and no studio reference. */
export interface TopUpSummary {
  id: string;
  status: TopupStatus;
  declaredAmountEgp: number;
  receivedAmountEgp: number | null;
  rejectionReason: string | null;
  createdAtUtc: string;
  decidedAtUtc: string | null;
}

/** What a customer sees of one change. No account ids and no studio reference. */
export interface HistoryEntry {
  id: string;
  type: WalletEntryType;
  /** Positive when money came in, negative when it went out. */
  amountEgp: number;
  balanceAfterEgp: number;
  createdAtUtc: string;
  /** Set for a payment and for a return. */
  booking: { id: string; referenceCode: string | null } | null;
  /** Set for a payment back: what the studio wrote. */
  reason: string | null;
}

export type MyWalletResult =
  | {
      ok: true;
      balanceEgp: number;
      /** Newest first. */
      history: HistoryEntry[];
      latestTopUp: TopUpSummary | null;
    }
  | { ok: false; error: 'NOT_AUTHENTICATED' | 'INTERNAL' };

/**
 * The signed-in customer's wallet. Server only. It takes no customer id: the owner is
 * always the signed-in user (FR-005). A failed read is an error, never a zero balance.
 */
export async function getMyWallet(): Promise<MyWalletResult> {
  const { userId } = await auth();
  if (!userId) return { ok: false, error: 'NOT_AUTHENTICATED' };

  try {
    const [entries, topup] = await Promise.all([
      listWalletEntries(userId),
      findLatestTopup(userId),
    ]);
    // Read after the entries, so every booking they name is already saved.
    const references = entries.some((entry) => entry.booking_id)
      ? await listBookingReferences(userId)
      : new Map<string, string>();
    return {
      ok: true,
      // The balance after the newest change, from the same read as the list: the two
      // can never disagree on the page (US5 scenario 1).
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
      })),
      latestTopUp: topup && {
        id: topup.id,
        status: topup.status,
        declaredAmountEgp: topup.declared_amount_egp,
        receivedAmountEgp: topup.received_amount_egp,
        rejectionReason: topup.rejection_reason,
        createdAtUtc: topup.created_at,
        decidedAtUtc: topup.decided_at,
      },
    };
  } catch (err) {
    console.error('[getMyWallet] failed:', err);
    return { ok: false, error: 'INTERNAL' };
  }
}
