// @vitest-environment node
// AI-authored (Claude Code), feature 010.
/**
 * With Supabase sign-in, anyone with a Google account holds a database role, `authenticated`,
 * and the public key. Everything must still go through the site's server. The owner runs the
 * same query on the real database.
 */
import { readFileSync } from 'fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { createBookingDb, type BookingDb } from '../../helpers/booking-db';

let bdb: BookingDb;
const problems = async () =>
  (await bdb.db.query(readFileSync('supabase/checks/public_access.sql', 'utf-8'))).rows;

beforeAll(async () => {
  bdb = await createBookingDb();
}, 60_000);

describe('what a signed-in person can reach without the site', () => {
  it('is nothing after the migrations', async () => {
    expect(await problems()).toEqual([]);
  });

  it('would be reported if a policy, an open table or an open function appeared', async () => {
    await bdb.db.exec(`
      CREATE TABLE public.left_open (id int);
      CREATE POLICY anyone ON storage.objects FOR SELECT TO authenticated USING (true);
      CREATE FUNCTION public.owner_power() RETURNS int LANGUAGE sql SECURITY DEFINER AS 'SELECT 1';
    `);
    expect((await problems()).map((row) => (row as { problem: string }).problem)).toEqual([
      'a function with the owner\'s rights, open to anon',
      'a function with the owner\'s rights, open to authenticated',
      'a policy opens rows or files',
      'a table without row level security',
    ]);
  });
});
