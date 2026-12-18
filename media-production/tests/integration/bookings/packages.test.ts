// @vitest-environment node
// AI-authored (Claude Code), packages (2026-12-18).
/** Migration 016: the package list and booking an hours package, on the real migrations (PGlite). */
import { readFileSync } from 'fs';
import { join } from 'path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { PACKAGES } from '@/lib/packages';
import {
  createArgs, createBookingDb, dayHours, futureDay, futureHours, type BookingDb, type RpcData,
} from '../../helpers/booking-db';

let bdb: BookingDb;

beforeAll(async () => { bdb = await createBookingDb(); }, 60_000);
beforeEach(async () => { await bdb.reset(); });
afterAll(async () => { await bdb.db.close(); });

async function call(name: string, args: Record<string, unknown>) {
  const { data, error } = await bdb.rpc(name, args);
  if (error) throw new Error(error.message);
  return data as RpcData & { booking_id: string };
}

const book = (code: string, hours: string[], customer = 'user_a') =>
  call('booking_create_package', { ...createArgs(customer, hours), p_package_code: code });

describe('packages', () => {
  it('holds the same packages and prices as the site shows', async () => {
    const rows = await bdb.db.query<{ code: string; kind: string; tier: string; quantity: number; price_egp: number }>(
      'SELECT code, kind, tier, quantity, price_egp FROM packages WHERE is_active ORDER BY code',
    );
    const site = PACKAGES.map(({ code, kind, tier, quantity, priceEgp }) => ({
      code, kind, tier, quantity, price_egp: priceEgp,
    })).sort((a, b) => a.code.localeCompare(b.code));
    expect(rows.rows).toEqual(site);
  });
});

describe('booking_create_package', () => {
  it('reserves the hours and asks for the whole package price, with the package named', async () => {
    const created = await book('hours-vip-5', futureHours(5, 2, 5));
    expect(created.ok).toBe(true);

    const row = await bdb.row<{ deposit_amount_egp: string; package_code: string; status: string }>(
      'SELECT deposit_amount_egp, package_code, status FROM bookings WHERE id = $1', [created.booking_id],
    );
    expect(Number(row!.deposit_amount_egp)).toBe(1000);
    expect(row).toMatchObject({ package_code: 'hours-vip-5', status: 'awaiting_payment' });
  });

  it('takes a one-hour session, which a normal booking refuses', async () => {
    expect((await book('hours-normal-1', futureHours(5, 2, 1))).ok).toBe(true);
    expect(await call('booking_create', createArgs('user_b', futureHours(6, 2, 1)))).toMatchObject({
      ok: false, error: 'SESSION_TOO_SHORT',
    });
  });

  it('takes up to 30 hours over several days', async () => {
    const hours = [...dayHours(futureDay(5)).slice(0, 15), ...dayHours(futureDay(7)).slice(0, 15)];
    const created = await book('hours-normal-30', hours);
    expect(created.ok).toBe(true);
    const row = await bdb.row<{ deposit_amount_egp: string }>(
      'SELECT deposit_amount_egp FROM bookings WHERE id = $1', [created.booking_id],
    );
    expect(Number(row!.deposit_amount_egp)).toBe(3600);
  });

  it('refuses hours that do not match the package', async () => {
    expect(await book('hours-normal-5', futureHours(5, 2, 4))).toMatchObject({
      ok: false, error: 'PACKAGE_HOURS_MISMATCH',
    });
    expect(await bdb.row('SELECT 1 FROM bookings')).toBeUndefined();
  });

  it.each(['reels-viral-2', 'hours-normal-7', 'nothing'])('refuses %s: not an hours package', async (code) => {
    expect(await book(code, futureHours(5, 2, 2))).toMatchObject({ ok: false, error: 'PACKAGE_NOT_FOUND' });
  });

  it('keeps the rule of one open order per customer', async () => {
    expect((await book('hours-normal-1', futureHours(5, 2, 1))).ok).toBe(true);
    expect(await book('hours-normal-1', futureHours(6, 2, 1))).toMatchObject({
      ok: false, error: 'EXISTING_PENDING_BOOKING',
    });
  });

  it('cannot be called by the public roles', async () => {
    const grants = await bdb.db.query<{ grantee: string }>(
      `SELECT grantee FROM information_schema.routine_privileges
       WHERE routine_name = 'booking_create_package' AND grantee IN ('PUBLIC', 'anon', 'authenticated')`,
    );
    expect(grants.rows).toEqual([]);
  });
});

describe('rollback 016', () => {
  const rollback = readFileSync(join(process.cwd(), 'supabase', 'rollbacks', '016_packages_rollback.sql'), 'utf-8');
  const migration = readFileSync(join(process.cwd(), 'supabase', 'migrations', '016_packages.sql'), 'utf-8');
  const undo017 = readFileSync(join(process.cwd(), 'supabase', 'rollbacks', '017_reel_orders_rollback.sql'), 'utf-8');
  const redo017 = readFileSync(join(process.cwd(), 'supabase', 'migrations', '017_reel_orders.sql'), 'utf-8');

  it('stops while a booking was made with a package', async () => {
    await book('hours-normal-1', futureHours(5, 2, 1));
    await expect(bdb.db.exec(rollback)).rejects.toThrow(/made with a package/);
    await bdb.db.exec('ROLLBACK');
    expect(await bdb.row("SELECT 1 FROM packages WHERE code = 'hours-normal-1'")).toBeDefined();
  });

  it('removes the packages and leaves normal booking working, and 016 can run again', async () => {
    await bdb.db.exec(undo017);
    await bdb.db.exec(rollback);
    expect(await bdb.row("SELECT to_regclass('packages') AS t")).toEqual({ t: null });
    expect((await call('booking_create', createArgs('user_a'))).ok).toBe(true);
    await bdb.db.exec(migration);
    await bdb.db.exec(redo017);
    await bdb.reset();
    expect((await book('hours-normal-1', futureHours(5, 2, 1))).ok).toBe(true);
  });
});
