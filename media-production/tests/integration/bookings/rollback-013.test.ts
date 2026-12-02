// @vitest-environment node
// AI-authored (Claude Code), feature 009. Security review (T077, H1).
import { readFileSync } from 'fs';
import { join } from 'path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createBookingDb, futureHours, reserve, submitProof, type BookingDb } from '../../helpers/booking-db';

const sql = (folder: string, file: string) =>
  readFileSync(join(process.cwd(), 'supabase', folder, file), 'utf-8');
const migration = () => sql('migrations', '013_one_open_order.sql');
const rollback = () => sql('rollbacks', '013_one_open_order_rollback.sql');

let bdb: BookingDb;

beforeEach(async () => {
  bdb = await createBookingDb();
  // 015 builds on 014 and 014 on 013, so they come off first, in that order.
  await bdb.db.exec(sql('rollbacks', '015_deposit_50_rollback.sql'));
  await bdb.db.exec(sql('rollbacks', '014_reservation_races_rollback.sql'));
}, 60_000);

afterEach(async () => {
  await bdb.db.close();
});

/** A second order while the first waits for review. */
async function secondOrder(customerId: string, day: number) {
  const first = await reserve(bdb, customerId, futureHours(day, 1));
  await submitProof(bdb, first.booking_id, customerId);
  return reserve(bdb, customerId, futureHours(day, 8));
}

/** Who may run booking_create: the server only, before and after. */
const rights = () =>
  bdb.row(
    `SELECT has_function_privilege('anon', oid, 'EXECUTE') AS anon,
            has_function_privilege('authenticated', oid, 'EXECUTE') AS signed_in,
            has_function_privilege('service_role', oid, 'EXECUTE') AS server
     FROM pg_proc WHERE proname = 'booking_create'`,
  );
const SERVER_ONLY = { anon: false, signed_in: false, server: true };

const body = async () =>
  (await bdb.row<{ f: string }>("SELECT prosrc AS f FROM pg_proc WHERE proname = 'booking_create'")).f;

describe('rollback of migration 013', () => {
  it('applies, rolls back and applies again, keeping the function to the server', async () => {
    expect(await secondOrder('user_a', 5)).toMatchObject({ error: 'EXISTING_PENDING_BOOKING' });
    expect(await rights()).toEqual(SERVER_ONLY);

    await bdb.db.exec(rollback());
    expect((await secondOrder('user_b', 6)).ok).toBe(true);
    expect(await rights()).toEqual(SERVER_ONLY);

    await bdb.db.exec(migration());
    expect(await secondOrder('user_c', 7)).toMatchObject({ error: 'EXISTING_PENDING_BOOKING' });
    expect(await rights()).toEqual(SERVER_ONLY);
  });

  // The new migration must change that one condition and nothing else of 009's function.
  it('differs from the function of 009 in that one condition only', async () => {
    const after = await body();
    await bdb.db.exec(rollback());
    const before = await body();

    const asWritten = sql('migrations', '009_hourly_multi_session.sql').replace(/\r\n/g, '\n');
    const normal = (text: string) => text.replace(/\r\n/g, '\n').trim();
    expect(asWritten).toContain(normal(before));
    expect(normal(after)).toBe(
      normal(before).replace(
        " AND status = 'awaiting_payment'\n",
        "\n    AND (status = 'awaiting_payment' OR (status = 'proof_uploaded' AND slot_end_utc > now()))\n",
      ),
    );
    expect(after).not.toBe(before);
  });
});
