// AI-authored (Claude Code), feature 009.
import { existsSync } from 'fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startPgServer, type PgServer } from '../helpers/pg-server';

let server: PgServer;

beforeAll(async () => {
  server = await startPgServer();
});

afterAll(async () => {
  await server?.stop();
});

describe('temporary PostgreSQL server', () => {
  it('has the project migrations applied', async () => {
    const client = await server.connect();
    const result = await client.query<{ name: string }>(
      "SELECT tablename AS name FROM pg_tables WHERE schemaname = 'public'",
    );

    expect(result.rows.map((r) => r.name)).toEqual(expect.arrayContaining(['bookings', 'studios']));
  });

  it('listens on this computer only', async () => {
    const client = await server.connect();
    const result = await client.query<{ listen_addresses: string }>('SHOW listen_addresses');

    expect(result.rows[0]!.listen_addresses).toBe('127.0.0.1');
  });

  it('refuses a connection without the password', async () => {
    await expect(server.connect({ password: 'wrong' })).rejects.toThrow(/password/i);
  });

  it('lets one connection wait for another', async () => {
    const first = await server.connect();
    const second = await server.connect();
    await first.query('CREATE TABLE smoke (id int PRIMARY KEY, n int)');
    await first.query('INSERT INTO smoke VALUES (1, 0)');

    await first.query('BEGIN');
    await first.query('UPDATE smoke SET n = n + 1 WHERE id = 1');
    let secondFinished = false;
    const waiting = second.query('UPDATE smoke SET n = n + 1 WHERE id = 1').then(() => {
      secondFinished = true;
    });
    await server.waitUntilBlocked(second);

    expect(secondFinished).toBe(false);
    await first.query('COMMIT');
    await waiting;
    const result = await first.query<{ n: number }>('SELECT n FROM smoke');
    expect(result.rows[0]!.n).toBe(2);
  });

  it('removes its files when stopped', async () => {
    const other = await startPgServer({ migrate: false });
    const folder = other.folder;
    expect(existsSync(folder)).toBe(true);

    await other.stop();

    expect(existsSync(folder)).toBe(false);
    await expect(other.connect()).rejects.toThrow();
  });
});
