// AI-authored (Claude Code), feature 009.
/** Real races between database connections (SC-001, 009 SC-003). */
import type { Client } from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createArgs, futureHours, RESET_SQL, type RpcData } from '../helpers/booking-db';
import { dataProblems } from '../helpers/db-invariants';
import { startPgServer, type PgServer } from '../helpers/pg-server';

const ROUNDS = 25;

let server: PgServer;
let first: Client;
let second: Client;

beforeAll(async () => {
  server = await startPgServer();
  first = await server.connect();
  second = await server.connect();
});

afterAll(async () => {
  await server?.stop();
});

const reset = () => first.query(RESET_SQL);

beforeEach(async () => {
  await reset();
});
afterEach(async () => {
  expect(await dataProblems((sql) => first.query(sql))).toEqual([]);
});

async function call<T = RpcData>(client: Client, name: string, args: Record<string, unknown> = {}) {
  const keys = Object.keys(args);
  const list = keys.map((key, i) => `${key} => $${i + 1}`).join(', ');
  const result = await client.query<{ result: T }>(
    `SELECT ${name}(${list}) AS result`,
    keys.map((key) => args[key]),
  );
  return result.rows[0]!.result;
}

const reserve = (client: Client, customer: string, hours: string[]) =>
  call<RpcData & { booking_id: string }>(client, 'booking_create', createArgs(customer, hours));

/** Runs `a` inside an open transaction, starts `b`, waits until `b` is blocked, then commits. */
async function whileHolding<A, B>(a: () => Promise<A>, b: () => Promise<B>): Promise<[A, B]> {
  await first.query('BEGIN');
  const resultA = await a();
  const pending = b();
  await server.waitUntilBlocked(second);
  await first.query('COMMIT');
  return [resultA, await pending];
}

const count = async (sql: string) => (await first.query<{ n: number }>(sql)).rows[0]!.n;

/** Pairs of active sessions that overlap. Must always be zero. */
const overlaps = () =>
  count(`SELECT count(*)::int AS n FROM booking_sessions a JOIN booking_sessions b
         ON a.id < b.id AND a.studio_id = b.studio_id AND a.is_active AND b.is_active
         AND a.start_utc < b.end_utc AND b.start_utc < a.end_utc`);

describe('two customers and the same time', () => {
  it('makes the second wait for the first, then refuses it', async () => {
    const [a, b] = await whileHolding(
      () => reserve(first, 'user_a', futureHours(5, 4, 3)),
      () => reserve(second, 'user_b', futureHours(5, 6, 2)),
    );

    expect(a.ok).toBe(true);
    expect(b).toMatchObject({ ok: false, error: 'SLOT_CONFLICT' });
    expect(await count('SELECT count(*)::int AS n FROM bookings')).toBe(1);
  });

  it(`never double books in ${ROUNDS} free-running races`, async () => {
    for (let round = 0; round < ROUNDS; round++) {
      await reset();
      // Each order holds two sessions; they clash on one of them, in changing places.
      const shift = round % 3;
      const [a, b] = await Promise.all([
        reserve(first, 'user_a', [...futureHours(5, 0, 2), ...futureHours(5, 10, 2)]),
        reserve(second, 'user_b', [...futureHours(5, 10 + shift - 1, 2), ...futureHours(5, 15, 2)]),
      ]);

      expect([a.ok, b.ok].filter(Boolean), `round ${round}`).toHaveLength(1);
      expect([a, b].find((r) => !r.ok)).toMatchObject({ error: 'SLOT_CONFLICT' });
      expect(await overlaps()).toBe(0);
    }
  });

  it('keeps the overlap rule even for rows written without the function', async () => {
    const a = await reserve(first, 'user_a', futureHours(5, 2, 2));
    const b = await reserve(first, 'user_b', futureHours(5, 8, 2));
    const [from] = futureHours(5, 14, 1);
    const insert = (client: Client, bookingId: string) =>
      client.query(
        `INSERT INTO booking_sessions (booking_id, studio_id, start_utc, end_utc)
         SELECT id, studio_id, $2, $2::timestamptz + interval '2 hours' FROM bookings WHERE id = $1`,
        [bookingId, from],
      );

    await expect(
      whileHolding(
        () => insert(first, a.booking_id),
        () => insert(second, b.booking_id),
      ),
    ).rejects.toThrow(/exclusion constraint/);
    expect(await overlaps()).toBe(0);
  });
});

describe('one customer twice at once', () => {
  it('allows a single unpaid order', async () => {
    const [a, b] = await whileHolding(
      () => reserve(first, 'user_a', futureHours(5, 1)),
      () => reserve(second, 'user_a', futureHours(5, 8)),
    );

    expect(a.ok).toBe(true);
    expect(b).toMatchObject({ error: 'EXISTING_PENDING_BOOKING', existing_booking_id: a.booking_id });
  });
});

