// AI-authored (Claude Code), feature 009.
/**
 * The pairs of operations that had no race test (specs/009-customer-wallet-balance/
 * concurrency-edge-cases.md). Real connections with the application's rights. After
 * every test the data must break no rule.
 */
import { randomUUID } from 'crypto';
import type { Client } from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createArgs, futureHours, RESET_SQL, STUDIO_ID } from '../helpers/booking-db';
import { dataProblems } from '../helpers/db-invariants';
import { startPgServer, type PgServer } from '../helpers/pg-server';
import { payArgs, payBackArgs, topupArgs, type WalletData } from '../helpers/wallet-db';

const ROUNDS = 25;

let server: PgServer;
let owner: Client;
let gate: Client;
let first: Client;
let second: Client;

beforeAll(async () => {
  server = await startPgServer();
  owner = await server.connect();
  gate = await server.connect();
  first = await server.connect();
  second = await server.connect();
  await first.query('SET ROLE service_role');
  await second.query('SET ROLE service_role');
});

afterAll(async () => {
  await server?.stop();
});

const noProblems = async () => expect(await dataProblems((sql) => owner.query(sql))).toEqual([]);

beforeEach(async () => {
  await owner.query(RESET_SQL);
});
afterEach(noProblems);

type Answer = WalletData & Record<string, string & number>;

async function call(client: Client, name: string, args: Record<string, unknown> = {}) {
  const keys = Object.keys(args);
  const list = keys.map((key, i) => `${key} => $${i + 1}`).join(', ');
  const result = await client.query<{ result: Answer }>(
    `SELECT ${name}(${list}) AS result`,
    keys.map((key) => args[key]),
  );
  return result.rows[0]!.result;
}

const reserve = (client: Client, customer: string, hours: string[]) =>
  call(client, 'booking_create', createArgs(customer, hours));
const pay = (client: Client, customer: string, hours: string[], over: Record<string, unknown> = {}) =>
  call(client, 'booking_pay_with_balance', payArgs(customer, hours, over));
const upload = (client: Client, bookingId: string, customer = 'user_a') =>
  call(client, 'booking_submit_proof', {
    p_booking_id: bookingId, p_customer_id: customer, p_storage_path: `${bookingId}/${randomUUID()}.png`,
    p_file_name: 'r.png', p_mime_type: 'image/png', p_file_size: 10,
  });
const confirm = (client: Client, bookingId: string, proofId: string, admin = 'admin_1') =>
  call(client, 'booking_confirm', { p_booking_id: bookingId, p_admin_id: admin, p_proof_id: proofId });
const reject = (client: Client, bookingId: string, proofId: string, admin = 'admin_1') =>
  call(client, 'booking_reject', {
    p_booking_id: bookingId, p_admin_id: admin, p_proof_id: proofId, p_reason: 'unclear',
  });
const cancelReceipt = (client: Client, bookingId: string) =>
  call(client, 'booking_cancel', {
    p_booking_id: bookingId, p_customer_id: 'user_a', p_accepted_outcome: 'refundable',
    p_destination: '01012345678', p_reason: null,
  });
const requestTopup = (client: Client, customer: string) =>
  call(client, 'wallet_topup_request', topupArgs(customer));
const approve = (client: Client, topupId: string, reference: string = randomUUID()) =>
  call(client, 'wallet_topup_approve', {
    p_topup_id: topupId, p_admin_id: 'admin_1', p_received_amount: 1000, p_reference: reference,
  });
const rejectTopup = (client: Client, topupId: string) =>
  call(client, 'wallet_topup_reject', { p_topup_id: topupId, p_admin_id: 'admin_2', p_reason: 'unclear' });

async function addMoney(customer: string) {
  const request = await requestTopup(first, customer);
  expect(await approve(first, request.topup_id!)).toMatchObject({ ok: true });
}

