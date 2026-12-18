/**
 * A real Postgres (PGlite, in-process) with the project's migrations applied.
 * Only the pieces Supabase provides are stubbed. Migration 008 (pg_cron) is skipped.
 */
import { readFileSync, readdirSync } from 'fs';
import { join } from 'path';
import { PGlite } from '@electric-sql/pglite';
import { btree_gist } from '@electric-sql/pglite/contrib/btree_gist';
import { DateTime } from 'luxon';
import { generateHourSlots } from '@/lib/slots/generate-day-slots';

export const STUDIO_ID = '00000000-0000-0000-0000-000000000001';

export const SUPABASE_STUBS = `
  CREATE ROLE anon NOLOGIN;
  CREATE ROLE authenticated NOLOGIN;
  CREATE ROLE service_role NOLOGIN BYPASSRLS;
  GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
  -- Supabase grants table access by default; row level security is the real gate.
  ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated, service_role;
  -- It also grants new functions and sequences, so a migration must take them away.
  ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON FUNCTIONS TO anon, authenticated, service_role;
  ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON SEQUENCES TO anon, authenticated, service_role;

  CREATE SCHEMA auth;
  CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS 'SELECT NULL::uuid';

  CREATE SCHEMA storage;
  CREATE TABLE storage.buckets (
    id text PRIMARY KEY, name text, public boolean,
    file_size_limit bigint, allowed_mime_types text[]
  );
  CREATE TABLE storage.objects (bucket_id text, name text);
  ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
  CREATE FUNCTION storage.foldername(name text) RETURNS text[]
    LANGUAGE sql AS 'SELECT string_to_array(name, ''/'')';
`;

/** The SQL of every migration a local database can run, in order. 008 needs pg_cron. */
export function migrationSql(): string[] {
  const dir = join(process.cwd(), 'supabase', 'migrations');
  return readdirSync(dir)
    .sort()
    .filter((file) => file.endsWith('.sql') && !file.startsWith('008'))
    .map((file) => readFileSync(join(dir, file), 'utf-8'));
}

/**
 * Empties booking and wallet data between tests. The wallet tables refuse removal, so
 * their triggers are switched off for this one statement. Only a test superuser can.
 */
export const RESET_SQL = `
  SET session_replication_role = replica;
  TRUNCATE wallet_entries, wallets, wallet_topups, notification_logs, refund_records,
           booking_audit_logs, payment_proofs, bookings, reel_orders CASCADE;
  SET session_replication_role = origin;`;

export async function createBookingDb() {
  const db = new PGlite({ extensions: { btree_gist } });
  await db.exec(SUPABASE_STUBS);
  for (const sql of migrationSql()) await db.exec(sql);

  /** Same shape as supabase.rpc(): named arguments, jsonb or scalar result. */
  async function rpc(name: string, args: Record<string, unknown> = {}) {
    const keys = Object.keys(args);
    const list = keys.map((key, i) => `${key} => $${i + 1}`).join(', ');
    try {
      const result = await db.query<{ result: unknown }>(
        `SELECT ${name}(${list}) AS result`,
        keys.map((key) => args[key]),
      );
      return { data: result.rows[0]!.result, error: null };
    } catch (err) {
      return { data: null, error: { message: String(err) } };
    }
  }

  async function row<T = Record<string, unknown>>(sql: string, params: unknown[] = []) {
    return (await db.query<T>(sql, params)).rows[0] as T;
  }

  async function reset() {
    await db.exec(RESET_SQL);
  }

  return { db, rpc, row, reset };
}

export type BookingDb = Awaited<ReturnType<typeof createBookingDb>>;

/** A bookable operating day `daysAhead` Cairo days from now (Fridays are skipped). */
export function futureDay(daysAhead = 5): string {
  let day = DateTime.now().setZone('Africa/Cairo').plus({ days: daysAhead });
  if (day.weekday === 5) day = day.plus({ days: 1 });
  return day.toISODate()!;
}

/** Every bookable one-hour start of an operating day, 08:00 Cairo onwards. */
export function dayHours(operatingDayDate: string): string[] {
  return generateHourSlots({ operatingDayDate, studioTimezone: 'Africa/Cairo' }).map(
    (slot) => slot.startUtc,
  );
}

/** `count` one-hour starts, beginning `from` hours after the day opens. */
export function futureHours(daysAhead = 5, from = 4, count = 2): string[] {
  return dayHours(futureDay(daysAhead)).slice(from, from + count);
}

export function createArgs(customerId: string, hourStarts: string[] = futureHours()) {
  return {
    p_studio_id: STUDIO_ID,
    p_customer_id: customerId,
    p_hour_starts: hourStarts,
    p_customer_name: 'Test Customer',
    p_customer_email: 'customer@example.com',
    p_customer_phone: '01012345678',
    p_locale: 'en',
  };
}

export type RpcData = Record<string, unknown> & { ok: boolean; error?: string };

export async function reserve(bdb: BookingDb, customerId: string, hourStarts?: string[]) {
  const { data, error } = await bdb.rpc('booking_create', createArgs(customerId, hourStarts));
  if (error) throw new Error(error.message);
  return data as RpcData & { booking_id: string };
}
export async function submitProof(bdb: BookingDb, bookingId: string, customerId: string) {
  const { data, error } = await bdb.rpc('booking_submit_proof', {
    p_booking_id: bookingId,
    p_customer_id: customerId,
    p_storage_path: `${bookingId}/${crypto.randomUUID()}.png`,
    p_file_name: 'receipt.png',
    p_mime_type: 'image/png',
    p_file_size: 1234,
  });
  if (error) throw new Error(error.message);
  return data as RpcData & { proof_id: string };
}
