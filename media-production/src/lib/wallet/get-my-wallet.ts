// AI-authored (Claude Code), feature 009.
import { auth } from '@clerk/nextjs/server';
import { findBalance, findLatestTopup } from '@/lib/db/queries';
import type { TopupStatus } from './types';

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

export type MyWalletResult =
  | { ok: true; balanceEgp: number; latestTopUp: TopUpSummary | null }
  | { ok: false; error: 'NOT_AUTHENTICATED' | 'INTERNAL' };

/**
 * The signed-in customer's wallet. Server only. It takes no customer id: the owner is
 * always the signed-in user (FR-005). A failed read is an error, never a zero balance.
 */
export async function getMyWallet(): Promise<MyWalletResult> {
  const { userId } = await auth();
  if (!userId) return { ok: false, error: 'NOT_AUTHENTICATED' };

  try {
    const [balanceEgp, topup] = await Promise.all([findBalance(userId), findLatestTopup(userId)]);
    return {
      ok: true,
      balanceEgp,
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
