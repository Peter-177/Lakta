// @vitest-environment node
// AI-authored (Claude Code), feature 009.
/** T064: the customer's own balance history (US5). Every entry is made by the real functions. */
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { getMyWallet, type MyWalletResult } from '@/lib/wallet/get-my-wallet';
import { createAppDb, futureHours, type AppDb } from '../../helpers/app-db';
import {
  addMoney, approveTopup, balanceOf, call, cancelBalance, pay, payBackArgs, requestTopup,
} from '../../helpers/wallet-db';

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

async function wallet() {
  const result = await getMyWallet();
  if (!result.ok) throw new Error(result.error);
  return result as Extract<MyWalletResult, { ok: true }>;
}

/**
 * One of each change: 1000 added, 2 hours paid (400), that booking cancelled in time
 * (400 back), 3 more hours paid (600), and 300 paid back by the studio.
 */
async function oneOfEach() {
  const { topup_id } = await requestTopup(app, 'user_a', { p_declared_amount: 1000 });
  await approveTopup(app, topup_id, 1000, 'STUDIO-IN-REF');
  const first = await pay(app, 'user_a', futureHours(8, 4, 2));
  expect(await cancelBalance(app, first.booking_id, 400)).toMatchObject({ ok: true });
  const second = await pay(app, 'user_a', futureHours(9, 4, 3));
  expect(
    await call(app, 'wallet_pay_back', payBackArgs('user_a', 300, {
      p_reference: 'STUDIO-OUT-REF', p_reason: 'You asked for it back',
    })),
  ).toMatchObject({ ok: true });
  return { first, second };
}

describe('the balance history', () => {
  it('is empty, with a balance of zero, for a customer who never added money', async () => {
    expect(await wallet()).toMatchObject({ balanceEgp: 0, history: [] });
  });

  it('lists all four kinds of change, newest first, with signed amounts', async () => {
    await oneOfEach();
    expect((await wallet()).history.map((e) => [e.type, e.amountEgp, e.balanceAfterEgp])).toEqual([
      ['pay_back', -300, 100],
      ['booking_payment', -600, 400],
      ['cancellation_return', 400, 1000],
      ['booking_payment', -400, 600],
      ['top_up', 1000, 1000],
    ]);
  });

  // US5 scenario 1.
  it('adds up exactly to the shown balance, entry by entry', async () => {
    await oneOfEach();
    const { balanceEgp, history } = await wallet();

    expect(balanceEgp).toBe(100);
    expect(balanceEgp).toBe(await balanceOf(app, 'user_a'));
    expect(history.reduce((sum, e) => sum + e.amountEgp, 0)).toBe(balanceEgp);
    const oldestFirst = [...history].reverse();
    oldestFirst.forEach((entry, i) => {
      expect(entry.balanceAfterEgp).toBe((oldestFirst[i - 1]?.balanceAfterEgp ?? 0) + entry.amountEgp);
    });
  });

  // US5 scenario 2: what the page needs to link to each booking.
  it('names the booking of every payment and return, and no other', async () => {
    const { first, second } = await oneOfEach();
    expect((await wallet()).history.map((e) => e.booking)).toEqual([
      null,
      { id: second.booking_id, referenceCode: second.reference_code },
      { id: first.booking_id, referenceCode: first.reference_code },
      { id: first.booking_id, referenceCode: first.reference_code },
      null,
    ]);
  });

  it('gives the reason of a payment back, and the time of every entry', async () => {
    await oneOfEach();
    const { history } = await wallet();
    expect(history.map((e) => e.reason)).toEqual(['You asked for it back', null, null, null, null]);
    for (const entry of history) {
      expect(entry.createdAtUtc).toMatch(/^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/);
    }
  });

  it('sends the customer these fields and nothing else', async () => {
    await oneOfEach();
    const result = await wallet();

    for (const entry of result.history) {
      expect(Object.keys(entry).sort()).toEqual(
        ['amountEgp', 'balanceAfterEgp', 'booking', 'createdAtUtc', 'id', 'reason', 'type'],
      );
    }
    // Neither of the studio's transfer references, and no admin's account id.
    expect(JSON.stringify(result)).not.toMatch(/STUDIO-IN-REF|STUDIO-OUT-REF|admin_1|user_a/);
  });

  // US5 scenario 3.
  it('never contains another customer’s money or bookings', async () => {
    await addMoney(app, 'user_b', 5000);
    const theirs = await pay(app, 'user_b', futureHours(10, 4, 2));
    await addMoney(app, 'user_a', 250);

    const mine = await wallet();
    expect(mine).toMatchObject({ balanceEgp: 250 });
    expect(mine.history.map((e) => e.amountEgp)).toEqual([250]);
    expect(JSON.stringify(mine)).not.toContain(theirs.booking_id);
    expect(JSON.stringify(mine)).not.toContain(theirs.reference_code);

    person.userId = null;
    expect(await getMyWallet()).toEqual({ ok: false, error: 'NOT_AUTHENTICATED' });
  });

  // A history that cannot be read must never look like an empty one.
  it.each(['select:wallet_entries', 'select:bookings'])('fails when %s fails', async (operation) => {
    await addMoney(app, 'user_a', 1000);
    await pay(app, 'user_a', futureHours(8, 4, 2));
    app.fake.failNext(operation);
    expect(await getMyWallet()).toEqual({ ok: false, error: 'INTERNAL' });
  });

  // The server returns 1000 rows a request: a long history must still add up.
  it('reads a history longer than one request returns', async () => {
    app.fake.settings.maxRows = 2;
    try {
      await oneOfEach();
      const { balanceEgp, history } = await wallet();
      expect(history).toHaveLength(5);
      expect(history.reduce((sum, e) => sum + e.amountEgp, 0)).toBe(balanceEgp);
      expect(history[2]!.booking!.referenceCode).not.toBeNull();
    } finally {
      app.fake.settings.maxRows = 1000;
    }
  });
});
