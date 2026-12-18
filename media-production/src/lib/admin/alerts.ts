'use server';

// AI-authored (Claude Code), admin alerts (2026-12-18). Read only.
import { requireAdmin } from '@/lib/auth/require-admin';
import { createSupabaseServerClient } from '@/lib/supabase/server';

/** What is waiting for the admin, and the bookings not paid yet. */
export interface AdminAlerts {
  /** Booking receipts waiting for a decision. */
  receipts: number;
  /** Top-up requests waiting for a decision. */
  topUps: number;
  /** Reels orders waiting for a decision. */
  reels: number;
  /** Bookings made and held, whose receipt has not come yet (nothing to do). */
  awaitingPayment: number;
}

async function count(
  table: 'bookings' | 'wallet_topups' | 'reel_orders',
  status: string,
  extra?: { column: string; after: string },
): Promise<number> {
  let query = createSupabaseServerClient().from(table).select('id', { count: 'exact', head: true }).eq('status', status);
  if (extra) query = query.gt(extra.column, extra.after);
  const { count: n, error } = await query;
  if (error) throw new Error(`[db] counting ${table} failed: ${error.message}`);
  return n ?? 0;
}

/** Null for anyone who is not an admin, or when the counts cannot be read. */
export async function getAdminAlerts(): Promise<AdminAlerts | null> {
  if (!(await requireAdmin()).ok) return null;
  try {
    const [receipts, topUps, reels, awaitingPayment] = await Promise.all([
      count('bookings', 'proof_uploaded'),
      count('wallet_topups', 'pending'),
      count('reel_orders', 'pending'),
      count('bookings', 'awaiting_payment', { column: 'expires_at', after: new Date().toISOString() }),
    ]);
    return { receipts, topUps, reels, awaitingPayment };
  } catch (err) {
    console.error('[admin alerts] failed:', err);
    return null;
  }
}
