// AI-authored (Claude Code), feature 009.
import { createSupabaseServerClient } from '@/lib/supabase/server';

/**
 * An upload that arrives just after the deadline is still accepted (003 FR-003).
 * The database applies the same grace.
 */
export const HOLD_GRACE_MS = 60_000;

/**
 * Expires overdue unpaid holds in the database and returns how many changed. Call it
 * before reading booking state, so it shows as expired without waiting for the scheduled
 * job (migration 008). The public calendar does not call it: it relies on that job.
 */
export async function releaseExpiredHolds(): Promise<number> {
  const { data, error } = await createSupabaseServerClient().rpc('booking_expire_overdue');
  if (error) throw new Error(`[db] expiring holds failed: ${error.code ?? ''} ${error.message}`);
  return Number(data ?? 0);
}
