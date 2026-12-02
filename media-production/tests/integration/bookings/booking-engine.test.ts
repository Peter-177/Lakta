// @vitest-environment node
/**
 * State-machine tests for the database booking functions (007, and 009 for hourly,
 * multi-session orders). Constitution Principle V. Runs the real migrations on PGlite.
 */
import { readFileSync } from 'fs';
import { join } from 'path';
import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest';
import { DateTime } from 'luxon';
import { computeFreeCancellationDeadline } from '@/lib/booking/cancellation-window';
import {
  createBookingDb, createArgs, dayHours, futureDay, futureHours, reserve, submitProof, STUDIO_ID,
  type BookingDb, type RpcData,
} from '../../helpers/booking-db';

const migrationFile = (folder: string, file: string) =>
  readFileSync(join(process.cwd(), 'supabase', folder, file), 'utf-8');

let bdb: BookingDb;

beforeAll(async () => { bdb = await createBookingDb(); }, 60_000);
beforeEach(async () => { await bdb.reset(); });
afterAll(async () => { await bdb.db.close(); });

async function call(name: string, args: Record<string, unknown>) {
  const { data, error } = await bdb.rpc(name, args);
  if (error) throw new Error(error.message);
  return data as RpcData;
}

const booking = (id: string) =>
  bdb.row<Record<string, unknown>>('SELECT * FROM bookings WHERE id = $1', [id]);

const auditActions = async (id: string) =>
  (await bdb.db.query<{ action: string }>(
    'SELECT action FROM booking_audit_logs WHERE booking_id = $1 ORDER BY created_at', [id],
  )).rows.map((r) => r.action);

/** Move a hold's deadline into the past (keeping the expires_at > created_at check). */
const setDeadline = (id: string, secondsAgo: number) =>
  bdb.db.query(
    `UPDATE bookings SET created_at = now() - interval '13 hours',
       expires_at = now() - make_interval(secs => $2) WHERE id = $1`,
    [id, secondsAgo],
  );

async function confirmed(customerId = 'user_a', daysAhead = 5) {
  const created = await reserve(bdb, customerId, futureHours(daysAhead));
  const proof = await submitProof(bdb, created.booking_id, customerId);
  const result = await call('booking_confirm', {
    p_booking_id: created.booking_id, p_admin_id: 'admin_1', p_proof_id: proof.proof_id,
  });
  expect(result.ok).toBe(true);
  return created.booking_id;
}

const cancel = (id: string, outcome: string, destination: string | null = '01012345678', user = 'user_a') =>
  call('booking_cancel', {
    p_booking_id: id, p_customer_id: user, p_accepted_outcome: outcome,
    p_destination: destination, p_reason: null,
  });

const sessionsOf = async (id: string) =>
  (await bdb.db.query<{ start_utc: Date; end_utc: Date; is_active: boolean }>(
    'SELECT start_utc, end_utc, is_active FROM booking_sessions WHERE booking_id = $1 ORDER BY start_utc',
    [id],
  )).rows.map((r) => ({ start: r.start_utc.toISOString(), end: r.end_utc.toISOString(), active: r.is_active }));

const hourAfter = (utc: string) => new Date(Date.parse(utc) + 3_600_000).toISOString();
const iso = (utc: string) => new Date(utc).toISOString();

