// @vitest-environment node
// AI-authored (Claude Code), feature 009.
/** T053: only an admin turns a request into money, once (User Story 2). */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { approveTopUp, getTopUpQueue, rejectTopUp } from '@/lib/admin/top-ups';
import { createProofLink } from '@/lib/admin/proof-link';
import { GET } from '@/app/api/admin/top-ups/[topupId]/receipt/route';
import { queueTopUpNotification } from '@/lib/email/notify-wallet';
import { createAppDb, type AppDb } from '../../helpers/app-db';
import { balanceOf, call, ledgerProblems, moneySnapshot, requestTopup } from '../../helpers/wallet-db';

const person = vi.hoisted(() => ({ userId: null as string | null, role: undefined as string | undefined }));

vi.mock('@/lib/supabase/server', async () => (await import('../../helpers/app-db')).supabaseServerMock);
vi.mock('@/lib/auth/session', () => ({
  auth: async () => ({ userId: person.userId, sessionClaims: { metadata: { role: person.role } } }),
  currentUser: async () => ({ publicMetadata: { role: person.role } }),
}));
vi.mock('@/lib/email/notify-wallet', () => ({ queueTopUpNotification: vi.fn() }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));

const BYTES = Buffer.from('the receipt image');
const asAdmin = () => Object.assign(person, { userId: 'admin_1', role: 'admin' });
const asCustomer = () => Object.assign(person, { userId: 'user_a', role: undefined });
const signedOut = () => Object.assign(person, { userId: null, role: undefined });

let app: AppDb;
let topUpId: string;

/** A waiting request whose receipt is really in the private bucket. */
async function waiting(customer = 'user_a', declared = 600) {
  const path = `topups/${customer}-${declared}.png`;
  await app.fake.client.storage.from('payment-proofs').upload(path, BYTES, { contentType: 'image/png' });
  return (await requestTopup(app, customer, { p_declared_amount: declared, p_storage_path: path })).topup_id;
}

const row = (id = topUpId) => app.row<Record<string, unknown>>('SELECT * FROM wallet_topups WHERE id = $1', [id]);

async function queue() {
  const result = await getTopUpQueue();
  if (!result.ok) throw new Error(result.error);
  return result.requests;
}

function open(link: string, id?: string) {
  const url = new URL(link, 'http://localhost');
  const topupId = id ?? url.pathname.split('/')[4]!;
  return GET(new Request(url), { params: Promise.resolve({ topupId }) });
}

const approve = (over: Partial<{ topUpId: string; reference: string }> = {}) =>
  approveTopUp({ topUpId, reference: 'TRX-1', ...over });
const reject = (over: Partial<{ topUpId: string; reason: string }> = {}) =>
  rejectTopUp({ topUpId, reason: 'No transfer arrived', ...over });

/** An earlier approved request, so the balance is not just this approval's amount. */
async function approveTopUpFor(customer: string, amount: number, reference: string) {
  await rejectTopUp({ topUpId, reason: 'make room' });
  const earlier = await waiting(customer, amount);
  await approveTopUp({ topUpId: earlier, reference });
  topUpId = await waiting(customer, 600 + 1);
  vi.clearAllMocks();
}

/** A refusal changes nothing and tells nobody. */
async function refused(action: () => Promise<unknown>, error: string) {
  const before = await moneySnapshot(app);
  expect(await action()).toEqual({ ok: false, error });
  expect(await moneySnapshot(app)).toEqual(before);
  expect(queueTopUpNotification).not.toHaveBeenCalled();
}

beforeAll(async () => {
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'test-secret');
  app = await createAppDb();
}, 60_000);
afterAll(() => vi.unstubAllEnvs());

beforeEach(async () => {
  vi.clearAllMocks();
  vi.useRealTimers();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  await app.fake.reset();
  asAdmin();
  topUpId = await waiting();
});

describe('who may review', () => {
  it.each([
    ['a customer', asCustomer, 'NOT_AUTHORIZED'],
    ['a signed-out visitor', signedOut, 'NOT_AUTHENTICATED'],
  ] as const)('refuses %s every action', async (_who, become, error) => {
    become();
    expect(await getTopUpQueue()).toEqual({ ok: false, error: 'NOT_AUTHORIZED' });
    await refused(() => approve(), error);
    await refused(() => reject(), error);
  });
});

