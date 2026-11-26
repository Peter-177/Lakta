// @vitest-environment node
/**
 * State-machine tests for the database functions in migration 007
 * (Constitution Principle V). Runs the real migrations on an in-process Postgres.
 */
import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest';
import { DateTime } from 'luxon';
import { computeFreeCancellationDeadline } from '@/lib/booking/cancellation-window';
import { generateDaySlots } from '@/lib/slots/generate-day-slots';
import {
  createBookingDb, createArgs, futureSlot, reserve, submitProof, STUDIO_ID,
  type BookingDb, type RpcData,
} from '../../helpers/booking-db';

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
  const created = await reserve(bdb, customerId, futureSlot(daysAhead));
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

describe('booking_create', () => {
  it('creates an unpaid hold of 12 hours with a 200 EGP deposit and an audit record', async () => {
    const result = await reserve(bdb, 'user_a');
    expect(result.ok).toBe(true);
    expect(result.reference_code).toMatch(/^LK-[0-9A-F]{6}$/);

    const row = await booking(result.booking_id);
    expect(row.status).toBe('awaiting_payment');
    expect(Number(row.deposit_amount_egp)).toBe(200);
    expect(row.customer_locale).toBe('en');
    const hours = (new Date(row.expires_at as string).getTime() -
      new Date(row.created_at as string).getTime()) / 3_600_000;
    expect(hours).toBe(12);
    expect(await auditActions(result.booking_id)).toEqual(['created']);
  });

  it('gives a taken slot to nobody else', async () => {
    const slot = futureSlot();
    expect((await reserve(bdb, 'user_a', slot)).ok).toBe(true);
    expect(await reserve(bdb, 'user_b', slot)).toMatchObject({ ok: false, error: 'SLOT_CONFLICT' });
  });

  it('allows only one unpaid hold per customer and points at the existing one', async () => {
    const first = await reserve(bdb, 'user_a', futureSlot(5, 1));
    expect(await reserve(bdb, 'user_a', futureSlot(5, 3))).toMatchObject({
      ok: false, error: 'EXISTING_PENDING_BOOKING', existing_booking_id: first.booking_id,
    });
  });

  it('lets a customer book again once their earlier booking is confirmed', async () => {
    await confirmed('user_a', 5);
    expect((await reserve(bdb, 'user_a', futureSlot(9))).ok).toBe(true);
  });

  it('frees the slot once a hold has expired', async () => {
    const slot = futureSlot();
    const first = await reserve(bdb, 'user_a', slot);
    await setDeadline(first.booking_id, 120);
    expect((await reserve(bdb, 'user_b', slot)).ok).toBe(true);
    expect((await booking(first.booking_id)).status).toBe('expired');
  });

  it('accepts every slot the calendar generates, including the overnight ones', async () => {
    const { operatingDayDate } = futureSlot(5);
    const slots = generateDaySlots({ operatingDayDate, studioTimezone: 'Africa/Cairo' });
    for (const [index, slot] of slots.entries()) {
      const result = await reserve(bdb, `user_${index}`, { operatingDayDate, slotStartUtc: slot.startUtc });
      expect(result, slot.startCairoTime).toMatchObject({ ok: true });
    }
  });

  it('rejects Fridays, off-grid times, past slots, far-future days and bad phones', async () => {
    let friday = DateTime.now().setZone('Africa/Cairo').plus({ days: 1 });
    while (friday.weekday !== 5) friday = friday.plus({ days: 1 });
    expect(await call('booking_create', {
      ...createArgs('user_a'), p_operating_day: friday.toISODate(),
    })).toMatchObject({ error: 'FRIDAY_CLOSED' });

    const slot = futureSlot();
    const offGrid = new Date(Date.parse(slot.slotStartUtc) + 30 * 60_000).toISOString();
    expect(await reserve(bdb, 'user_a', { ...slot, slotStartUtc: offGrid }))
      .toMatchObject({ error: 'INVALID_SLOT_TIME' });

    let past = DateTime.now().setZone('Africa/Cairo').minus({ days: 3 });
    if (past.weekday === 5) past = past.minus({ days: 1 });
    const pastSlot = generateDaySlots({ operatingDayDate: past.toISODate()!, studioTimezone: 'Africa/Cairo' })[0]!;
    expect(await reserve(bdb, 'user_a', { operatingDayDate: past.toISODate()!, slotStartUtc: pastSlot.startUtc }))
      .toMatchObject({ error: 'SLOT_IN_PAST' });

    expect(await reserve(bdb, 'user_a', futureSlot(60))).toMatchObject({ error: 'INVALID_SLOT_TIME' });
    expect(await call('booking_create', { ...createArgs('user_a'), p_customer_phone: 'abc' }))
      .toMatchObject({ error: 'MISSING_PHONE' });
    expect(await call('booking_create', {
      ...createArgs('user_a'), p_studio_id: '00000000-0000-0000-0000-000000000009',
    })).toMatchObject({ error: 'STUDIO_NOT_FOUND' });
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
    const inside = await reserve(bdb, 'user_a', futureSlot(5, 1));
    await setDeadline(inside.booking_id, 30);
    expect((await submitProof(bdb, inside.booking_id, 'user_a')).ok).toBe(true);

    const outside = await reserve(bdb, 'user_b', futureSlot(5, 3));
    await setDeadline(outside.booking_id, 90);
    expect(await submitProof(bdb, outside.booking_id, 'user_b')).toMatchObject({ error: 'HOLD_EXPIRED' });
  });
});

describe('booking_expire_overdue', () => {
  it('expires only unpaid holds past deadline + grace, once, with a system audit record', async () => {
    const overdue = await reserve(bdb, 'user_a', futureSlot(5, 1));
    const inGrace = await reserve(bdb, 'user_b', futureSlot(5, 3));
    const uploaded = await reserve(bdb, 'user_c', futureSlot(5, 5));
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

  it('can reject even when the customer has since reserved another slot', async () => {
    const { id, proofId } = await awaitingReview();
    expect((await reserve(bdb, 'user_a', futureSlot(9))).ok).toBe(true);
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
    expect(refunds.rows[0]).toMatchObject({ status: 'pending', amount_egp: 200, instapay_destination: '01012345678' });
    expect((await reserve(bdb, 'user_b', futureSlot(10))).ok).toBe(true);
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
        const result = await bdb.rpc('booking_create', createArgs('intruder', futureSlot(8)));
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
