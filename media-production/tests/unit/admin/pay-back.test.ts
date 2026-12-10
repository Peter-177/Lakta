// @vitest-environment node
// AI-authored (Claude Code), feature 009.
/** T072: only an admin records money paid back, once (User Story 6). On a real database. */
import { randomUUID } from 'crypto';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { revalidatePath } from 'next/cache';
import { getCustomerBalances, getCustomerWallet, payBackBalance } from '@/lib/admin/customer-wallet';
import { getMyWallet } from '@/lib/wallet/get-my-wallet';
import { createAppDb, futureHours, type AppDb } from '../../helpers/app-db';
import {
  addMoney,
  balanceOf,
  ledgerProblems,
  moneySnapshot,
  pay,
  requestTopup,
} from '../../helpers/wallet-db';

const person = vi.hoisted(() => ({ userId: null as string | null, role: undefined as string | undefined }));

vi.mock('@/lib/supabase/server', async () => (await import('../../helpers/app-db')).supabaseServerMock);
vi.mock('@/lib/auth/session', () => ({
  auth: async () => ({ userId: person.userId, sessionClaims: { metadata: { role: person.role } } }),
  currentUser: async () => ({ publicMetadata: { role: person.role } }),
}));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));

const asAdmin = (id = 'admin_1') => Object.assign(person, { userId: id, role: 'admin' });
const asCustomer = (id = 'user_a') => Object.assign(person, { userId: id, role: undefined });
const signedOut = () => Object.assign(person, { userId: null, role: undefined });

let app: AppDb;

beforeAll(async () => {
  app = await createAppDb();
}, 60_000);

beforeEach(async () => {
  await app.fake.reset();
  vi.mocked(revalidatePath).mockReset();
  await addMoney(app, 'user_a', 700);
  asAdmin();
});

const ID = '11111111-1111-4111-8111-111111111111';

const form = (over: Partial<Parameters<typeof payBackBalance>[0]> = {}) => ({
  customerId: 'user_a',
  amount: '500',
  reference: 'OUT-1',
  reason: 'The customer asked for the money',
  requestId: ID,
  ...over,
});

const paidBack = () =>
  app.db
    .query<{ amount_egp: number; transfer_reference: string; reason: string; actor_id: string }>(
      `SELECT amount_egp, transfer_reference, reason, actor_id FROM wallet_entries WHERE type = 'pay_back'`,
    )
    .then((r) => r.rows);

/** A refusal changes nothing. */
async function refused(over: Parameters<typeof form>[0], error: string, extra: object = {}) {
  const before = await moneySnapshot(app);
  expect(await payBackBalance(form(over))).toEqual({ ok: false, error, ...extra });
  expect(await moneySnapshot(app)).toEqual(before);
}