describe('getTopUpQueue', () => {
  it('lists the waiting requests, oldest first, with a receipt link and no storage path', async () => {
    const second = await waiting('user_b', 250);

    const requests = await queue();

    expect(requests.map((r) => r.id)).toEqual([topUpId, second]);
    expect(requests[0]).toEqual({
      id: topUpId, customerId: 'user_a', customerName: 'Test Customer', customerEmail: 'customer@example.com',
      declaredAmountEgp: 600, createdAtUtc: expect.any(String),
      receiptUrl: expect.stringMatching(new RegExp(`^/api/admin/top-ups/${topUpId}/receipt\\?expires=\\d+&signature=[0-9a-f]{64}$`)),
    });
    expect(JSON.stringify(requests)).not.toContain('topups/');
  });

  it('leaves out decided requests', async () => {
    await reject();
    expect(await queue()).toEqual([]);
  });

  it('fails when the queue cannot be read', async () => {
    app.fake.failNext('select:wallet_topups');
    expect(await getTopUpQueue()).toEqual({ ok: false, error: 'INTERNAL' });
  });
});

describe('the receipt link', () => {
  const link = async () => (await queue())[0]!.receiptUrl;

  it('gives the admin the private file, never cached', async () => {
    const response = await open(await link());

    expect(response.status).toBe(200);
    expect(Buffer.from(await response.arrayBuffer())).toEqual(BYTES);
    expect(response.headers.get('content-type')).toBe('image/png');
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
    expect(response.headers.get('content-security-policy')).toBe("default-src 'none'");
  });

  it('refuses a customer and a signed-out visitor, even with a real link', async () => {
    const url = await link();
    asCustomer();
    expect((await open(url)).status).toBe(403);
    signedOut();
    expect((await open(url)).status).toBe(401);
  });

  it('refuses a changed signature, and a link moved to another request', async () => {
    const url = await link();
    const other = await waiting('user_b', 250);
    expect((await open(url.replace(/.$/, (c) => (c === '0' ? '1' : '0')))).status).toBe(403);
    expect((await open(url, other)).status).toBe(403);
    expect((await open(url.split('?')[0]!)).status).toBe(403);
  });

  it('stops working after 15 minutes', async () => {
    const url = await link();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.now() + 16 * 60_000);
    expect((await open(url)).status).toBe(403);
  });

  it('does not accept a signature made for a booking receipt', async () => {
    const query = createProofLink(topUpId).split('?')[1]!;
    expect((await open(`/api/admin/top-ups/${topUpId}/receipt?${query}`)).status).toBe(403);
  });

  it('answers 404 for a malformed id', async () => {
    expect((await open(await link(), '../../etc')).status).toBe(404);
  });

  it('answers 500, not 404, when the database cannot be read', async () => {
    const url = await link();
    app.fake.failNext('select:wallet_topups');
    expect((await open(url)).status).toBe(500);
  });
});

