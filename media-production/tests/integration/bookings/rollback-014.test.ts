// @vitest-environment node
// AI-authored (Claude Code). Concurrency Gaps 1 and 2.
import { readFileSync } from 'fs';
import { join } from 'path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createBookingDb, futureHours, reserve, type BookingDb } from '../../helpers/booking-db';
import { addMoney, pay } from '../../helpers/wallet-db';

const sql = (folder: string, file: string) =>
  readFileSync(join(process.cwd(), 'supabase', folder, file), 'utf-8').replace(/\r\n/g, '\n');
const migration = () => sql('migrations', '014_reservation_races.sql');
const rollback = () => sql('rollbacks', '014_reservation_races_rollback.sql');
const undo013 = () => sql('rollbacks', '013_one_open_order_rollback.sql');
const redo013 = () => sql('migrations', '013_one_open_order.sql');

const FUNCTIONS = ['booking_create', 'booking_pay_with_balance'] as const;
type Name = (typeof FUNCTIONS)[number];

let bdb: BookingDb;

beforeEach(async () => {
  bdb = await createBookingDb();
  // 015 builds on 014, so it comes off first.
  await bdb.db.exec(sql('rollbacks', '015_deposit_50_rollback.sql'));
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

/** Both ways of booking still work. */
async function bothBook(day: number) {
  expect((await reserve(bdb, `receipt_${day}`, futureHours(day, 1))).ok).toBe(true);
  await addMoney(bdb, `wallet_${day}`, 1000);
  expect((await pay(bdb, `wallet_${day}`, futureHours(day, 8))).ok).toBe(true);
}

describe('rollback of migration 014', () => {
  it('applies, rolls back and applies again, keeping both functions as they were run', async () => {
    const fixed = await bodies();
    await expectRights();
    await bothBook(5);

    await bdb.db.exec(rollback());
    expect(await bodies()).not.toEqual(fixed);
    await expectRights();
    await bothBook(6);

    await bdb.db.exec(migration());
    expect(await bodies()).toEqual(fixed);
    await expectRights();
    await bothBook(7);
  });

  it('rolls back to the functions of 013 and 011', async () => {
    await bdb.db.exec(rollback());
    expect(sql('migrations', '013_one_open_order.sql')).toContain(await body('booking_create'));
    expect(sql('migrations', '011_wallet.sql')).toContain(await body('booking_pay_with_balance'));
  });

  /** The lines that do something, in order, without the ones that moved or are new. */
  const code = (text: string) =>
    text.split('\n').map((line) => line.trim()).filter((line) => line && !line.startsWith('--'));
  const EXPIRY = 'PERFORM booking_expire_overdue();';
  const STARTED = [
    'IF v_starts[1] <= clock_timestamp() THEN',
    "RETURN jsonb_build_object('ok', false, 'error', 'SLOT_IN_PAST');",
    'END IF;',
  ];

  it.each(FUNCTIONS)('moves the expiry below the locks in %s and changes no other step', async (name) => {
    const after = code(await body(name));
    await bdb.db.exec(rollback());
    const before = code(await body(name));

    const studioLock = after.indexOf('PERFORM pg_advisory_xact_lock(hashtextextended(p_studio_id::text, 1));');
    expect(after.indexOf(EXPIRY)).toBeGreaterThan(studioLock);
    expect(before.indexOf(EXPIRY)).toBeLessThan(
      before.indexOf('PERFORM pg_advisory_xact_lock(hashtextextended(p_customer_id, 0));'),
    );
    expect(after.filter((line) => line === EXPIRY)).toHaveLength(1);

    const rest = [...after];
    if (name === 'booking_create') {
      const at = rest.indexOf(STARTED[0]!);
      expect(rest.splice(at, 3)).toEqual(STARTED);
      expect(at).toBeGreaterThan(studioLock);
    }
    const withoutExpiry = (lines: string[]) => lines.filter((line) => line !== EXPIRY);
    expect(withoutExpiry(rest)).toEqual(withoutExpiry(before));
  });

  it.each([
    ['013 was never run', async () => { await bdb.db.exec(rollback()); await bdb.db.exec(undo013()); }],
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

  it('goes on after 013 is run again', async () => {
    await bdb.db.exec(rollback());
    await bdb.db.exec(undo013());
    await bdb.db.exec(redo013());
    await bdb.db.exec(migration());
    await expectRights();
    await bothBook(5);
  });
});
