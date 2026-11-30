/**
 * A temporary, real PostgreSQL for tests that need several connections (spec 009,
 * research R9). It uses the programs in PG_BIN to start its own server: its own data
 * folder, 127.0.0.1 only, a free port and a random password. It never connects to an
 * installed PostgreSQL service. AI-authored (Claude Code), feature 009.
 */
import { spawnSync } from 'child_process';
import { randomBytes } from 'crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { createServer } from 'net';
import { tmpdir } from 'os';
import { join } from 'path';
import { Client } from 'pg';
import { SUPABASE_STUBS, migrationSql } from './booking-db';

const HOST = '127.0.0.1';
const USER = 'test';
const DATABASE = 'app_test';

export interface PgServer {
  /** The server's temporary folder; removed by stop(). */
  folder: string;
  connect(options?: { password?: string }): Promise<Client>;
  /** Resolves once the connection is waiting for another transaction's lock. */
  waitUntilBlocked(client: Client): Promise<void>;
  stop(): Promise<void>;
}

function programs(): (name: string) => string {
  const bin = process.env.PG_BIN;
  const path = (name: string) => join(bin ?? '', process.platform === 'win32' ? `${name}.exe` : name);
  if (!bin || !existsSync(path('pg_ctl'))) {
    throw new Error(
      'Set PG_BIN to the PostgreSQL "bin" folder (the one holding pg_ctl), in the shell or in .env.local.',
    );
  }
  return path;
}

function run(program: string, args: string[], log?: string) {
  // No pipes: on Windows the started server would keep them open and the call would hang.
  const result = spawnSync(program, args, { stdio: 'ignore', windowsHide: true });
  if (result.status !== 0) {
    const detail = log && existsSync(log) ? `\n${readFileSync(log, 'utf-8').slice(-2000)}` : '';
    throw new Error(`${program} failed with status ${result.status}.${detail}`);
  }
}

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once('error', reject);
    probe.listen(0, HOST, () => {
      const { port } = probe.address() as { port: number };
      probe.close(() => resolve(port));
    });
  });
}

export async function startPgServer({ migrate = true } = {}): Promise<PgServer> {
  const program = programs();
  const folder = mkdtempSync(join(tmpdir(), 'pg-test-'));
  const data = join(folder, 'data');
  const log = join(folder, 'server.log');
  const password = randomBytes(24).toString('hex');
  const passwordFile = join(folder, 'password');
  const clients: Client[] = [];
  let running = false;
  let monitor: Client | null = null;

  const shutDown = () => {
    if (running) {
      spawnSync(program('pg_ctl'), ['stop', '-D', data, '-m', 'immediate', '-w'], { stdio: 'ignore' });
      running = false;
    }
    rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  };
  // A test run that is cut short must not leave a server behind.
  process.once('exit', shutDown);

  const stop = async () => {
    await Promise.all(clients.splice(0).map((client) => client.end().catch(() => {})));
    monitor = null;
    if (running) {
      run(program('pg_ctl'), ['stop', '-D', data, '-m', 'fast', '-w']);
      running = false;
    }
    shutDown();
    process.removeListener('exit', shutDown);
  };

  try {
    writeFileSync(passwordFile, password);
    run(program('initdb'), [
      '-D', data, '-U', USER, `--pwfile=${passwordFile}`,
      '--auth=scram-sha-256', '-E', 'UTF8', '--locale=C',
    ]);
    rmSync(passwordFile);

    const port = await freePort();
    run(
      program('pg_ctl'),
      ['start', '-D', data, '-l', log, '-w', '-o', `-p ${port} -c listen_addresses=${HOST}`],
      log,
    );
    running = true;

    const open = async (database: string, secret = password) => {
      const client = new Client({ host: HOST, port, user: USER, password: secret, database });
      client.on('error', () => {}); // the server going away must not crash the test run
      await client.connect();
      clients.push(client);
      return client;
    };

    const admin = await open('postgres');
    await admin.query(`CREATE DATABASE ${DATABASE}`);

    if (migrate) {
      const setup = await open(DATABASE);
      await setup.query(SUPABASE_STUBS);
      for (const sql of migrationSql()) await setup.query(sql);
      // scripts/mutation-check.ts removes one guard from this temporary server, to see a test fail.
      if (process.env.PG_MUTATION_FILE) {
        await setup.query(readFileSync(process.env.PG_MUTATION_FILE, 'utf-8')).catch((err: Error) => {
          throw new Error(`MUTATION_NOT_APPLIED: ${err.message}`);
        });
      }
    }

    return {
      folder,
      connect: (options) => open(DATABASE, options?.password),
      async waitUntilBlocked(client) {
        const { processID } = client as unknown as { processID: number };
        monitor ??= await open(DATABASE);
        for (let attempt = 0; attempt < 200; attempt++) {
          const result = await monitor.query(
            "SELECT 1 FROM pg_stat_activity WHERE pid = $1 AND wait_event_type = 'Lock'",
            [processID],
          );
          if (result.rowCount) return;
          // With a guard removed, a call that no longer waits must be judged by what it
          // does, not by the waiting: let the test go on to its assertions.
          if (process.env.PG_MUTATION_FILE && attempt === 40) return;
          await new Promise((done) => setTimeout(done, 25));
        }
        throw new Error('The connection never waited for a lock.');
      },
      stop,
    };
  } catch (err) {
    await stop().catch(() => {});
    throw err;
  }
}
