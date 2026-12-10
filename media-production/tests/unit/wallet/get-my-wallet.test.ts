// @vitest-environment node
// AI-authored (Claude Code), feature 009.
/** T047/T048: what a customer sees of their own wallet (FR-005). */
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { getMyWallet } from '@/lib/wallet/get-my-wallet';
import { createAppDb, type AppDb } from '../../helpers/app-db';
import { addMoney, approveTopup, call, requestTopup } from '../../helpers/wallet-db';

const person = vi.hoisted(() => ({ userId: 'user_a' as string | null }));

vi.mock('@/lib/supabase/server', async () => (await import('../../helpers/app-db')).supabaseServerMock);
vi.mock('@/lib/auth/session', () => ({ auth: async () => ({ userId: person.userId }) }));

let app: AppDb;

beforeAll(async () => {
  app = await createAppDb();
}, 60_000);

beforeEach(async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  await app.fake.reset();
  person.userId = 'user_a';
});

describe('getMyWallet', () => {
  it('refuses a signed-out visitor', async () => {
    person.userId = null;
    expect(await getMyWallet()).toEqual({ ok: false, error: 'NOT_AUTHENTICATED' });
  });

  it('starts at zero with no request', async () => {
    expect(await getMyWallet()).toEqual({ ok: true, balanceEgp: 0, history: [], latestTopUp: null });
  });

  it('shows a waiting request without its receipt or its customer details', async () => {
    const { topup_id } = await requestTopup(app, 'user_a', { p_declared_amount: 600 });

    expect(await getMyWallet()).toEqual({
      ok: true,
      balanceEgp: 0,
      history: [],
      latestTopUp: {
        id: topup_id, status: 'pending', declaredAmountEgp: 600, receivedAmountEgp: null,
        rejectionReason: null, createdAtUtc: expect.any(String), decidedAtUtc: null,
      },
    });
  });

  it('shows why the last request was rejected', async () => {
    const { topup_id } = await requestTopup(app, 'user_a');
    await call(app, 'wallet_topup_reject', { p_topup_id: topup_id, p_admin_id: 'admin_1', p_reason: 'No transfer' });

    expect(await getMyWallet()).toMatchObject({
      latestTopUp: { status: 'rejected', rejectionReason: 'No transfer' },
    });
  });

  it('does not show the studio’s transfer reference', async () => {
    const { topup_id } = await requestTopup(app, 'user_a');
    await approveTopup(app, topup_id, 600, 'SECRET-REF');

    expect(JSON.stringify(await getMyWallet())).not.toContain('SECRET-REF');
  });

  it('shows only the signed-in customer’s wallet', async () => {
    await addMoney(app, 'user_b', 5000);
    expect(await getMyWallet()).toEqual({ ok: true, balanceEgp: 0, history: [], latestTopUp: null });
  });

  // An unreadable balance must never look like an empty one.
  it.each(['select:wallet_entries', 'select:wallet_topups'])('fails when %s fails', async (operation) => {
    app.fake.failNext(operation);
    expect(await getMyWallet()).toEqual({ ok: false, error: 'INTERNAL' });
  });
});
