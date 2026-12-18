// AI-authored (Claude Code), admin alerts (2026-12-18).
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getAdminAlerts } from '@/lib/admin/alerts';

const state = vi.hoisted(() => ({
  admin: true,
  fail: false,
  asked: [] as { table: string; status: string; after?: [string, string] }[],
}));

const COUNTS: Record<string, number> = { 'bookings:proof_uploaded': 2, 'wallet_topups:pending': 1, 'reel_orders:pending': 3, 'bookings:awaiting_payment': 4 };

vi.mock('@/lib/auth/require-admin', () => ({
  requireAdmin: async () => (state.admin ? { ok: true, userId: 'admin_1' } : { ok: false, error: 'NOT_AUTHORIZED' }),
}));
vi.mock('@/lib/supabase/server', () => ({
  createSupabaseServerClient: () => ({
    from: (table: string) => ({
      select: () => ({
        eq: (_col: string, status: string) => {
          const asked: { table: string; status: string; after?: [string, string] } = { table, status };
          state.asked.push(asked);
          const result = () => Promise.resolve(state.fail ? { count: null, error: { message: 'down' } } : { count: COUNTS[`${table}:${status}`], error: null });
          return Object.assign(result(), {
            gt: (column: string, after: string) => {
              asked.after = [column, after];
              return result();
            },
          });
        },
      }),
    }),
  }),
}));

beforeEach(() => {
  state.admin = true;
  state.fail = false;
  state.asked = [];
});

describe('getAdminAlerts', () => {
  it('counts what waits for the admin, and the holds still running', async () => {
    expect(await getAdminAlerts()).toEqual({ receipts: 2, topUps: 1, reels: 3, awaitingPayment: 4 });
    const holds = state.asked.find((q) => q.status === 'awaiting_payment');
    expect(holds?.after?.[0]).toBe('expires_at');
  });

  it('tells nothing to anyone else', async () => {
    state.admin = false;
    expect(await getAdminAlerts()).toBeNull();
    expect(state.asked).toEqual([]);
  });

  it('gives null, not zeros, when a count cannot be read', async () => {
    state.fail = true;
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(await getAdminAlerts()).toBeNull();
  });
});