// T077 H1: both states of the first order refuse, so the timing cannot open a gap.
describe('a new order while the first one is getting its receipt', () => {
  const upload = (client: Client, id: string) =>
    call(client, 'booking_submit_proof', {
      p_booking_id: id, p_customer_id: 'user_a', p_storage_path: `${id}/r.png`,
      p_file_name: 'r.png', p_mime_type: 'image/png', p_file_size: 10,
    });

  it('is refused while the upload is not saved yet, and after it', async () => {
    const { booking_id } = await reserve(first, 'user_a', futureHours(5, 1));

    await first.query('BEGIN');
    expect((await upload(first, booking_id)).ok).toBe(true);
    // The second connection still sees the order as waiting for payment.
    expect(await reserve(second, 'user_a', futureHours(5, 8))).toMatchObject({
      error: 'EXISTING_PENDING_BOOKING', existing_booking_id: booking_id,
    });
    await first.query('COMMIT');

    expect(await reserve(second, 'user_a', futureHours(5, 8))).toMatchObject({
      error: 'EXISTING_PENDING_BOOKING', existing_booking_id: booking_id,
    });
    expect(await count('SELECT count(*)::int AS n FROM bookings')).toBe(1);
  });
});

describe('decisions racing each other and expiry', () => {
  const setDeadline = (id: string, secondsAgo: number) =>
    first.query(
      `UPDATE bookings SET created_at = now() - interval '13 hours',
         expires_at = now() - make_interval(secs => $2) WHERE id = $1`,
      [id, secondsAgo],
    );

  const submit = (client: Client, id: string) =>
    call(client, 'booking_submit_proof', {
      p_booking_id: id, p_customer_id: 'user_a', p_storage_path: `${id}/r.png`,
      p_file_name: 'r.png', p_mime_type: 'image/png', p_file_size: 10,
    }) as Promise<RpcData & { proof_id: string }>;

  const status = async (id: string) =>
    (await first.query<{ status: string }>('SELECT status FROM bookings WHERE id = $1', [id])).rows[0]!.status;

  it('expiry skips a booking whose receipt is being saved', async () => {
    const { booking_id } = await reserve(first, 'user_a', futureHours());
    await setDeadline(booking_id, 59);

    await first.query('BEGIN');
    expect((await submit(first, booking_id)).ok).toBe(true);
    // Past the grace period now, while the upload is still uncommitted.
    await new Promise((done) => setTimeout(done, 1500));
    expect(await call<number>(second, 'booking_expire_overdue')).toBe(0);
    await first.query('COMMIT');

    expect(await status(booking_id)).toBe('proof_uploaded');
  });

  it('an upload that arrives while expiry is running is refused', async () => {
    const { booking_id } = await reserve(first, 'user_a', futureHours());
    await setDeadline(booking_id, 120);

    const [expired, upload] = await whileHolding(
      () => call<number>(first, 'booking_expire_overdue'),
      () => submit(second, booking_id),
    );

    expect(expired).toBe(1);
    expect(upload).toMatchObject({ ok: false, error: 'HOLD_EXPIRED' });
    expect(await status(booking_id)).toBe('expired');
  });

  it('only one of confirm and reject takes effect', async () => {
    const { booking_id } = await reserve(first, 'user_a', futureHours());
    const { proof_id } = await submit(first, booking_id);
    const base = { p_booking_id: booking_id, p_admin_id: 'admin_1', p_proof_id: proof_id };

    const [confirm, reject] = await whileHolding(
      () => call(first, 'booking_confirm', base),
      () => call(second, 'booking_reject', { ...base, p_reason: 'late' }),
    );

    expect(confirm.ok).toBe(true);
    expect(reject).toMatchObject({ ok: false, error: 'ALREADY_DECIDED' });
    expect(await status(booking_id)).toBe('confirmed');
  });

  it('only one of two cancellations makes a refund', async () => {
    const { booking_id } = await reserve(first, 'user_a', futureHours(10));
    const { proof_id } = await submit(first, booking_id);
    await call(first, 'booking_confirm', { p_booking_id: booking_id, p_admin_id: 'admin_1', p_proof_id: proof_id });
    const args = {
      p_booking_id: booking_id, p_customer_id: 'user_a', p_accepted_outcome: 'refundable',
      p_destination: '01012345678', p_reason: null,
    };

    const [a, b] = await whileHolding(
      () => call(first, 'booking_cancel', args),
      () => call(second, 'booking_cancel', args),
    );

    expect(a.ok).toBe(true);
    expect(b).toMatchObject({ error: 'BOOKING_NOT_CONFIRMED' });
    expect(await count('SELECT count(*)::int AS n FROM refund_records')).toBe(1);
  });
});