describe('booking_create', () => {
  it('creates an unpaid hold of 12 hours with a deposit, one session and an audit record', async () => {
    const hours = futureHours(5, 4, 2);
    const result = await reserve(bdb, 'user_a', hours);
    expect(result.ok).toBe(true);
    expect(result.reference_code).toMatch(/^LK-[0-9A-F]{6}$/);

    const row = await booking(result.booking_id);
    expect(row.status).toBe('awaiting_payment');
    expect(Number(row.deposit_amount_egp)).toBe(100);
    expect(row.customer_locale).toBe('en');
    const held = (new Date(row.expires_at as string).getTime() -
      new Date(row.created_at as string).getTime()) / 3_600_000;
    expect(held).toBe(12);
    expect(await sessionsOf(result.booking_id)).toEqual([
      { start: iso(hours[0]!), end: hourAfter(hours[1]!), active: true },
    ]);
    expect(await auditActions(result.booking_id)).toEqual(['created']);
  });

  it.each([[2, 100], [3, 150], [6, 300]])('charges %i hours a deposit of %i EGP', async (count, deposit) => {
    const result = await reserve(bdb, 'user_a', futureHours(5, 1, count));
    expect(Number((await booking(result.booking_id)).deposit_amount_egp)).toBe(deposit);
  });

  it('keeps separate sessions on different days in one order', async () => {
    const early = futureHours(5, 1, 3);
    const late = futureHours(9, 6, 2);
    const result = await reserve(bdb, 'user_a', [...late, ...early]);
    expect(result.ok).toBe(true);

    expect(await sessionsOf(result.booking_id)).toEqual([
      { start: iso(early[0]!), end: hourAfter(early[2]!), active: true },
      { start: iso(late[0]!), end: hourAfter(late[1]!), active: true },
    ]);
    const row = await booking(result.booking_id);
    expect(Number(row.deposit_amount_egp)).toBe(250);
    expect(new Date(row.slot_start_utc as string).toISOString()).toBe(iso(early[0]!));
    expect(new Date(row.slot_end_utc as string).toISOString()).toBe(hourAfter(late[1]!));
    const day = await bdb.row<{ day: string }>(
      'SELECT operating_day_date::text AS day FROM bookings WHERE id = $1', [result.booking_id]);
    expect(day.day).toBe(futureDay(5));
  });

  it('requires every session to be at least two hours', async () => {
    for (const hours of [futureHours(5, 2, 1), [...futureHours(5, 2, 2), ...futureHours(5, 6, 1)]]) {
      expect(await reserve(bdb, 'user_a', hours)).toMatchObject({ error: 'SESSION_TOO_SHORT' });
    }
    expect((await bdb.db.query('SELECT 1 FROM bookings')).rows).toHaveLength(0);
  });

  it('accepts at most 20 hours, and counts a repeated hour once', async () => {
    expect(await reserve(bdb, 'user_a', [...futureHours(5, 0, 20), ...futureHours(9, 0, 1)]))
      .toMatchObject({ error: 'TOO_MANY_HOURS' });
    expect(await reserve(bdb, 'user_a', [])).toMatchObject({ error: 'INVALID_SLOT_TIME' });
    const result = await reserve(bdb, 'user_a', [...futureHours(5, 2, 2), ...futureHours(5, 2, 1)]);
    expect(Number((await booking(result.booking_id)).deposit_amount_egp)).toBe(100);
  });

  it('accepts every hour the calendar generates, including the overnight ones', async () => {
    const hours = dayHours(futureDay(5));
    const result = await reserve(bdb, 'user_a', hours.slice(0, 20));
    expect(result).toMatchObject({ ok: true });
    expect(await sessionsOf(result.booking_id)).toHaveLength(1);
  });

  it('refuses any overlap with another order, but allows back-to-back sessions', async () => {
    await reserve(bdb, 'user_a', [...futureHours(5, 2, 3), ...futureHours(9, 2, 2)]);
    expect(await reserve(bdb, 'user_b', futureHours(5, 4, 2))).toMatchObject({ error: 'SLOT_CONFLICT' });
    // One clashing session refuses the whole order and saves nothing.
    expect(await reserve(bdb, 'user_b', [...futureHours(5, 8, 2), ...futureHours(9, 3, 2)]))
      .toMatchObject({ error: 'SLOT_CONFLICT' });
    expect((await bdb.db.query('SELECT 1 FROM bookings')).rows).toHaveLength(1);
    expect((await reserve(bdb, 'user_b', futureHours(5, 5, 2))).ok).toBe(true);
  });

  it('allows only one unpaid hold per customer and points at the existing one', async () => {
    const first = await reserve(bdb, 'user_a', futureHours(5, 1));
    expect(await reserve(bdb, 'user_a', futureHours(5, 8))).toMatchObject({
      ok: false, error: 'EXISTING_PENDING_BOOKING', existing_booking_id: first.booking_id,
    });
  });

  it('lets a customer book again once their earlier booking is confirmed', async () => {
    await confirmed('user_a', 5);
    expect((await reserve(bdb, 'user_a', futureHours(9))).ok).toBe(true);
  });

  /** A new order, and its receipt uploaded: it now waits for the admin. */
  async function underReview(customerId = 'user_a', hours = futureHours(5, 1)) {
    const created = await reserve(bdb, customerId, hours);
    const proof = await submitProof(bdb, created.booking_id, customerId);
    return { id: created.booking_id, proofId: proof.proof_id };
  }

  // T077 H1, the owner's decision of 2026-11-30: an upload must not free the customer
  // to take more hours, because an order under review never expires.
  it('refuses another order while one waits for review, and points at it', async () => {
    const first = await underReview();
    expect(await reserve(bdb, 'user_a', futureHours(5, 8))).toEqual({
      ok: false, error: 'EXISTING_PENDING_BOOKING', existing_booking_id: first.id,
    });
    expect((await reserve(bdb, 'user_b', futureHours(5, 8))).ok).toBe(true);
  });

  it('leaves one customer with one open order, however many receipts they upload', async () => {
    for (const day of [5, 6, 7, 8, 9, 10]) {
      const made = await reserve(bdb, 'user_a', futureHours(day, 0, 10));
      if (made.ok) await submitProof(bdb, made.booking_id, 'user_a');
    }
    expect(await bdb.row(
      `SELECT count(DISTINCT b.id)::int AS orders, count(*)::int AS sessions
       FROM bookings b JOIN booking_sessions s ON s.booking_id = b.id AND s.is_active`,
    )).toEqual({ orders: 1, sessions: 1 });
  });

  it('still refuses after a rejection, which sends the order back to payment', async () => {
    const first = await underReview();
    expect((await call('booking_reject', {
      p_booking_id: first.id, p_admin_id: 'admin_1', p_proof_id: first.proofId, p_reason: 'No transfer',
    })).ok).toBe(true);
    expect(await reserve(bdb, 'user_a', futureHours(5, 8))).toMatchObject({
      error: 'EXISTING_PENDING_BOOKING', existing_booking_id: first.id,
    });
  });

  it('lets the customer book again once a rejected order runs out of time', async () => {
    const first = await underReview();
    await call('booking_reject', {
      p_booking_id: first.id, p_admin_id: 'admin_1', p_proof_id: first.proofId, p_reason: 'No transfer',
    });
    await setDeadline(first.id, 120);
    expect((await reserve(bdb, 'user_a', futureHours(5, 8))).ok).toBe(true);
  });

  /** Moves an order's first start and last end, as time passing would. */
  const moveTimes = (id: string, start: string, end: string) =>
    bdb.db.query(
      `UPDATE bookings SET slot_start_utc = now() + $2::interval, slot_end_utc = now() + $3::interval WHERE id = $1`,
      [id, start, end],
    );

  // After a session starts an order cannot be rejected, and an order under review never
  // expires: counting it for ever could lock a customer out for good.
  it('stops counting an order under review once all its times are over', async () => {
    const first = await underReview();
    await moveTimes(first.id, '-3 hours', '-1 hour');
    expect(await call('booking_reject', {
      p_booking_id: first.id, p_admin_id: 'admin_1', p_proof_id: first.proofId, p_reason: 'late',
    })).toMatchObject({ error: 'SESSION_ALREADY_STARTED' });

    expect((await reserve(bdb, 'user_a', futureHours(9))).ok).toBe(true);
  });

  it('still counts an order under review that has a later time ahead', async () => {
    const first = await underReview();
    await moveTimes(first.id, '-3 hours', '5 days');
    expect(await reserve(bdb, 'user_a', futureHours(9))).toMatchObject({
      error: 'EXISTING_PENDING_BOOKING', existing_booking_id: first.id,
    });
  });

  it('lets the customer book again after cancelling a confirmed booking', async () => {
    const id = await confirmed('user_a', 5);
    await cancel(id, 'refundable');
    expect((await reserve(bdb, 'user_a', futureHours(9))).ok).toBe(true);
  });

  it('frees the hours once a hold has expired', async () => {
    const hours = futureHours();
    const first = await reserve(bdb, 'user_a', hours);
    await setDeadline(first.booking_id, 120);
    expect((await reserve(bdb, 'user_b', hours)).ok).toBe(true);
    expect((await booking(first.booking_id)).status).toBe('expired');
    expect((await sessionsOf(first.booking_id)).map((s) => s.active)).toEqual([false]);
  });

  it('rejects Friday, off-grid, past and far-future hours, and bad phones', async () => {
    let friday = DateTime.now().setZone('Africa/Cairo').plus({ days: 1 });
    while (friday.weekday !== 5) friday = friday.plus({ days: 1 });
    expect(await reserve(bdb, 'user_a', dayHours(friday.toISODate()!).slice(2, 4)))
      .toMatchObject({ error: 'FRIDAY_CLOSED' });

    const offGrid = futureHours().map((h) => new Date(Date.parse(h) + 30 * 60_000).toISOString());
    expect(await reserve(bdb, 'user_a', offGrid)).toMatchObject({ error: 'INVALID_SLOT_TIME' });
    // 05:00 Cairo is after closing.
    const closed = DateTime.fromISO(`${futureDay(5)}T05:00`, { zone: 'Africa/Cairo' });
    expect(await reserve(bdb, 'user_a', [closed.toUTC().toISO()!, closed.plus({ hours: 1 }).toUTC().toISO()!]))
      .toMatchObject({ error: 'INVALID_SLOT_TIME' });

    let past = DateTime.now().setZone('Africa/Cairo').minus({ days: 3 });
    if (past.weekday === 5) past = past.minus({ days: 1 });
    expect(await reserve(bdb, 'user_a', dayHours(past.toISODate()!).slice(0, 2)))
      .toMatchObject({ error: 'SLOT_IN_PAST' });

    expect(await reserve(bdb, 'user_a', futureHours(60))).toMatchObject({ error: 'INVALID_SLOT_TIME' });
    expect(await call('booking_create', { ...createArgs('user_a'), p_customer_phone: 'abc' }))
      .toMatchObject({ error: 'MISSING_PHONE' });
    expect(await call('booking_create', {
      ...createArgs('user_a'), p_studio_id: '00000000-0000-0000-0000-000000000009',
    })).toMatchObject({ error: 'STUDIO_NOT_FOUND' });
  });

  it('agrees with the app about operating days and open hours, clock changes included', async () => {
    // Every day of two years, so both Egyptian clock changes are covered twice.
    let day = DateTime.fromISO('2026-01-01', { zone: 'utc' });
    const expected: { start: string; day: string }[] = [];
    while (day.year < 2028) {
      const date = day.toISODate()!;
      expected.push(...dayHours(date).map((start) => ({ start, day: date })));
      day = day.plus({ days: 1 });
    }
    const wrong = await bdb.db.query(
      `SELECT x.start FROM jsonb_to_recordset($1::jsonb) AS x(start timestamptz, day date)
       WHERE booking_operating_day(x.start) <> x.day OR NOT booking_hour_is_open(x.start)`,
      [JSON.stringify(expected)],
    );
    expect(wrong.rows).toEqual([]);
    // And nothing more: the database finds the same number of open hours in the range.
    const counted = await bdb.row<{ n: number }>(
      `SELECT count(*)::int AS n FROM generate_series($1::timestamptz, $2::timestamptz, interval '1 hour') AS t
       WHERE booking_hour_is_open(t)`,
      [expected[0]!.start, expected.at(-1)!.start],
    );
    expect(counted.n).toBe(expected.length);
  }, 60_000);
});

