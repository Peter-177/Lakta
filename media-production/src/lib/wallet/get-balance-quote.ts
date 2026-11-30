'use server';

// AI-authored (Claude Code) under the Principle I exception for feature 009.
import { auth } from '@clerk/nextjs/server';
import { findBalance, findHourPrice, findLatestTopup } from '@/lib/db/queries';
import { readHours } from '@/lib/booking/order-input';
import { computeFreeCancellationDeadline } from '@/lib/booking/cancellation-window';
import { depositForHours } from '@/lib/booking/sessions';
import { walletEnabled } from './enabled';

/** What the booking summary shows before the customer pays from the balance. */
export interface BalanceQuote {
  hourPriceEgp: number;
  hours: number;
  totalEgp: number;
  balanceEgp: number;
  /** Null when the balance does not cover the total. */
  balanceAfterEgp: number | null;
  missingEgp: number;
  /** If paid now. Null when there is no free-cancellation window. */
  freeCancellationDeadlineUtc: string | null;
  /** What a cancellation after the deadline keeps and returns. */
  keptIfLateEgp: number;
  returnedIfLateEgp: number;
  /** A waiting request gives no spending power and holds no hours. */
  topUpPending: boolean;
}

export type GetBalanceQuoteResult =
  | { ok: true; quote: BalanceQuote }
  | { ok: false; error: 'NOT_AVAILABLE' | 'NOT_AUTHENTICATED' | 'INVALID_HOURS' | 'INTERNAL' };

/**
 * For the signed-in customer only. It is advice: the database calculates the price
 * and checks the balance again when the customer pays.
 */
export async function getBalanceQuote(input: {
  studioId: string;
  hourStartsUtc: string[];
}): Promise<GetBalanceQuoteResult> {
  if (!walletEnabled()) return { ok: false, error: 'NOT_AVAILABLE' };
  const { userId } = await auth();
  if (!userId) return { ok: false, error: 'NOT_AUTHENTICATED' };

  const chosen = readHours(input.hourStartsUtc);
  if (!chosen.ok) return { ok: false, error: 'INVALID_HOURS' };
  const starts = [...new Set(chosen.hours)].sort();

  try {
    const hourPriceEgp = await findHourPrice(input.studioId);
    if (hourPriceEgp === null) return { ok: false, error: 'INVALID_HOURS' };
    const [balanceEgp, topup] = await Promise.all([findBalance(userId), findLatestTopup(userId)]);

    const totalEgp = starts.length * hourPriceEgp;
    // A late cancellation keeps the deposit: 100 EGP per hour (009 FR-020).
    const keptIfLateEgp = depositForHours(starts.length);
    const deadline = computeFreeCancellationDeadline(new Date().toISOString(), starts[0]!);

    return {
      ok: true,
      quote: {
        hourPriceEgp,
        hours: starts.length,
        totalEgp,
        balanceEgp,
        balanceAfterEgp: balanceEgp >= totalEgp ? balanceEgp - totalEgp : null,
        missingEgp: Math.max(0, totalEgp - balanceEgp),
        freeCancellationDeadlineUtc: deadline && new Date(deadline).toISOString(),
        keptIfLateEgp,
        returnedIfLateEgp: totalEgp - keptIfLateEgp,
        topUpPending: topup?.status === 'pending',
      },
    };
  } catch (err) {
    console.error('[getBalanceQuote] failed:', err);
    return { ok: false, error: 'INTERNAL' };
  }
}