const number = async (sql: string) => (await owner.query<{ n: number }>(sql)).rows[0]!.n;
const statusOf = async (id: string) =>
  (await owner.query<{ status: string }>('SELECT status FROM bookings WHERE id = $1', [id])).rows[0]!.status;

/** An unpaid order whose deadline passed, and that nothing has expired yet. */
async function overdueHold(customer: string, hours: string[]) {
  const { booking_id } = await reserve(owner, customer, hours);
  await owner.query(
    `UPDATE bookings SET created_at = now() - interval '13 hours', expires_at = now() - interval '2 minutes'
     WHERE id = $1`,
    [booking_id],
  );
  return booking_id!;
}

/** Runs `a` inside an open transaction, starts `b`, waits until `b` is blocked, then commits. */
async function whileHolding<A, B>(a: () => Promise<A>, b: () => Promise<B>): Promise<[A, B]> {
  await first.query('BEGIN');
  const resultA = await a();
  const pending = b();
  await server.waitUntilBlocked(second);
  await first.query('COMMIT');
  return [resultA, await pending];
}

/** An answer, or the database error that stopped the call. */
type Outcome = Answer | { sqlState: string };
const outcome = (pending: Promise<Answer>): Promise<Outcome> =>
  pending.catch((err: { code?: string }) => ({ sqlState: err.code ?? 'unknown' }));

// ---------------------------------------------------------------------------
// Two reservations while a hold is overdue
// ---------------------------------------------------------------------------

/**
 * `gate` holds user_a's customer lock, so the first reservation stops at it. The second
 * then runs as far as it can: to its end, or (before migration 014) until it waits for
 * the first. Then the gate opens.
 */
async function crossOverOverdueHold(
  sideA: () => Promise<Answer>,
  sideB: () => Promise<Answer>,
): Promise<[Outcome, Outcome]> {
  await gate.query('BEGIN');
  await gate.query("SELECT pg_advisory_xact_lock(hashtextextended('user_a', 0))");
  const a = outcome(sideA());
  await server.waitUntilBlocked(first);
  const b = outcome(sideB());
  // The detector gives up after a while; that is not a failure here.
  await Promise.race([b, server.waitUntilBlocked(second).catch(() => {})]);
  await gate.query('COMMIT');
  return Promise.all([a, b]);
}

const ways = { instapay: reserve, balance: pay } as const;

