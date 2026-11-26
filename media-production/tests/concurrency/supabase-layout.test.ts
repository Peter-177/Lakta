// AI-authored (Claude Code), feature 009.
/** Supabase keeps extensions in their own schema; migration 009 must work there too. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SUPABASE_STUBS, createArgs, futureHours, migrationSql } from '../helpers/booking-db';
import { startPgServer, type PgServer } from '../helpers/pg-server';

let server: PgServer;

beforeAll(async () => {
  server = await startPgServer({ migrate: false });
});

afterAll(async () => {
  await server?.stop();
});

describe('migrations on a Supabase-like layout', () => {
  it('puts btree_gist in "extensions" and still prevents overlaps', async () => {
    const client = await server.connect();
    await client.query(SUPABASE_STUBS);
    await client.query('CREATE SCHEMA extensions');
    for (const sql of migrationSql()) await client.query(sql);

    const extension = await client.query<{ schema: string }>(
      `SELECT n.nspname AS schema FROM pg_extension e JOIN pg_namespace n ON n.oid = e.extnamespace
       WHERE e.extname = 'btree_gist'`,
    );
    expect(extension.rows).toEqual([{ schema: 'extensions' }]);

    const create = async (customer: string) => {
      const args = createArgs(customer, futureHours());
      const keys = Object.keys(args) as (keyof typeof args)[];
      const list = keys.map((key, i) => `${key} => $${i + 1}`).join(', ');
      const result = await client.query<{ result: Record<string, unknown> }>(
        `SELECT booking_create(${list}) AS result`,
        keys.map((key) => args[key]),
      );
      return result.rows[0]!.result;
    };
    expect(await create('user_a')).toMatchObject({ ok: true });
    expect(await create('user_b')).toMatchObject({ error: 'SLOT_CONFLICT' });
  });
});