describe('booking_sessions', () => {
  it('follows the booking status and cannot be switched off by hand', async () => {
    const created = await reserve(bdb, 'user_a');
    await bdb.db.query('UPDATE booking_sessions SET is_active = false WHERE booking_id = $1', [created.booking_id]);
    expect((await sessionsOf(created.booking_id)).map((s) => s.active)).toEqual([true]);

    await bdb.db.query("UPDATE bookings SET status = 'expired' WHERE id = $1", [created.booking_id]);
    expect((await sessionsOf(created.booking_id)).map((s) => s.active)).toEqual([false]);
  });

  it('refuses an overlapping row even when no function is used (Principle II)', async () => {
    const first = await reserve(bdb, 'user_a', futureHours(5, 2, 2));
    const second = await reserve(bdb, 'user_b', futureHours(5, 8, 2));
    const [from] = futureHours(5, 3, 1);
    await expect(bdb.db.query(
      `INSERT INTO booking_sessions (booking_id, studio_id, start_utc, end_utc)
       VALUES ($1, $2, $3, $3::timestamptz + interval '2 hours')`,
      [second.booking_id, STUDIO_ID, from],
    )).rejects.toThrow(/exclusion constraint/);
    expect(first.ok).toBe(true);
  });

  it('refuses to bring back an expired booking whose hours were taken', async () => {
    const hours = futureHours();
    const first = await reserve(bdb, 'user_a', hours);
    await setDeadline(first.booking_id, 120);
    await reserve(bdb, 'user_b', hours);
    await expect(bdb.db.query(
      "UPDATE bookings SET status = 'confirmed' WHERE id = $1", [first.booking_id],
    )).rejects.toThrow(/exclusion constraint/);
  });

  it('accepts only whole hours, at least two, for the booking\'s own studio', async () => {
    const created = await reserve(bdb, 'user_a');
    const [from] = futureHours(9, 2, 1);
    const insert = (studio: string, length: string) => bdb.db.query(
      `INSERT INTO booking_sessions (booking_id, studio_id, start_utc, end_utc)
       VALUES ($1, $2, $3, $3::timestamptz + $4::interval)`,
      [created.booking_id, studio, from, length],
    );
    await expect(insert(STUDIO_ID, '1 hour')).rejects.toThrow(/check constraint/);
    await expect(insert(STUDIO_ID, '150 minutes')).rejects.toThrow(/check constraint/);
    await expect(insert(STUDIO_ID, '-2 hours')).rejects.toThrow();
    await bdb.db.query(
      "INSERT INTO studios (id, name) VALUES ('00000000-0000-0000-0000-000000000002', 'Other') ON CONFLICT DO NOTHING");
    await expect(insert('00000000-0000-0000-0000-000000000002', '2 hours')).rejects.toThrow(/foreign key/);
  });
});
describe('booking_submit_proof', () => {
  it('moves the booking to proof_uploaded with one current proof', async () => {
    const created = await reserve(bdb, 'user_a');
    const proof = await submitProof(bdb, created.booking_id, 'user_a');
    expect(proof.ok).toBe(true);
    const row = await booking(created.booking_id);
    expect(row.status).toBe('proof_uploaded');
    expect(row.current_proof_id).toBe(proof.proof_id);
    expect(await auditActions(created.booking_id)).toEqual(['created', 'proof_uploaded']);
  });

  it('refuses another customer and a second upload', async () => {
    const created = await reserve(bdb, 'user_a');
    expect(await submitProof(bdb, created.booking_id, 'user_b')).toMatchObject({ error: 'NOT_AUTHORIZED' });
    await submitProof(bdb, created.booking_id, 'user_a');
    expect(await submitProof(bdb, created.booking_id, 'user_a'))
      .toMatchObject({ error: 'BOOKING_NOT_AWAITING_PAYMENT' });
  });

  it('accepts inside the 60-second grace period and refuses after it', async () => {
    const inside = await reserve(bdb, 'user_a', futureHours(5, 1));
    await setDeadline(inside.booking_id, 30);
    expect((await submitProof(bdb, inside.booking_id, 'user_a')).ok).toBe(true);

    const outside = await reserve(bdb, 'user_b', futureHours(5, 6));
    await setDeadline(outside.booking_id, 90);
    expect(await submitProof(bdb, outside.booking_id, 'user_b')).toMatchObject({ error: 'HOLD_EXPIRED' });
  });
});

