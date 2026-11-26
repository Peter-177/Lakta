// @vitest-environment node
// AI-authored (Claude Code), feature 009.
/** The notification table must hold what the email code records (006, 009 migration 010). */
import { readFileSync } from 'fs';
import { join } from 'path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createBookingDb, reserve, type BookingDb } from '../../helpers/booking-db';

let bdb: BookingDb;
let bookingId: string;

beforeAll(async () => {
  bdb = await createBookingDb();
}, 60_000);

beforeEach(async () => {
  await bdb.reset();
  bookingId = (await reserve(bdb, 'user_a')).booking_id;
});

afterAll(async () => {
  await bdb.db.close();
});

const columns = async () =>
  (
    await bdb.db.query<{ column_name: string }>(
      "SELECT column_name FROM information_schema.columns WHERE table_name = 'notification_logs'",
    )
  ).rows.map((r) => r.column_name);

const retryIndex = async () =>
  (
    await bdb.row<{ indexdef: string }>(
      "SELECT indexdef FROM pg_indexes WHERE indexname = 'idx_notification_logs_retry'",
    )
  ).indexdef;

/** The fields sendNotification() saves before sending. */
const insertPending = (locale = 'en') =>
  bdb.row<{ id: string; updated_at: Date }>(
    `INSERT INTO notification_logs
       (booking_id, notification_type, status, recipient_email, subject, customer_locale,
        attempt_number, parent_id, first_attempt_at, is_retry_eligible)
     VALUES ($1, 'customer_confirmed', 'pending', 'a@example.com', 'Confirmed', $2, 1, NULL, now(), false)
     RETURNING id, updated_at`,
    [bookingId, locale],
  );

describe('notification_logs after migration 010', () => {
  it('stores a pending row and its outcome', async () => {
    const row = await insertPending();
    expect(row.updated_at).toBeInstanceOf(Date);

    await bdb.db.query(
      `UPDATE notification_logs SET status = 'failed', is_retry_eligible = true,
         next_retry_at = now() + interval '5 minutes', error_message = 'Resend replied 429',
         updated_at = now() WHERE id = $1`,
      [row.id],
    );
    await bdb.db.query(
      "UPDATE notification_logs SET status = 'sent', resend_email_id = 'abc', sent_at = now() WHERE id = $1",
      [row.id],
    );
  });

  it('accepts a record with no recipient, as a failure must be recorded (006 FR-011)', async () => {
    await bdb.db.query(
      `INSERT INTO notification_logs (booking_id, notification_type, status, error_message)
       VALUES ($1, 'admin_proof_uploaded', 'failed', 'No recipient address')`,
      [bookingId],
    );
  });

  it('allows only Arabic or English', async () => {
    await expect(insertPending('fr')).rejects.toThrow(/check constraint/);
  });

  it('indexes the rows that wait for a retry', async () => {
    const definition = await retryIndex();

    expect(definition).toMatch(/next_retry_at/);
    expect(definition).toMatch(/'failed'/);
    expect(definition).toMatch(/is_retry_eligible/);
    expect(definition).not.toMatch(/failed_rate_limited/);
  });

  it('rolls back and applies again', async () => {
    const read = (folder: string, file: string) =>
      readFileSync(join(process.cwd(), 'supabase', folder, file), 'utf-8');
    await bdb.db.query('TRUNCATE notification_logs');

    await bdb.db.exec(read('rollbacks', '010_email_log_alignment_rollback.sql'));
    expect(await columns()).not.toContain('recipient_email');
    expect(await retryIndex()).toMatch(/failed_rate_limited/);

    await bdb.db.exec(read('migrations', '010_email_log_alignment.sql'));
    expect(await columns()).toEqual(
      expect.arrayContaining(['recipient_email', 'subject', 'customer_locale', 'updated_at']),
    );
  });
});
