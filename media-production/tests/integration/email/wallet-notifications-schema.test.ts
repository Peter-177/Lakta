// @vitest-environment node
// AI-authored (Claude Code), feature 009.
/** T042: an email record belongs to a booking or to a top-up (migration 012). */
import { randomUUID } from 'crypto';
import { readFileSync } from 'fs';
import { join } from 'path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createBookingDb, reserve, type BookingDb } from '../../helpers/booking-db';
import { requestTopup } from '../../helpers/wallet-db';

let bdb: BookingDb;
let bookingId: string;
let topupId: string;

beforeAll(async () => {
  bdb = await createBookingDb();
}, 60_000);

beforeEach(async () => {
  await bdb.reset();
  bookingId = (await reserve(bdb, 'user_a')).booking_id;
  topupId = (await requestTopup(bdb, 'user_a')).topup_id;
});

afterAll(async () => {
  await bdb.db.close();
});

const TOPUP_TYPES = ['admin_topup_requested', 'customer_topup_approved', 'customer_topup_rejected'];

const insert = (type: string, booking: string | null, topup: string | null) =>
  bdb.db.query(
    `INSERT INTO notification_logs (booking_id, topup_id, notification_type, status)
     VALUES ($1, $2, $3, 'pending')`,
    [booking, topup, type],
  );

describe('notification_logs after migration 012', () => {
  it.each(TOPUP_TYPES)('records %s against its top-up request', async (type) => {
    await insert(type, null, topupId);
  });

  it('still records booking emails against their booking', async () => {
    await insert('customer_confirmed', bookingId, null);
  });

  it('needs exactly one of the two', async () => {
    await expect(insert('customer_confirmed', null, null)).rejects.toThrow(/chk_notification_subject/);
    await expect(insert('admin_topup_requested', bookingId, topupId)).rejects.toThrow(/chk_notification_subject/);
  });

  it('needs a real top-up request', async () => {
    await expect(insert('admin_topup_requested', null, randomUUID())).rejects.toThrow(/topup_id_fkey/);
  });

  it('lets the server write these records', async () => {
    await bdb.db.transaction(async (tx) => {
      await tx.exec('SET LOCAL ROLE service_role');
      await tx.query(
        "INSERT INTO notification_logs (topup_id, notification_type, status) VALUES ($1, 'customer_topup_approved', 'pending')",
        [topupId],
      );
    });
  });
});

describe('rollback of migration 012', () => {
  const read = (folder: string, file: string) =>
    readFileSync(join(process.cwd(), 'supabase', folder, file), 'utf-8');
  const rollback = () => read('rollbacks', '012_wallet_notifications_rollback.sql');
  const migration = () => read('migrations', '012_wallet_notifications.sql');

  const hasTopupColumn = async () =>
    (
      await bdb.row<{ found: boolean }>(
        `SELECT EXISTS (SELECT 1 FROM information_schema.columns
                        WHERE table_name = 'notification_logs' AND column_name = 'topup_id') AS found`,
      )
    ).found;

  it('refuses while a top-up email is recorded, and changes nothing', async () => {
    await insert('admin_topup_requested', null, topupId);

    await expect(bdb.db.exec(rollback())).rejects.toThrow(/Rollback refused/);
    await bdb.db.exec('ROLLBACK');

    expect(await hasTopupColumn()).toBe(true);
  });

  it('rolls back and applies again', async () => {
    await insert('customer_confirmed', bookingId, null);

    await bdb.db.exec(rollback());
    expect(await hasTopupColumn()).toBe(false);
    await expect(
      bdb.db.query("INSERT INTO notification_logs (notification_type, status) VALUES ('customer_confirmed', 'pending')"),
    ).rejects.toThrow(/null value/);

    await bdb.db.exec(migration());
    expect(await hasTopupColumn()).toBe(true);
    await insert('customer_topup_rejected', null, topupId);
  });
});