describe('booking_expire_overdue', () => {
  it('expires only unpaid holds past deadline + grace, once, with a system audit record', async () => {
    const overdue = await reserve(bdb, 'user_a', futureHours(5, 1));
    const inGrace = await reserve(bdb, 'user_b', futureHours(5, 6));
    const uploaded = await reserve(bdb, 'user_c', futureHours(5, 11));
    await submitProof(bdb, uploaded.booking_id, 'user_c');
    await setDeadline(overdue.booking_id, 61);
    await setDeadline(inGrace.booking_id, 30);
    await setDeadline(uploaded.booking_id, 5000);

    expect((await bdb.rpc('booking_expire_overdue')).data).toBe(1);
    expect((await bdb.rpc('booking_expire_overdue')).data).toBe(0);
    expect((await booking(overdue.booking_id)).status).toBe('expired');
    expect((await booking(inGrace.booking_id)).status).toBe('awaiting_payment');
    expect((await booking(uploaded.booking_id)).status).toBe('proof_uploaded');
    expect(await auditActions(overdue.booking_id)).toEqual(['created', 'expired']);
  });
});

describe('booking_confirm and booking_reject', () => {
  async function awaitingReview() {
    const created = await reserve(bdb, 'user_a');
    const proof = await submitProof(bdb, created.booking_id, 'user_a');
    return { id: created.booking_id, proofId: proof.proof_id };
  }

  it('confirms once; a second decision is refused', async () => {
    const { id, proofId } = await awaitingReview();
    const args = { p_booking_id: id, p_admin_id: 'admin_1', p_proof_id: proofId };
    expect((await call('booking_confirm', args)).ok).toBe(true);
    expect(await call('booking_confirm', args)).toMatchObject({ error: 'ALREADY_DECIDED' });
    expect(await call('booking_reject', { ...args, p_reason: 'late' })).toMatchObject({ error: 'ALREADY_DECIDED' });
    const row = await booking(id);
    expect(row.confirmed_by).toBe('admin_1');
    expect(row.expires_at).toBeNull();
    expect((await auditActions(id)).filter((a) => a === 'confirmed')).toHaveLength(1);
  });

  it('refuses a receipt the admin did not review', async () => {
    const { id } = await awaitingReview();
    expect(await call('booking_confirm', {
      p_booking_id: id, p_admin_id: 'admin_1', p_proof_id: crypto.randomUUID(),
    })).toMatchObject({ error: 'STALE_STATE' });
  });

  it('requires a reason, then returns the booking with a fresh hold and allows re-upload', async () => {
    const { id, proofId } = await awaitingReview();
    const args = { p_booking_id: id, p_admin_id: 'admin_1', p_proof_id: proofId };
    expect(await call('booking_reject', { ...args, p_reason: '   ' })).toMatchObject({ error: 'REASON_REQUIRED' });
    expect((await call('booking_reject', { ...args, p_reason: 'Amount is wrong' })).ok).toBe(true);

    const row = await booking(id);
    expect(row).toMatchObject({
      status: 'awaiting_payment', rejection_count: 1,
      last_rejection_reason: 'Amount is wrong', current_proof_id: null,
    });
    expect(new Date(row.expires_at as string).getTime()).toBeGreaterThan(Date.now() + 11.9 * 3_600_000);

    expect((await submitProof(bdb, id, 'user_a')).ok).toBe(true);
    const proofs = await bdb.db.query<{ is_current: boolean }>(
      'SELECT is_current FROM payment_proofs WHERE booking_id = $1', [id]);
    expect(proofs.rows).toHaveLength(2);
    expect(proofs.rows.filter((p) => p.is_current)).toHaveLength(1);
  });

  // Since 013 a customer cannot get two open orders, but ones made before it can exist.
  it('can reject even when the customer has another open order from before 013', async () => {
    const { id, proofId } = await awaitingReview();
    // 015 builds on 014 and 014 on 013: they come off first and go on last, in that order.
    await bdb.db.exec(migrationFile('rollbacks', '015_deposit_50_rollback.sql'));
    await bdb.db.exec(migrationFile('rollbacks', '014_reservation_races_rollback.sql'));
    await bdb.db.exec(migrationFile('rollbacks', '013_one_open_order_rollback.sql'));
    try {
      expect((await reserve(bdb, 'user_a', futureHours(9))).ok).toBe(true);
    } finally {
      await bdb.db.exec(migrationFile('migrations', '013_one_open_order.sql'));
      await bdb.db.exec(migrationFile('migrations', '014_reservation_races.sql'));
      await bdb.db.exec(migrationFile('migrations', '015_deposit_50.sql'));
    }
    expect((await call('booking_reject', {
      p_booking_id: id, p_admin_id: 'admin_1', p_proof_id: proofId, p_reason: 'Unreadable',
    })).ok).toBe(true);
  });

  it('does not allow rejection after the session has started', async () => {
    const { id, proofId } = await awaitingReview();
    await bdb.db.query(`UPDATE bookings SET slot_start_utc = now() - interval '1 minute' WHERE id = $1`, [id]);
    expect(await call('booking_reject', {
      p_booking_id: id, p_admin_id: 'admin_1', p_proof_id: proofId, p_reason: 'no',
    })).toMatchObject({ error: 'SESSION_ALREADY_STARTED' });
  });

  it('stores the same free-cancellation deadline as computeFreeCancellationDeadline', async () => {
    for (const daysAhead of [10, 2]) {
      await bdb.reset();
      const id = await confirmed('user_a', daysAhead);
      const row = await booking(id);
      const expected = computeFreeCancellationDeadline(
        new Date(row.confirmed_at as string).toISOString(),
        new Date(row.slot_start_utc as string).toISOString(),
      );
      const stored = row.free_cancellation_deadline_utc as string | null;
      expect(stored ? new Date(stored).toISOString() : null).toBe(expected);
    }
  });

  it('stores no free window when confirmed within 24 hours of the session', async () => {
    const { id, proofId } = await awaitingReview();
    await bdb.db.query(`UPDATE bookings SET slot_start_utc = now() + interval '20 hours' WHERE id = $1`, [id]);
    await call('booking_confirm', { p_booking_id: id, p_admin_id: 'admin_1', p_proof_id: proofId });
    expect((await booking(id)).free_cancellation_deadline_utc).toBeNull();
  });
});