describe('approveTopUp', () => {
  it('adds the amount on the request, with only the reference from the admin', async () => {
    expect(await approve({ reference: ' trx-9 ' })).toEqual({ ok: true, balanceEgp: 600 });

    expect(await balanceOf(app, 'user_a')).toBe(600);
    expect(await row()).toMatchObject({
      status: 'approved', declared_amount_egp: 600, received_amount_egp: 600,
      transfer_reference: 'trx-9', decided_by: 'admin_1',
    });
    expect(queueTopUpNotification).toHaveBeenCalledExactlyOnceWith(topUpId, 'customer_topup_approved');
    expect(await ledgerProblems(app)).toEqual([]);
  });

  // An action can be called by hand: no amount from the browser may reach the balance.
  it('ignores an amount sent by the caller', async () => {
    const forged = { topUpId, reference: 'TRX-1', receivedAmount: '999999' };
    expect(await approveTopUp(forged)).toEqual({ ok: true, balanceEgp: 600 });
    expect(await balanceOf(app, 'user_a')).toBe(600);
  });

  it('adds nothing when the request cannot be read', async () => {
    app.fake.failNext('select:wallet_topups');
    await refused(() => approve(), 'INTERNAL');
    expect(app.fake.calls).not.toContain('rpc:wallet_topup_approve');
  });

  it.each(['', '   ', '‏'])('refuses the reference %j', async (reference) => {
    await refused(() => approve({ reference }), 'REFERENCE_REQUIRED');
  });

  it('refuses a reference already used for money', async () => {
    await approve({ reference: 'TRX-1' });
    vi.clearAllMocks();
    const other = await waiting('user_b', 250);
    await refused(() => approve({ topUpId: other, reference: 'trx-1' }), 'REFERENCE_USED');
  });

  it('decides a request once', async () => {
    await approve();
    vi.clearAllMocks();
    await refused(() => approve({ reference: 'TRX-2' }), 'ALREADY_DECIDED');
    await refused(() => reject(), 'ALREADY_DECIDED');
    expect(await balanceOf(app, 'user_a')).toBe(600);
  });

  it.each(['not-a-uuid', '00000000-0000-0000-0000-0000000000ff'])('refuses the unknown request %s', async (id) => {
    await refused(() => approve({ topUpId: id }), 'NOT_FOUND');
  });

  it('keeps the approval when the email fails', async () => {
    vi.mocked(queueTopUpNotification).mockRejectedValueOnce(new Error('mail down'));
    expect(await approve()).toEqual({ ok: true, balanceEgp: 600 });
    expect(await balanceOf(app, 'user_a')).toBe(600);
  });

  // Otherwise the money is added and the customer is never told.
  it('finds the approval when only the answer was lost, and tells the customer', async () => {
    await approveTopUpFor('user_a', 300, 'EARLIER');
    app.fake.failNext('rpc:wallet_topup_approve', { after: true });

    // 300 from before, and the 601 on this request.
    expect(await approve()).toEqual({ ok: true, balanceEgp: 901 });

    expect(queueTopUpNotification).toHaveBeenCalledExactlyOnceWith(topUpId, 'customer_topup_approved');
    expect(await approve()).toEqual({ ok: false, error: 'ALREADY_DECIDED' });
    expect(await balanceOf(app, 'user_a')).toBe(901);
  });

  it('says it does not know when nothing was saved', async () => {
    app.fake.failNext('rpc:wallet_topup_approve');

    expect(await approve()).toEqual({ ok: false, error: 'INTERNAL' });

    expect(await row()).toMatchObject({ status: 'pending' });
    expect(queueTopUpNotification).not.toHaveBeenCalled();
  });

  it('says it does not know when it cannot check, and a retry cannot add twice', async () => {
    app.fake.failNext('rpc:wallet_topup_approve', { after: true });
    // The first read gets the amount; the one that fails is the check afterwards.
    app.fake.failNext('select:wallet_topups', { skip: 1 });

    expect(await approve()).toEqual({ ok: false, error: 'INTERNAL' });
    expect(queueTopUpNotification).not.toHaveBeenCalled();
    expect(await approve()).toEqual({ ok: false, error: 'ALREADY_DECIDED' });
    expect(await balanceOf(app, 'user_a')).toBe(600);
  });

  // A decision saved earlier that differs in any one way is not this one.
  it.each([
    ['another admin', 'admin_2', 600, 'TRX-1'],
    ['another amount', 'admin_1', 400, 'TRX-1'],
    ['another reference', 'admin_1', 600, 'TRX-2'],
  ])('does not claim an approval with %s', async (_what, adminId, amount, reference) => {
    await call(app, 'wallet_topup_approve', {
      p_topup_id: topUpId, p_admin_id: adminId, p_received_amount: amount, p_reference: reference,
    });
    app.fake.failNext('rpc:wallet_topup_approve');

    expect(await approve()).toEqual({ ok: false, error: 'INTERNAL' });
    expect(queueTopUpNotification).not.toHaveBeenCalled();
  });
});

describe('rejectTopUp', () => {
  it('saves the reason, adds nothing and tells the customer', async () => {
    expect(await reject({ reason: '  No transfer arrived \n' })).toEqual({ ok: true });

    expect(await row()).toMatchObject({
      status: 'rejected', rejection_reason: 'No transfer arrived', decided_by: 'admin_1',
    });
    expect(await balanceOf(app, 'user_a')).toBe(0);
    expect(queueTopUpNotification).toHaveBeenCalledExactlyOnceWith(topUpId, 'customer_topup_rejected');
  });

  it.each(['', '  \n '])('refuses the reason %j', async (reason) => {
    await refused(() => reject({ reason }), 'REASON_REQUIRED');
  });

  it('refuses an unknown request', async () => {
    await refused(() => reject({ topUpId: 'nope' }), 'NOT_FOUND');
  });

  it('keeps the rejection when the email fails', async () => {
    vi.mocked(queueTopUpNotification).mockRejectedValueOnce(new Error('mail down'));
    expect(await reject()).toEqual({ ok: true });
  });

  it('finds the rejection when only the answer was lost, and tells the customer', async () => {
    app.fake.failNext('rpc:wallet_topup_reject', { after: true });

    expect(await reject()).toEqual({ ok: true });

    expect(queueTopUpNotification).toHaveBeenCalledExactlyOnceWith(topUpId, 'customer_topup_rejected');
  });

  it.each([
    ['another admin', 'admin_2', 'No transfer arrived'],
    ['another reason', 'admin_1', 'Other reason'],
  ])('does not claim a rejection with %s', async (_what, adminId, reason) => {
    await call(app, 'wallet_topup_reject', { p_topup_id: topUpId, p_admin_id: adminId, p_reason: reason });
    app.fake.failNext('rpc:wallet_topup_reject');

    expect(await reject()).toEqual({ ok: false, error: 'INTERNAL' });
    expect(queueTopUpNotification).not.toHaveBeenCalled();
  });
});