// Gap 1 (concurrency-edge-cases.md), fixed by migration 014: a reservation expires
// overdue holds only after it has its locks, so none waits while holding a changed row.
describe('two customers booking the hours of an overdue hold', () => {
  it.each([
    ['instapay', 'instapay'],
    ['balance', 'instapay'],
    ['instapay', 'balance'],
    ['balance', 'balance'],
  ] as const)('%s against %s: both get an answer, one booking', async (wayA, wayB) => {
    await addMoney('user_a');
    await addMoney('user_b');
    await overdueHold('user_c', futureHours());

    const [a, b] = await crossOverOverdueHold(
      () => ways[wayA](first, 'user_a', futureHours()),
      () => ways[wayB](second, 'user_b', futureHours()),
    );

    // The one that did not have to wait gets the hours.
    expect(b).toMatchObject({ ok: true });
    expect(a).toMatchObject({ ok: false, error: 'SLOT_CONFLICT' });
    expect(
      await number("SELECT count(*)::int AS n FROM bookings WHERE status IN ('awaiting_payment', 'confirmed')"),
    ).toBe(1);
  });

  it.each(['instapay', 'balance'] as const)(
    '%s waiting for the studio holds no unsaved change',
    async (way) => {
      await addMoney('user_a');
      const old = await overdueHold('user_c', futureHours());
      await gate.query('BEGIN');
      await gate.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 1))', [STUDIO_ID]);
      const pending = ways[way](second, 'user_a', futureHours());
      try {
        await server.waitUntilBlocked(second);
        // NOWAIT fails at once if another transaction has changed or locked the row.
        await expect(
          owner.query('SELECT 1 FROM bookings WHERE id = $1 FOR UPDATE NOWAIT', [old]),
        ).resolves.toMatchObject({ rowCount: 1 });
      } finally {
        await gate.query('COMMIT');
        await pending;
      }
      expect(await pending).toMatchObject({ ok: true });
    },
  );

  it(`without any forced order, in ${ROUNDS} races: no database error`, async () => {
    const errors: string[] = [];
    for (let round = 0; round < ROUNDS; round++) {
      await owner.query(RESET_SQL);
      await overdueHold('user_c', futureHours());
      const results = await Promise.all([
        outcome(reserve(first, 'user_a', futureHours())),
        outcome(reserve(second, 'user_b', futureHours())),
      ]);
      for (const r of results) if ('sqlState' in r) errors.push(r.sqlState);
      expect(results.filter((r) => 'ok' in r && r.ok), `round ${round}`).toHaveLength(1);
      await noProblems();
    }
    expect(errors).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Pairs that had no race test
// ---------------------------------------------------------------------------

async function underReview(hours = futureHours()) {
  const { booking_id } = await reserve(first, 'user_a', hours);
  const { proof_id } = await upload(first, booking_id!);
  return { id: booking_id!, proof: proof_id! };
}

describe('the same step taken twice at once', () => {
  it('the same receipt uploaded twice: one is saved', async () => {
    const { booking_id } = await reserve(first, 'user_a', futureHours());
    const [a, b] = await whileHolding(() => upload(first, booking_id!), () => upload(second, booking_id!));
    expect(a.ok).toBe(true);
    expect(b).toMatchObject({ error: 'BOOKING_NOT_AWAITING_PAYMENT' });
    expect(await number('SELECT count(*)::int AS n FROM payment_proofs')).toBe(1);
  });

  it('two admins confirm: the second is told it is decided', async () => {
    const { id, proof } = await underReview();
    const [a, b] = await whileHolding(
      () => confirm(first, id, proof),
      () => confirm(second, id, proof, 'admin_2'),
    );
    expect(a.ok).toBe(true);
    expect(b).toMatchObject({ error: 'ALREADY_DECIDED' });
    expect(await number("SELECT count(*)::int AS n FROM booking_audit_logs WHERE action = 'confirmed'")).toBe(1);
  });

  it('two admins reject: one rejection is counted', async () => {
    const { id, proof } = await underReview();
    const [a, b] = await whileHolding(
      () => reject(first, id, proof),
      () => reject(second, id, proof, 'admin_2'),
    );
    expect(a.ok).toBe(true);
    expect(b).toMatchObject({ error: 'STALE_STATE' });
    expect(await number('SELECT rejection_count::int AS n FROM bookings')).toBe(1);
  });

  it('reject, then a confirm that waited: the confirm is refused', async () => {
    const { id, proof } = await underReview();
    const [a, b] = await whileHolding(
      () => reject(first, id, proof),
      () => confirm(second, id, proof, 'admin_2'),
    );
    expect(a.ok).toBe(true);
    expect(b).toMatchObject({ error: 'STALE_STATE' });
    expect(await statusOf(id)).toBe('awaiting_payment');
  });

  it('two admins record one refund: one is saved', async () => {
    const { id, proof } = await underReview(futureHours(10));
    await confirm(first, id, proof);
    const { refund_id } = await cancelReceipt(first, id);
    const record = (client: Client, admin: string) =>
      call(client, 'refund_complete', { p_refund_id: refund_id, p_admin_id: admin, p_reference: `R-${admin}` });

    const [a, b] = await whileHolding(() => record(first, 'admin_1'), () => record(second, 'admin_2'));

    expect(a.ok).toBe(true);
    expect(b).toMatchObject({ error: 'ALREADY_COMPLETED' });
    expect(
      await number("SELECT count(*)::int AS n FROM booking_audit_logs WHERE action = 'refund_completed'"),
    ).toBe(1);
  });

  it('two expiry runs: the hold is expired and logged once', async () => {
    await overdueHold('user_c', futureHours());
    const expire = async (client: Client) =>
      (await client.query<{ n: number }>('SELECT booking_expire_overdue() AS n')).rows[0]!.n;

    await first.query('BEGIN');
    expect(await expire(first)).toBe(1);
    expect(await expire(second)).toBe(0);
    await first.query('COMMIT');

    expect(await number("SELECT count(*)::int AS n FROM booking_audit_logs WHERE action = 'expired'")).toBe(1);
  });
});

describe('two admins and one top-up request', () => {
  it('approve first: the rejection is refused', async () => {
    const { topup_id } = await requestTopup(first, 'user_a');
    const [a, b] = await whileHolding(() => approve(first, topup_id!), () => rejectTopup(second, topup_id!));
    expect(a.ok).toBe(true);
    expect(b).toMatchObject({ error: 'ALREADY_DECIDED' });
    expect(await number('SELECT balance_egp AS n FROM wallets')).toBe(1000);
  });

  it('reject first: the approval adds nothing', async () => {
    const { topup_id } = await requestTopup(first, 'user_a');
    const [a, b] = await whileHolding(() => rejectTopup(first, topup_id!), () => approve(second, topup_id!));
    expect(a.ok).toBe(true);
    expect(b).toMatchObject({ error: 'ALREADY_DECIDED' });
    expect(await number('SELECT count(*)::int AS n FROM wallet_entries')).toBe(0);
  });
});

describe('one wallet touched twice at once', () => {
  async function paidBooking() {
    await addMoney('user_a');
    return (await pay(first, 'user_a', futureHours(10))).booking_id!;
  }
  const cancelPaid = (client: Client, bookingId: string) =>
    call(client, 'booking_cancel_balance', {
      p_booking_id: bookingId, p_customer_id: 'user_a', p_accepted_return: 400, p_reason: null,
    });
  const balance = () => number('SELECT balance_egp AS n FROM wallets');

  it('two cancellations of a balance booking: the one that waited is refused', async () => {
    const id = await paidBooking();
    const [a, b] = await whileHolding(() => cancelPaid(first, id), () => cancelPaid(second, id));
    expect(a.ok).toBe(true);
    expect(b).toMatchObject({ error: 'BOOKING_NOT_CONFIRMED' });
    expect(await balance()).toBe(1000);
  });

  // The cancellation locks the wallet before it frees the hours. If it did not, the
  // payment (first in the queue for the wallet) and the cancellation would deadlock.
  it('a payment for the hours queued before their cancellation: no deadlock', async () => {
    const id = await paidBooking();
    await gate.query('BEGIN');
    await gate.query("SELECT 1 FROM wallets WHERE customer_id = 'user_a' FOR UPDATE");
    const paying = outcome(pay(first, 'user_a', futureHours(10)));
    await server.waitUntilBlocked(first);
    const cancelling = outcome(cancelPaid(second, id));
    await server.waitUntilBlocked(second);
    await gate.query('COMMIT');

    expect(await paying).toMatchObject({ ok: false, error: 'SLOT_CONFLICT' });
    expect(await cancelling).toMatchObject({ ok: true });
    expect(await balance()).toBe(1000);
  });

  // The table lock stops the payment after it has locked the wallet and before it takes
  // the money. The approval does not lock the wallet itself: only the entry trigger does.
  it('a top-up approved in the middle of a payment: both are saved', async () => {
    await addMoney('user_a');
    const { topup_id } = await requestTopup(first, 'user_a');
    await gate.query('BEGIN');
    await gate.query('LOCK TABLE booking_sessions IN SHARE MODE');
    const paying = outcome(pay(first, 'user_a', futureHours()));
    await server.waitUntilBlocked(first);
    const approving = outcome(approve(second, topup_id!));
    await server.waitUntilBlocked(second);
    await gate.query('COMMIT');

    expect(await paying).toMatchObject({ ok: true });
    expect(await approving).toMatchObject({ ok: true });
    expect(await balance()).toBe(1600);
  });
});

describe('one reference or request id used by two at once', () => {
  it('one transfer reference for two pay-backs: one is recorded', async () => {
    await addMoney('user_a');
    await addMoney('user_b');
    const back = (client: Client, customer: string) =>
      call(client, 'wallet_pay_back', payBackArgs(customer, 100, { p_reference: 'OUT-1' }));

    const [a, b] = await whileHolding(() => back(first, 'user_a'), () => back(second, 'user_b'));

    expect(a.ok).toBe(true);
    expect(b).toMatchObject({ error: 'REFERENCE_USED' });
  });

  it('one payment request id for two customers: one pays', async () => {
    await addMoney('user_a');
    await addMoney('user_b');
    const id = { p_request_id: randomUUID() };

    const [a, b] = await whileHolding(
      () => pay(first, 'user_a', futureHours(5), id),
      () => pay(second, 'user_b', futureHours(6), id),
    );

    expect(a.ok).toBe(true);
    expect(b).toMatchObject({ error: 'REQUEST_ALREADY_USED' });
  });
});

describe('the hour price changed while a customer pays', () => {
  afterAll(async () => {
    await owner.query('UPDATE studios SET hour_price_egp = 200');
  });

  it('the payment that waited is refused and takes nothing', async () => {
    await addMoney('user_a');
    await gate.query('BEGIN');
    await gate.query('UPDATE studios SET hour_price_egp = 300 WHERE id = $1', [STUDIO_ID]);
    const paying = pay(second, 'user_a', futureHours());
    await server.waitUntilBlocked(second);
    await gate.query('COMMIT');

    expect(await paying).toMatchObject({ error: 'PRICE_CHANGED', total_egp: 600 });
    expect(await number('SELECT balance_egp AS n FROM wallets')).toBe(1000);
  });
});

// ---------------------------------------------------------------------------
// Taking hours that another booking holds, or is giving up
// ---------------------------------------------------------------------------

describe('a customer asking for hours while their holder changes', () => {
  it('the scheduled job is expiring the hold: the reservation waits, then gets the hours', async () => {
    await overdueHold('user_c', futureHours());
    const [expired, b] = await whileHolding(
      async () => (await first.query<{ n: number }>('SELECT booking_expire_overdue() AS n')).rows[0]!.n,
      () => reserve(second, 'user_b', futureHours()),
    );
    expect(expired).toBe(1);
    expect(b.ok).toBe(true);
  });

  it('a receipt cancellation: the reservation that waited gets the hours', async () => {
    const { id, proof } = await underReview(futureHours(10));
    await confirm(first, id, proof);

    const [a, b] = await whileHolding(
      () => cancelReceipt(first, id),
      () => reserve(second, 'user_b', futureHours(10)),
    );

    expect([a.ok, b.ok]).toEqual([true, true]);
  });

  it.each(['upload', 'confirm', 'reject'] as const)(
    'the holder keeps them through a %s: the other is refused',
    async (step) => {
      const { booking_id } = await reserve(first, 'user_a', futureHours());
      const proof = step === 'upload' ? '' : (await upload(first, booking_id!)).proof_id!;
      const change = {
        upload: () => upload(first, booking_id!),
        confirm: () => confirm(first, booking_id!, proof),
        reject: () => reject(first, booking_id!, proof),
      }[step];

      const [a, b] = await whileHolding(change, () => reserve(second, 'user_b', futureHours()));

      expect(a.ok).toBe(true);
      expect(b).toMatchObject({ error: 'SLOT_CONFLICT' });
    },
  );

  // A status change rewrites the holder's sessions, so the database checks the overlap
  // rule again while another connection is inserting over them.
  it.each(['upload', 'confirm', 'reject'] as const)(
    `a %s against ${ROUNDS * 4} reservations: no database error`,
    async (step) => {
      const errors: string[] = [];
      for (let round = 0; round < ROUNDS * 4; round++) {
        await owner.query(RESET_SQL);
        const { booking_id } = await reserve(first, 'user_a', futureHours());
        const proof = step === 'upload' ? '' : (await upload(first, booking_id!)).proof_id!;
        const change = {
          upload: () => upload(first, booking_id!),
          confirm: () => confirm(first, booking_id!, proof),
          reject: () => reject(first, booking_id!, proof),
        }[step];

        const [a, b] = await Promise.all([outcome(change()), outcome(reserve(second, 'user_b', futureHours()))]);

        for (const r of [a, b]) if ('sqlState' in r) errors.push(r.sqlState);
        await noProblems();
      }
      expect(errors).toEqual([]);
    },
    240_000,
  );
});

// ---------------------------------------------------------------------------
// An hour that starts while the request waits for a lock
// ---------------------------------------------------------------------------

/**
 * The database clock cannot be moved, so on this temporary server only, each function
 * reads its time from a table. This tests WHERE the function reads the clock, not the
 * clock itself.
 */
describe('an hour that starts while the request waits', () => {
  const originals: string[] = [];

  async function readTimeFromTable(signature: string, edits: [string, string][]) {
    const { rows } = await owner.query<{ def: string }>(
      'SELECT pg_get_functiondef($1::regprocedure) AS def',
      [signature],
    );
    let def = rows[0]!.def.replace(/\r\n/g, '\n');
    originals.push(def);
    for (const [from, to] of edits) {
      expect(def.split(from), `"${from}" in ${signature}`).toHaveLength(2);
      def = def.replace(from, to);
    }
    await owner.query(def);
  }

  beforeAll(async () => {
    await owner.query(`
      CREATE TABLE test_clock (t timestamptz NOT NULL);
      INSERT INTO test_clock VALUES (now());
      CREATE FUNCTION test_now() RETURNS timestamptz LANGUAGE sql VOLATILE AS 'SELECT t FROM public.test_clock';
      GRANT SELECT ON test_clock TO service_role;`);
    await readTimeFromTable('booking_create(uuid,text,timestamptz[],text,text,text,text)', [
      ['IF v_hour <= now() THEN', 'IF v_hour <= test_now() THEN'],
      ['v_starts[1] <= clock_timestamp()', 'v_starts[1] <= test_now()'],
    ]);
    await readTimeFromTable('booking_pay_with_balance(uuid,text,timestamptz[],text,text,text,text,integer,uuid)', [
      ['IF v_hour <= now() THEN', 'IF v_hour <= test_now() THEN'],
      ['v_now := clock_timestamp();', 'v_now := test_now();'],
    ]);
  });

  afterAll(async () => {
    for (const def of originals) await owner.query(def);
    await owner.query('DROP FUNCTION test_now(); DROP TABLE test_clock;');
  });

  const setClock = (start: string, seconds: number) =>
    owner.query('UPDATE test_clock SET t = $1::timestamptz + make_interval(secs => $2)', [start, seconds]);

  /** The request passes its first time check, waits for the studio, and the hour starts. */
  async function startsDuringTheWait(request: () => Promise<Answer>) {
    const [start] = futureHours();
    await setClock(start!, -1);
    await gate.query('BEGIN');
    await gate.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 1))', [STUDIO_ID]);
    const pending = request();
    await server.waitUntilBlocked(second);
    await setClock(start!, 1);
    await gate.query('COMMIT');
    return pending;
  }

  it('paying from the balance is refused', async () => {
    await addMoney('user_a');
    expect(await startsDuringTheWait(() => pay(second, 'user_a', futureHours()))).toMatchObject({
      error: 'SLOT_IN_PAST',
    });
  });

  // Gap 2, fixed by migration 014.
  it('an InstaPay reservation is refused too', async () => {
    expect(await startsDuringTheWait(() => reserve(second, 'user_b', futureHours()))).toMatchObject({
      error: 'SLOT_IN_PAST',
    });
    expect(await number('SELECT count(*)::int AS n FROM bookings')).toBe(0);
  });
});
