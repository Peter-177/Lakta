// @vitest-environment node
// AI-authored (Claude Code), reels orders (2026-12-18).
/** Migration 017: ordering a reels package, on the real migrations (PGlite). */
import { readFileSync } from 'fs';
import { join } from 'path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createBookingDb, type BookingDb, type RpcData } from '../../helpers/booking-db';

let bdb: BookingDb;

beforeAll(async () => { bdb = await createBookingDb(); }, 60_000);
beforeEach(async () => { await bdb.reset(); });
afterAll(async () => { await bdb.db.close(); });

async function call(name: string, args: Record<string, unknown>) {
  const { data, error } = await bdb.rpc(name, args);
  if (error) throw new Error(error.message);
  return data as RpcData & { order_id: string; price_egp: number };
}

let file = 0;
const order = (code: string, customer = 'user_a', extra: Record<string, unknown> = {}) =>
  call('reel_order_create', {
    p_customer_id: customer, p_customer_name: 'Mona', p_customer_email: 'mona@example.com',
    p_customer_phone: '01012345678', p_locale: 'ar', p_package_code: code, p_notes: '  a reel about fractions ',
    p_storage_path: `reels/${++file}.png`, p_file_name: `${file}.png`, p_mime_type: 'image/png', p_file_size: 1234,
    ...extra,
  });

const decide = (id: string, decision: string, reason: string | null = null) =>
  call('reel_order_decide', { p_order_id: id, p_admin_id: 'admin_1', p_decision: decision, p_reason: reason });

const row = (id: string) =>
  bdb.row<Record<string, unknown>>('SELECT * FROM reel_orders WHERE id = $1', [id]);

describe('reel_order_create', () => {
  it('saves the order waiting for review, at the price of the packages table', async () => {
    const created = await order('reels-viral-2');
    expect(created).toMatchObject({ ok: true, price_egp: 1300 });
    expect(await row(created.order_id)).toMatchObject({
      status: 'pending', price_egp: 1300, package_code: 'reels-viral-2', notes: 'a reel about fractions',
    });
  });

  it.each(['hours-vip-5', 'reels-viral-3', 'nothing'])('refuses %s: not a reels package', async (code) => {
    expect(await order(code)).toMatchObject({ ok: false, error: 'PACKAGE_NOT_FOUND' });
  });

  it('refuses a bad phone and a note over 1000 characters', async () => {
    expect(await order('reels-regular-1', 'user_a', { p_customer_phone: 'abc' })).toMatchObject({ error: 'MISSING_PHONE' });
    expect(await order('reels-regular-1', 'user_a', { p_notes: 'x'.repeat(1001) })).toMatchObject({ error: 'NOTES_TOO_LONG' });
  });

  it('keeps one waiting order per customer, and allows a new one after a rejection', async () => {
    const first = await order('reels-regular-1');
    expect(await order('reels-regular-2')).toMatchObject({ ok: false, error: 'ORDER_PENDING' });
    expect((await order('reels-regular-2', 'user_b')).ok).toBe(true);
    await decide(first.order_id, 'rejected', 'No transfer arrived');
    expect((await order('reels-regular-2')).ok).toBe(true);
  });
});

describe('reel_order_decide', () => {
  it('confirms once, and never again', async () => {
    const created = await order('reels-regular-5');
    expect(await decide(created.order_id, 'confirmed')).toMatchObject({ ok: true });
    expect(await row(created.order_id)).toMatchObject({ status: 'confirmed', decided_by: 'admin_1' });
    expect(await decide(created.order_id, 'rejected', 'late')).toMatchObject({ ok: false, error: 'ALREADY_DECIDED' });
  });

  it('rejects only with a reason, which it keeps', async () => {
    const created = await order('reels-regular-5');
    expect(await decide(created.order_id, 'rejected', '   ')).toMatchObject({ ok: false, error: 'REASON_REQUIRED' });
    expect(await decide(created.order_id, 'rejected', ' Wrong amount ')).toMatchObject({ ok: true });
    expect(await row(created.order_id)).toMatchObject({ status: 'rejected', rejection_reason: 'Wrong amount' });
  });

  it('refuses an unknown order and an unknown decision', async () => {
    expect(await decide('00000000-0000-0000-0000-000000000000', 'confirmed')).toMatchObject({ error: 'NOT_FOUND' });
    const created = await order('reels-regular-1');
    expect(await decide(created.order_id, 'pending')).toMatchObject({ error: 'INVALID_DECISION' });
  });

  it('cannot be called, nor the table read, by the public roles', async () => {
    const grants = await bdb.db.query(
      `SELECT 1 FROM information_schema.routine_privileges
       WHERE routine_name IN ('reel_order_create', 'reel_order_decide') AND grantee IN ('PUBLIC', 'anon', 'authenticated')
       UNION ALL
       SELECT 1 FROM information_schema.table_privileges
       WHERE table_name = 'reel_orders' AND grantee IN ('PUBLIC', 'anon', 'authenticated')`,
    );
    expect(grants.rows).toEqual([]);
  });
});

describe('rollback 017', () => {
  const rollback = readFileSync(join(process.cwd(), 'supabase', 'rollbacks', '017_reel_orders_rollback.sql'), 'utf-8');

  it('stops while any order exists', async () => {
    await order('reels-regular-1');
    await expect(bdb.db.exec(rollback)).rejects.toThrow(/reels orders exist/);
    await bdb.db.exec('ROLLBACK');
    expect(await bdb.row("SELECT to_regclass('reel_orders') AS t")).toEqual({ t: 'reel_orders' });
  });
});
