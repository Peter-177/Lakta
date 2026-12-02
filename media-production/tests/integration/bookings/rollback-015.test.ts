// @vitest-environment node
// AI-authored (Claude Code) under the owner's Principle I exception of 2026-12-02:
// the deposit is 50 EGP for every hour (it was 100).
import { readFileSync } from 'fs';
import { join } from 'path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { depositForHours, HOURLY_DEPOSIT_EGP } from '@/lib/booking/sessions';
import { createBookingDb, futureHours, reserve, type BookingDb } from '../../helpers/booking-db';
import { addMoney, pay } from '../../helpers/wallet-db';

const sql = (folder: string, file: string) =>
  readFileSync(join(process.cwd(), 'supabase', folder, file), 'utf-8').replace(/\r\n/g, '\n');
const migration = () => sql('migrations', '015_deposit_50.sql');
const rollback = () => sql('rollbacks', '015_deposit_50_rollback.sql');
const undo014 = () => sql('rollbacks', '014_reservation_races_rollback.sql');
const redo014 = () => sql('migrations', '014_reservation_races.sql');

const FUNCTIONS = ['booking_create', 'booking_pay_with_balance'] as const;
type Name = (typeof FUNCTIONS)[number];

let bdb: BookingDb;

beforeEach(async () => {
  bdb = await createBookingDb();
}, 60_000);

afterEach(async () => {
  await bdb.db.close();
});

const body = async (name: Name) =>
  (await bdb.row<{ f: string }>('SELECT prosrc AS f FROM pg_proc WHERE proname = $1', [name])).f.replace(
    /\r\n/g,
    '\n',
  );
const bodies = async () => [await body('booking_create'), await body('booking_pay_with_balance')];

const rights = (name: Name) =>
  bdb.row(
    `SELECT has_function_privilege('anon', oid, 'EXECUTE') AS anon,
            has_function_privilege('authenticated', oid, 'EXECUTE') AS signed_in,
            has_function_privilege('service_role', oid, 'EXECUTE') AS server,
            prosecdef AS definer, array_to_string(proconfig, ';') AS config
     FROM pg_proc WHERE proname = $1`,
    [name],
  );
const SERVER_ONLY = { anon: false, signed_in: false, server: true };
const RIGHTS: Record<Name, object> = {
  booking_create: { ...SERVER_ONLY, definer: false, config: 'search_path=public' },
  booking_pay_with_balance: { ...SERVER_ONLY, definer: true, config: 'search_path=public, pg_temp' },
};

async function expectRights() {
  for (const name of FUNCTIONS) expect(await rights(name)).toEqual(RIGHTS[name]);
}

const deposit = async (bookingId: string) =>
  (await bdb.row<{ d: number }>('SELECT deposit_amount_egp::int AS d FROM bookings WHERE id = $1', [bookingId])).d;

/** Books `hours` consecutive hours both ways and returns what each stored as the deposit. */
async function storedDeposits(tag: string, day: number, hours: number) {
  const receipt = await reserve(bdb, `receipt_${tag}`, futureHours(day, 1, hours));
  expect(receipt.ok).toBe(true);
  await addMoney(bdb, `wallet_${tag}`, 5000);
  const paid = await pay(bdb, `wallet_${tag}`, futureHours(day, 10, hours));
  expect(paid.ok).toBe(true);
  return { receipt: await deposit(receipt.booking_id), balance: await deposit(paid.booking_id!) };
}

describe('migration 015: the deposit is 50 EGP for every hour', () => {
  // The app shows the amount from its own constant and the database stores its own: this is
  // what stops them drifting apart again.
  it.each([2, 3, 5])('stores what the app shows, by both ways of booking, for %i hours', async (hours) => {
    expect(HOURLY_DEPOSIT_EGP).toBe(50);
    const stored = await storedDeposits('a', 5, hours);
    expect(stored).toEqual({ receipt: depositForHours(hours), balance: depositForHours(hours) });
  });

  it('applies, rolls back and applies again, keeping both functions as they were run', async () => {
    const fixed = await bodies();
    await expectRights();

    await bdb.db.exec(rollback());
    expect(await bodies()).not.toEqual(fixed);
    await expectRights();
    expect(await storedDeposits('b', 6, 2)).toEqual({ receipt: 200, balance: 200 });

    await bdb.db.exec(migration());
    expect(await bodies()).toEqual(fixed);
    await expectRights();
    expect(await storedDeposits('c', 7, 2)).toEqual({ receipt: 100, balance: 100 });
  });

  it('changes no booking already made, in either direction', async () => {
    const early = await reserve(bdb, 'early', futureHours(5, 1, 3));
    expect(await deposit(early.booking_id)).toBe(150);

    await bdb.db.exec(rollback());
    expect(await deposit(early.booking_id)).toBe(150);
    const old = await reserve(bdb, 'old', futureHours(6, 1, 3));
    expect(await deposit(old.booking_id)).toBe(300);

    await bdb.db.exec(migration());
    expect(await deposit(early.booking_id)).toBe(150);
    expect(await deposit(old.booking_id)).toBe(300);
  });

  it('rolls back to the functions of 014', async () => {
    await bdb.db.exec(rollback());
    expect(sql('migrations', '014_reservation_races.sql')).toContain(await body('booking_create'));
    expect(sql('migrations', '014_reservation_races.sql')).toContain(await body('booking_pay_with_balance'));
  });

  /** The lines that do something, in order. */
  const code = (text: string) =>
    text.split('\n').map((line) => line.trim()).filter((line) => line && !line.startsWith('--'));

  it.each(FUNCTIONS)('changes only the deposit line in %s', async (name) => {
    const after = code(await body(name));
    await bdb.db.exec(rollback());
    const before = code(await body(name));

    expect(after).toHaveLength(before.length);
    const changed = after.map((line, i) => [before[i]!, line] as const).filter(([a, b]) => a !== b);
    expect(changed).toHaveLength(1);
    expect(changed[0]![0]).toMatch(/^c_deposit_per_hour constant integer := 100;/);
    expect(changed[0]![1]).toMatch(/^c_deposit_per_hour constant integer := 50;/);
  });

  it.each([
    ['014 was never run', async () => { await bdb.db.exec(rollback()); await bdb.db.exec(undo014()); }],
    ['it is run twice', async () => {}],
    ['the payment function was changed on the database only', async () => {
      await bdb.db.exec(rollback());
      const { def } = await bdb.row<{ def: string }>(
        "SELECT pg_get_functiondef(oid) AS def FROM pg_proc WHERE proname = 'booking_pay_with_balance'",
      );
      const changed = def.replace('constant integer := 20', 'constant integer := 12');
      expect(changed).not.toBe(def);
      await bdb.db.exec(changed);
    }],
  ])('stops and changes nothing when %s', async (_case, arrange) => {
    await arrange();
    const before = await bodies();

    await expect(bdb.db.exec(migration())).rejects.toThrow(/Stopped, nothing changed/);
    await bdb.db.exec('ROLLBACK');

    expect(await bodies()).toEqual(before);
  });

  it('goes on after 014 is run again', async () => {
    await bdb.db.exec(rollback());
    await bdb.db.exec(undo014());
    await bdb.db.exec(redo014());
    await bdb.db.exec(migration());
    await expectRights();
    expect(await storedDeposits('d', 5, 2)).toEqual({ receipt: 100, balance: 100 });
  });
});