describe('recording money paid back', () => {
  it('lowers the balance and writes one entry, by this admin', async () => {
    expect(await payBackBalance(form())).toEqual({ ok: true, balanceEgp: 200 });

    expect(await balanceOf(app, 'user_a')).toBe(200);
    expect(await paidBack()).toEqual([
      { amount_egp: -500, transfer_reference: 'OUT-1', reason: 'The customer asked for the money', actor_id: 'admin_1' },
    ]);
    expect(await ledgerProblems(app)).toEqual([]);
    for (const path of ['/[locale]/admin/wallets/[customerId]', '/[locale]/admin/top-ups', '/[locale]/wallet']) {
      expect(revalidatePath).toHaveBeenCalledWith(path, 'page');
    }
  });

  // Quickstart 10 and 11.
  it('refuses more than the balance, then returns all of it', async () => {
    await refused({ amount: '800' }, 'INSUFFICIENT_BALANCE', { balanceEgp: 700 });

    expect(await payBackBalance(form({ amount: '700' }))).toEqual({ ok: true, balanceEgp: 0 });
    expect(await balanceOf(app, 'user_a')).toBe(0);
    expect(await paidBack()).toHaveLength(1);
  });

  it('accepts an amount typed in Arabic digits, and trims the texts', async () => {
    expect(await payBackBalance(form({ amount: '٥٠٠', reference: '  OUT-1  ', reason: '  asked  ' }))).toEqual({
      ok: true,
      balanceEgp: 200,
    });
    expect(await paidBack()).toMatchObject([{ transfer_reference: 'OUT-1', reason: 'asked' }]);
  });

  it('keeps only the first 500 characters of a reason', async () => {
    await payBackBalance(form({ reason: 'a'.repeat(600) }));
    expect((await paidBack())[0]!.reason).toHaveLength(500);
  });

  // It only returns money the customer sent, so closing the wallet must not trap it.
  it('works while the wallet is closed', async () => {
    vi.stubEnv('WALLET_ENABLED', '');
    expect(await payBackBalance(form())).toMatchObject({ ok: true });
    vi.unstubAllEnvs();
  });

  it.each([
    ['a signed-in customer, also for their own money', asCustomer, 'NOT_AUTHORIZED'],
    ['a visitor', signedOut, 'NOT_AUTHENTICATED'],
  ] as const)('is refused for %s', async (_, as, error) => {
    as();
    await refused({}, error);
    expect(app.fake.calls).not.toContain('rpc:wallet_pay_back');
  });

  it.each([
    [{ amount: '' }, 'INVALID_AMOUNT'],
    [{ amount: '0' }, 'INVALID_AMOUNT'],
    [{ amount: '-5' }, 'INVALID_AMOUNT'],
    [{ amount: '1.5' }, 'INVALID_AMOUNT'],
    [{ amount: 500 as unknown as string }, 'INVALID_AMOUNT'],
    [{ reference: '   ' }, 'REFERENCE_REQUIRED'],
    [{ reason: '   ' }, 'REASON_REQUIRED'],
    [{ requestId: 'not-an-id' }, 'INVALID_REQUEST'],
    [{ customerId: '' }, 'INVALID_REQUEST'],
    [{ customerId: 'two words' }, 'INVALID_REQUEST'],
  ] as const)('refuses %o', async (over, error) => {
    await refused(over, error);
  });

  // Only invisible direction marks: the database cleans them away and finds nothing.
  it('refuses a reference with nothing readable in it', async () => {
    await refused({ reference: '‏‎' }, 'REFERENCE_REQUIRED');
  });

  it('refuses a reference already used for a payment back, in any letter case', async () => {
    await payBackBalance(form({ amount: '100' }));
    await refused({ amount: '100', reference: ' out-1 ', requestId: randomUUID() }, 'REFERENCE_USED');
  });

  it('answers a repeated request with the first result, and pays once', async () => {
    const results = await Promise.all([payBackBalance(form()), payBackBalance(form())]);
    results.push(await payBackBalance(form()));

    expect(results).toEqual(Array(3).fill({ ok: true, balanceEgp: 200 }));
    expect(await paidBack()).toHaveLength(1);
  });

  it('refuses the same request id with another amount', async () => {
    await payBackBalance(form({ amount: '100' }));
    await refused({ amount: '200' }, 'REQUEST_ALREADY_USED');
  });
});

describe('a lost answer while paying back', () => {
  it('finds the saved entry and reports it', async () => {
    app.fake.failNext('rpc:wallet_pay_back', { after: true });
    expect(await payBackBalance(form())).toEqual({ ok: true, balanceEgp: 200 });
    expect(await paidBack()).toHaveLength(1);
    expect(revalidatePath).toHaveBeenCalledWith('/[locale]/wallet', 'page');
  });

  it('recognises a reference typed with Arabic digits', async () => {
    await payBackBalance(form({ reference: 'OUT-1' }));
    app.fake.failNext('rpc:wallet_pay_back');
    expect(await payBackBalance(form({ reference: 'out-١' }))).toEqual({ ok: true, balanceEgp: 200 });
  });

  it('stays unknown when nothing was saved', async () => {
    app.fake.failNext('rpc:wallet_pay_back');
    await refused({}, 'INTERNAL');
  });

  it('stays unknown when the entry cannot be read', async () => {
    app.fake.failNext('rpc:wallet_pay_back', { after: true });
    app.fake.failNext('select:wallet_entries');
    expect(await payBackBalance(form())).toEqual({ ok: false, error: 'INTERNAL' });
  });

  it.each([
    ['another amount', { amount: '100' }],
    ['another reference', { reference: 'OUT-2' }],
    ['another customer', { customerId: 'user_b' }],
  ])('does not claim an entry with %s', async (_, over) => {
    await payBackBalance(form());
    app.fake.failNext('rpc:wallet_pay_back');
    expect(await payBackBalance(form(over))).toEqual({ ok: false, error: 'INTERNAL' });
  });

  it('does not claim an entry another admin recorded', async () => {
    await payBackBalance(form());
    asAdmin('admin_2');
    app.fake.failNext('rpc:wallet_pay_back');
    expect(await payBackBalance(form())).toEqual({ ok: false, error: 'INTERNAL' });
  });
});

// US6 scenario 1: the customer sees the entry.
describe('what the customer sees afterwards', () => {
  it('the entry and its reason, without the transfer reference', async () => {
    await payBackBalance(form({ reason: 'You asked for it back' }));
    asCustomer();
    const mine = await getMyWallet();
    expect(mine).toMatchObject({
      ok: true,
      balanceEgp: 200,
      history: [{ type: 'pay_back', amountEgp: -500, balanceAfterEgp: 200, reason: 'You asked for it back' }, { type: 'top_up' }],
    });
    expect(JSON.stringify(mine)).not.toMatch(/OUT-1|admin_1/);
  });
});