describe('booking_cancel and refund_complete', () => {
  it('refundable: cancels, creates one pending refund, frees the slot', async () => {
    const id = await confirmed('user_a', 10);
    expect(await cancel(id, 'refundable')).toMatchObject({ ok: true, outcome: 'refundable' });
    expect((await booking(id)).status).toBe('cancelled_refundable');
    const refunds = await bdb.db.query('SELECT * FROM refund_records WHERE booking_id = $1', [id]);
    expect(refunds.rows).toHaveLength(1);
    expect(refunds.rows[0]).toMatchObject({ status: 'pending', amount_egp: 100, instapay_destination: '01012345678' });
    expect((await reserve(bdb, 'user_b', futureHours(10))).ok).toBe(true);
  });

  it('forfeited: cancels with no refund record and ignores any destination', async () => {
    const id = await confirmed('user_a', 10);
    await bdb.db.query(`UPDATE bookings SET free_cancellation_deadline_utc = now() - interval '1 second' WHERE id = $1`, [id]);
    expect(await cancel(id, 'forfeited')).toMatchObject({ ok: true, outcome: 'forfeited' });
    expect((await booking(id)).status).toBe('cancelled_forfeited');
    expect((await bdb.db.query('SELECT 1 FROM refund_records')).rows).toHaveLength(0);
  });

  it('changes nothing when the outcome differs from what the customer accepted', async () => {
    const id = await confirmed('user_a', 10);
    await bdb.db.query(`UPDATE bookings SET free_cancellation_deadline_utc = now() - interval '1 second' WHERE id = $1`, [id]);
    expect(await cancel(id, 'refundable')).toMatchObject({ error: 'OUTCOME_CHANGED', actual_outcome: 'forfeited' });
    expect((await booking(id)).status).toBe('confirmed');
  });

  it('refuses non-owners, started sessions, bad destinations and repeats', async () => {
    const id = await confirmed('user_a', 10);
    expect(await cancel(id, 'refundable', '01012345678', 'user_b')).toMatchObject({ error: 'NOT_AUTHORIZED' });
    expect(await cancel(id, 'refundable', null)).toMatchObject({ error: 'INSTAPAY_DESTINATION_REQUIRED' });
    expect(await cancel(id, 'refundable', 'bad value!')).toMatchObject({ error: 'INVALID_INSTAPAY_DESTINATION' });
    expect((await cancel(id, 'refundable', 'my_handle')).ok).toBe(true);
    expect(await cancel(id, 'refundable')).toMatchObject({ error: 'BOOKING_NOT_CONFIRMED' });

    await bdb.reset();
    const started = await confirmed('user_a', 10);
    await bdb.db.query(`UPDATE bookings SET slot_start_utc = now() - interval '1 minute' WHERE id = $1`, [started]);
    expect(await cancel(started, 'forfeited')).toMatchObject({ error: 'SESSION_STARTED' });
  });

  it('completes a refund once and keeps the transfer reference out of the audit log', async () => {
    const id = await confirmed('user_a', 10);
    const cancelled = await cancel(id, 'refundable');
    const args = { p_refund_id: cancelled.refund_id, p_admin_id: 'admin_1', p_reference: 'TRX-SECRET-99' };
    expect(await call('refund_complete', { ...args, p_reference: ' ' })).toMatchObject({ error: 'REFERENCE_REQUIRED' });
    expect((await call('refund_complete', args)).ok).toBe(true);
    expect(await call('refund_complete', args)).toMatchObject({ error: 'ALREADY_COMPLETED' });
    const logs = await bdb.db.query('SELECT * FROM booking_audit_logs WHERE booking_id = $1', [id]);
    expect(JSON.stringify(logs.rows)).not.toContain('TRX-SECRET-99');
  });
});

