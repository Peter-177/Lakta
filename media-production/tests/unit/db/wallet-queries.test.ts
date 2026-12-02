// @vitest-environment node
// AI-authored (Claude Code), feature 009.
/** T045: wallet reads, and the booking fields that say how a booking was paid. */
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  findBalance,
  findBooking,
  findHourPrice,
  findLatestTopup,
  findTopupById,
  findTopupByStoragePath,
  listPendingTopups,
  listWalletEntries,
} from '@/lib/db/queries';
import { STUDIO_ID } from '../../helpers/booking-db';
import { createAppDb, futureHours, reserve, type AppDb } from '../../helpers/app-db';
import { addMoney, approveTopup, call, pay, requestTopup } from '../../helpers/wallet-db';

vi.mock('@/lib/supabase/server', async () => (await import('../../helpers/app-db')).supabaseServerMock);

let app: AppDb;

beforeAll(async () => {
  app = await createAppDb();
}, 60_000);
beforeEach(() => app.fake.reset());

const ISO = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/;

describe('queries: the price and the balance', () => {
  it('reads the hourly price of a studio', async () => {
    expect(await findHourPrice(STUDIO_ID)).toBe(200);
    expect(await findHourPrice('00000000-0000-0000-0000-0000000000ff')).toBeNull();
    expect(await findHourPrice('not-a-uuid')).toBeNull();
  });

  it('is zero for a customer who never added money', async () => {
    expect(await findBalance('user_a')).toBe(0);
  });

  it('is the customer’s own', async () => {
    await addMoney(app, 'user_a', 700);
    await addMoney(app, 'user_b', 50);
    expect(await findBalance('user_a')).toBe(700);
  });

  // A failed read must never look like an empty wallet.
  it.each([
    ['select:wallets', () => findBalance('user_a')],
    ['select:wallet_entries', () => listWalletEntries('user_a')],
    ['select:wallet_topups', () => findLatestTopup('user_a')],
    ['select:wallet_topups', () => listPendingTopups()],
    ['select:studios', () => findHourPrice(STUDIO_ID)],
  ])('throws when %s fails', async (operation, read) => {
    app.fake.failNext(operation);
    await expect(read()).rejects.toThrow(/\[db\]/);
  });
});

describe('queries: the history', () => {
  it('lists only the customer’s entries, newest first, with every page', async () => {
    await addMoney(app, 'user_a', 1000);
    await addMoney(app, 'user_b', 10);
    const paid = await pay(app, 'user_a', futureHours());
    await call(app, 'booking_cancel_balance', {
      p_booking_id: paid.booking_id, p_customer_id: 'user_a', p_accepted_return: 400, p_reason: null,
    });
    app.fake.settings.maxRows = 2;

    const entries = await listWalletEntries('user_a');

    expect(entries.map((e) => [e.type, e.amount_egp, e.balance_after_egp])).toEqual([
      ['cancellation_return', 400, 1000],
      ['booking_payment', -400, 600],
      ['top_up', 1000, 1000],
    ]);
    expect(entries[1]).toMatchObject({ booking_id: paid.booking_id, topup_id: null, actor_type: 'customer' });
    expect(entries[0]!.created_at).toMatch(ISO);
    expect(entries[0]).not.toHaveProperty('request_id');
  });
});

describe('queries: top-up requests', () => {
  it('returns the newest request of a customer, or null', async () => {
    expect(await findLatestTopup('user_a')).toBeNull();
    const old = await requestTopup(app, 'user_a');
    await approveTopup(app, old.topup_id, 100);
    const next = await requestTopup(app, 'user_a', { p_declared_amount: 55 });

    expect(await findLatestTopup('user_a')).toMatchObject({
      id: next.topup_id, status: 'pending', declared_amount_egp: 55, decided_at: null,
    });
  });

  it('queues the waiting requests, oldest first', async () => {
    const a = await requestTopup(app, 'user_a');
    // The test database's clock can give two requests the same time, and a tie is
    // ordered by random id. Let the clock move.
    await new Promise((resolve) => setTimeout(resolve, 10));
    const b = await requestTopup(app, 'user_b');
    const done = await requestTopup(app, 'user_c');
    await approveTopup(app, done.topup_id, 100);
    app.fake.settings.maxRows = 1;

    const queue = await listPendingTopups();

    expect(queue.map((t) => t.id)).toEqual([a.topup_id, b.topup_id]);
    expect(queue[0]!.created_at).toMatch(ISO);
  });

  it('finds one by its id or by its receipt', async () => {
    const created = await requestTopup(app, 'user_a', { p_storage_path: 'topups/a/r.png' });
    await approveTopup(app, created.topup_id, 100, 'R-1');

    expect(await findTopupById(created.topup_id)).toMatchObject({
      customer_id: 'user_a', status: 'approved', received_amount_egp: 100, transfer_reference: 'R-1',
      decided_at: expect.stringMatching(ISO),
    });
    expect((await findTopupByStoragePath('topups/a/r.png'))?.id).toBe(created.topup_id);
    expect(await findTopupByStoragePath('topups/none.png')).toBeNull();
    expect(await findTopupById('not-a-uuid')).toBeNull();
  });
});

describe('queries: how a booking was paid', () => {
  it('reads a receipt booking', async () => {
    const created = await reserve(app, 'user_a');
    expect(await findBooking(created.booking_id)).toMatchObject({
      payment_method: 'receipt', hour_price_egp: null, total_paid_egp: null, returned_egp: null, kept_egp: null,
    });
  });

  it('reads a balance booking', async () => {
    await addMoney(app, 'user_a', 400);
    const paid = await pay(app, 'user_a', futureHours());
    expect(await findBooking(paid.booking_id)).toMatchObject({
      payment_method: 'balance', hour_price_egp: 200, total_paid_egp: 400, deposit_amount_egp: 100,
    });
  });
});