describe('one customer’s balance for the admin', () => {
  it('gives the name, the balance and the whole history with its references', async () => {
    const bookingId = (await pay(app, 'user_a', futureHours(5, 4, 2))).booking_id;
    await payBackBalance(form({ amount: '100' }));
    asAdmin('admin_2');

    const result = await getCustomerWallet('user_a');
    if (!result.ok || !result.wallet) throw new Error('no wallet');
    expect(result.wallet).toMatchObject({
      customerId: 'user_a',
      customerName: 'Test Customer',
      customerEmail: 'customer@example.com',
      balanceEgp: 200,
    });
    const [back, payment, topUp] = result.wallet.history;
    expect(back).toMatchObject({
      type: 'pay_back',
      amountEgp: -100,
      balanceAfterEgp: 200,
      transferReference: 'OUT-1',
      reason: 'The customer asked for the money',
      recordedBy: { adminId: 'admin_1', isMe: false },
    });
    expect(payment).toMatchObject({
      type: 'booking_payment',
      booking: { id: bookingId, referenceCode: expect.stringMatching(/^LK-/) },
      recordedBy: null,
    });
    expect(topUp).toMatchObject({ type: 'top_up', recordedBy: { adminId: 'admin_1', isMe: false } });
    expect(result.wallet.history).toHaveLength(3);
  });

  it('shows a customer whose first request is waiting, with nothing in the balance', async () => {
    await requestTopup(app, 'user_w');
    expect(await getCustomerWallet('user_w')).toMatchObject({
      ok: true,
      wallet: { balanceEgp: 0, history: [], customerName: 'Test Customer' },
    });
  });

  // A mistyped address must not look like a real customer with an empty balance.
  it.each(['user_nobody', '', 'two words'])('has nothing for %o', async (id) => {
    expect(await getCustomerWallet(id)).toEqual({ ok: true, wallet: null });
  });

  it('is not shown to a customer or a visitor, and nothing is read for them', async () => {
    for (const as of [() => asCustomer(), signedOut]) {
      as();
      app.fake.calls.length = 0;
      expect(await getCustomerWallet('user_a')).toEqual({ ok: false, error: 'NOT_AUTHORIZED' });
      expect(app.fake.calls).toEqual([]);
    }
  });

  it.each(['select:wallet_entries', 'select:wallet_topups'])('is an error when %s fails', async (operation) => {
    app.fake.failNext(operation);
    expect(await getCustomerWallet('user_a')).toEqual({ ok: false, error: 'INTERNAL' });
  });
});

describe('the customers who have money', () => {
  it('lists each with their name and balance, largest first, and nobody with nothing', async () => {
    await addMoney(app, 'user_b', 900);
    await requestTopup(app, 'user_w');
    await addMoney(app, 'user_c', 100);
    asAdmin();
    await payBackBalance(form({ customerId: 'user_c', amount: '100' }));

    expect(await getCustomerBalances()).toEqual({
      ok: true,
      customers: [
        { customerId: 'user_b', name: 'Test Customer', email: 'customer@example.com', balanceEgp: 900 },
        { customerId: 'user_a', name: 'Test Customer', email: 'customer@example.com', balanceEgp: 700 },
      ],
    });
  });

  it('takes the name from the latest approved request', async () => {
    await new Promise((resolve) => setTimeout(resolve, 10));
    const later = await requestTopup(app, 'user_a', { p_customer_name: 'New Name', p_declared_amount: 50 });
    await app.db.query(
      `UPDATE wallet_topups SET status = 'approved', received_amount_egp = 50, transfer_reference = 'IN-9',
         decided_by = 'admin_1', decided_at = now() WHERE id = $1`,
      [later.topup_id],
    );
    expect(await getCustomerBalances()).toMatchObject({ customers: [{ name: 'New Name' }] });
  });

  it('reads every page', async () => {
    await addMoney(app, 'user_b', 900);
    await addMoney(app, 'user_c', 100);
    app.fake.settings.maxRows = 2;
    const result = await getCustomerBalances();
    if (!result.ok) throw new Error(result.error);
    expect(result.customers.map((c) => [c.customerId, c.name])).toEqual([
      ['user_b', 'Test Customer'],
      ['user_a', 'Test Customer'],
      ['user_c', 'Test Customer'],
    ]);
  });

  it('is for admins only', async () => {
    asCustomer();
    expect(await getCustomerBalances()).toEqual({ ok: false, error: 'NOT_AUTHORIZED' });
  });

  it.each(['select:wallets', 'select:wallet_topups'])('is an error when %s fails', async (operation) => {
    app.fake.failNext(operation);
    expect(await getCustomerBalances()).toEqual({ ok: false, error: 'INTERNAL' });
  });
});