describe('database access control', () => {
  it('has row level security on every public table', async () => {
    const open = await bdb.db.query(
      `SELECT relname FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relkind = 'r' AND NOT relrowsecurity`);
    expect(open.rows).toEqual([]);
  });

  it('hides rows and booking functions from the public browser roles', async () => {
    await reserve(bdb, 'user_a');
    for (const role of ['anon', 'authenticated']) {
      await bdb.db.exec(`SET ROLE ${role}`);
      try {
        expect((await bdb.db.query('SELECT * FROM bookings')).rows).toEqual([]);
        const result = await bdb.rpc('booking_create', createArgs('intruder', futureHours(8)));
        expect(result.error?.message).toMatch(/permission denied/);
      } finally {
        await bdb.db.exec('RESET ROLE');
      }
    }
  });

  it('stops the application role editing or deleting audit records', async () => {
    await reserve(bdb, 'user_a');
    await bdb.db.exec('SET ROLE service_role');
    try {
      await expect(bdb.db.query(`UPDATE booking_audit_logs SET action = 'x'`)).rejects.toThrow(/permission denied/);
      await expect(bdb.db.query('DELETE FROM booking_audit_logs')).rejects.toThrow(/permission denied/);
    } finally {
      await bdb.db.exec('RESET ROLE');
    }
  });

  it('keeps the receipt bucket private and image-only', async () => {
    const bucket = await bdb.row<{ public: boolean; allowed_mime_types: string[] }>(
      `SELECT * FROM storage.buckets WHERE id = 'payment-proofs'`);
    expect(bucket.public).toBe(false);
    expect(bucket.allowed_mime_types).toEqual(['image/jpeg', 'image/png', 'image/webp']);
    expect((await bdb.row<{ n: number }>(
      'SELECT count(*)::int AS n FROM studio_schedules WHERE studio_id = $1', [STUDIO_ID])).n).toBe(7);
  });
});
