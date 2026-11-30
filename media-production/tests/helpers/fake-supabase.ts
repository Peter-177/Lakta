// AI-authored (Claude Code), feature 009.
/**
 * A stand-in for the part of supabase-js the app uses, running real SQL on the PGlite
 * database from `booking-db.ts`. Every call runs as `service_role`, like the app.
 *
 * It copies the PostgREST behaviour that tends to hide bugs: JSON-formatted results,
 * a row limit per request, and refusing an embed that has two possible relationships.
 * It is not PostgREST: the app still needs an end-to-end run against Supabase.
 */
import { randomUUID } from 'crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { BookingDb } from './booking-db';

interface Relation {
  table: string;
  /** SQL that links the embedded table (alias `e`) to the parent (alias `p`). */
  on: string;
  many: boolean;
  hint: string;
}

const RELATIONS: Record<string, Relation[]> = {
  bookings: [
    { table: 'booking_sessions', hint: 'booking_sessions_booking_fkey', on: 'e.booking_id = p.id', many: true },
    { table: 'payment_proofs', hint: 'payment_proofs_booking_id_fkey', on: 'e.booking_id = p.id', many: true },
    { table: 'payment_proofs', hint: 'bookings_current_proof_id_fkey', on: 'e.id = p.current_proof_id', many: false },
  ],
  refund_records: [
    { table: 'bookings', hint: 'refund_records_booking_id_fkey', on: 'e.id = p.booking_id', many: false },
  ],
};

interface DbError {
  code: string;
  message: string;
}

interface Result {
  data: unknown;
  error: DbError | null;
  count: number | null;
}

const IDENTIFIER = /^[a-z_][a-z0-9_]*$/;

function name(value: string): string {
  if (!IDENTIFIER.test(value)) throw new Error(`Unexpected identifier: ${value}`);
  return value;
}

/** Splits a select list on the commas that are not inside an embed. */
function splitColumns(list: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let current = '';
  for (const char of list) {
    if (char === '(') depth++;
    if (char === ')') depth--;
    if (char === ',' && depth === 0) {
      parts.push(current);
      current = '';
    } else current += char;
  }
  parts.push(current);
  return parts.map((part) => part.trim()).filter(Boolean);
}

function selectList(table: string, list: string): string {
  return splitColumns(list)
    .map((part) => {
      if (part === '*') return 'p.*';
      const embed = /^(?:(\w+):)?(\w+)(?:!(\w+))?\s*\((.*)\)$/s.exec(part);
      if (!embed) return `p.${name(part)}`;

      const [, alias, target, hint, columns] = embed;
      const matches = (RELATIONS[table] ?? []).filter(
        (r) => r.table === target && (!hint || r.hint === hint),
      );
      if (matches.length !== 1) {
        throw Object.assign(
          new Error(matches.length ? `Ambiguous relationship to ${target}` : `No relationship to ${target}`),
          { code: matches.length ? 'PGRST201' : 'PGRST200' },
        );
      }
      const relation = matches[0]!;
      const inner = splitColumns(columns!)
        .map((c) => (c === '*' ? 'e.*' : `e.${name(c)}`))
        .join(', ');
      const rows = `SELECT ${inner} FROM ${name(relation.table)} AS e WHERE ${relation.on}`;
      const value = relation.many
        ? `COALESCE((SELECT json_agg(row_to_json(x)) FROM (${rows}) AS x), '[]'::json)`
        : `(SELECT row_to_json(x) FROM (${rows}) AS x)`;
      return `${value} AS ${name(alias ?? target!)}`;
    })
    .join(', ');
}

export interface FakeSupabaseOptions {
  /** PostgREST returns at most this many rows per request. */
  maxRows?: number;
}

export function createFakeSupabase(bdb: BookingDb, options: FakeSupabaseOptions = {}) {
  /** Stored files, keyed by `bucket/path`. */
  const files = new Map<string, { bytes: Buffer; contentType: string }>();
  /** Operations to fail next, for example "rpc:booking_submit_proof" or "storage:upload". */
  const failures = new Map<string, { times: number; after: boolean; skip: number }>();
  const settings = { maxRows: options.maxRows ?? 1000, down: false };
  const calls: string[] = [];

  const lost: DbError = { code: 'NETWORK', message: 'connection lost' };

  /** Whether this call must fail, and whether the work happens first. */
  function takeFailure(operation: string): { after: boolean } | null {
    if (settings.down) return { after: false };
    const failure = failures.get(operation);
    if (!failure || failure.times <= 0) return null;
    if (failure.skip > 0) {
      failure.skip--;
      return null;
    }
    failure.times--;
    return failure;
  }

  async function asServer<T>(sql: string, params: unknown[]): Promise<T[]> {
    return bdb.db.transaction(async (tx) => {
      await tx.exec("SET LOCAL ROLE service_role; SET LOCAL TIME ZONE 'UTC'");
      return (await tx.query<T>(sql, params)).rows;
    });
  }

  const toError = (err: unknown): DbError => ({
    code: String((err as { code?: string }).code ?? 'UNKNOWN'),
    message: (err as Error).message,
  });

  class Query implements PromiseLike<Result> {
    private action: 'select' | 'insert' | 'update' = 'select';
    private columns = '*';
    private returning = false;
    private counted = false;
    private headOnly = false;
    private values: Record<string, unknown> = {};
    private filters: { sql: (param: (value: unknown) => string) => string }[] = [];
    private ordering: string[] = [];
    private limitTo: number | null = null;
    private offset = 0;
    private single: 'maybe' | 'one' | null = null;

    constructor(private table: string) {
      name(table);
    }

    select(columns = '*', opts: { count?: 'exact'; head?: boolean } = {}) {
      if (this.action === 'select') this.columns = columns;
      else {
        this.returning = true;
        this.columns = columns;
      }
      this.counted = opts.count === 'exact';
      this.headOnly = opts.head === true;
      return this;
    }

    insert(values: Record<string, unknown>) {
      this.action = 'insert';
      this.values = values;
      return this;
    }

    update(values: Record<string, unknown>) {
      this.action = 'update';
      this.values = values;
      return this;
    }

    private compare(column: string, operator: string, value: unknown) {
      this.filters.push({ sql: (param) => `p.${name(column)} ${operator} ${param(value)}` });
      return this;
    }

    eq(column: string, value: unknown) {
      return this.compare(column, '=', value);
    }

    gt(column: string, value: unknown) {
      return this.compare(column, '>', value);
    }

    gte(column: string, value: unknown) {
      return this.compare(column, '>=', value);
    }

    lt(column: string, value: unknown) {
      return this.compare(column, '<', value);
    }

    lte(column: string, value: unknown) {
      return this.compare(column, '<=', value);
    }

    in(column: string, values: readonly unknown[]) {
      this.filters.push({
        sql: (param) =>
          values.length ? `p.${name(column)} IN (${values.map(param).join(', ')})` : 'false',
      });
      return this;
    }

    order(column: string, opts: { ascending?: boolean } = {}) {
      this.ordering.push(`p.${name(column)} ${opts.ascending === false ? 'DESC' : 'ASC'}`);
      return this;
    }

    limit(count: number) {
      this.limitTo = count;
      return this;
    }

    range(from: number, to: number) {
      this.offset = from;
      this.limitTo = to - from + 1;
      return this;
    }

    maybeSingle() {
      this.single = 'maybe';
      return this;
    }

    private async run(): Promise<Result> {
      const operation = `${this.action}:${this.table}`;
      calls.push(operation);
      const failure = takeFailure(operation);
      if (failure && !failure.after) return { data: null, error: lost, count: null };

      try {
        const params: unknown[] = [];
        const param = (value: unknown) => `$${params.push(value)}`;
        const where = () =>
          this.filters.length ? ` WHERE ${this.filters.map((f) => f.sql(param)).join(' AND ')}` : '';

        let rows: unknown[] = [];
        let count: number | null = null;

        if (this.action === 'select') {
          if (this.counted) {
            const [total] = await asServer<{ n: number }>(
              `SELECT count(*)::integer AS n FROM ${this.table} AS p${where()}`,
              params,
            );
            count = total!.n;
            params.length = 0;
          }
          if (!this.headOnly) {
            const list = selectList(this.table, this.columns);
            const filter = where();
            const order = this.ordering.length ? ` ORDER BY ${this.ordering.join(', ')}` : '';
            const limit = Math.min(this.limitTo ?? settings.maxRows, settings.maxRows);
            const sql = `SELECT ${list} FROM ${this.table} AS p${filter}${order} LIMIT ${limit} OFFSET ${this.offset}`;
            rows = (await asServer<{ r: unknown }>(`SELECT row_to_json(q) AS r FROM (${sql}) AS q`, params)).map(
              (row) => row.r,
            );
          }
        } else {
          const entries = Object.entries(this.values).filter(([, value]) => value !== undefined);
          let sql: string;
          if (this.action === 'insert') {
            const keys = entries.map(([key]) => name(key)).join(', ');
            sql = `INSERT INTO ${this.table} AS p (${keys}) VALUES (${entries.map(([, v]) => param(v)).join(', ')})`;
          } else {
            const set = entries.map(([key, value]) => `${name(key)} = ${param(value)}`).join(', ');
            sql = `UPDATE ${this.table} AS p SET ${set}${where()}`;
          }
          const returned = this.returning ? selectList(this.table, this.columns) : '1 AS ignored';
          const result = await asServer<{ r: unknown }>(
            `WITH changed AS (${sql} RETURNING ${returned}) SELECT row_to_json(changed) AS r FROM changed`,
            params,
          );
          rows = this.returning ? result.map((row) => row.r) : [];
        }

        if (failure) return { data: null, error: lost, count: null };
        if (this.single) {
          if (rows.length > 1) return { data: null, error: { code: 'PGRST116', message: 'multiple rows' }, count };
          return { data: rows[0] ?? null, error: null, count };
        }
        return { data: this.headOnly ? null : rows, error: null, count };
      } catch (err) {
        return { data: null, error: toError(err), count: null };
      }
    }

    then<A = Result, B = never>(
      resolve?: ((value: Result) => A | PromiseLike<A>) | null,
      reject?: ((reason: unknown) => B | PromiseLike<B>) | null,
    ): PromiseLike<A | B> {
      return this.run().then(resolve, reject);
    }
  }

  async function rpc(fn: string, args: Record<string, unknown> = {}) {
    calls.push(`rpc:${fn}`);
    const failure = takeFailure(`rpc:${fn}`);
    if (failure && !failure.after) return { data: null, error: lost };
    try {
      const keys = Object.keys(args);
      const list = keys.map((key, i) => `${name(key)} => $${i + 1}`).join(', ');
      const [row] = await asServer<{ result: unknown }>(
        `SELECT to_json(${name(fn)}(${list})) AS result`,
        keys.map((key) => args[key]),
      );
      if (failure) return { data: null, error: lost };
      return { data: row!.result, error: null };
    } catch (err) {
      return { data: null, error: toError(err) };
    }
  }

  const storage = {
    from(bucket: string) {
      const key = (path: string) => `${bucket}/${path}`;
      return {
        async upload(path: string, bytes: Buffer, opts: { contentType: string; upsert?: boolean }) {
          if (takeFailure('storage:upload')) return { data: null, error: lost };
          if (files.has(key(path)) && !opts.upsert) {
            return { data: null, error: { code: '409', message: 'The resource already exists' } };
          }
          files.set(key(path), { bytes: Buffer.from(bytes), contentType: opts.contentType });
          return { data: { path }, error: null };
        },
        async download(path: string) {
          const file = files.get(key(path));
          if (takeFailure('storage:download') || !file) {
            return { data: null, error: { code: '404', message: 'Object not found' } };
          }
          return { data: new Blob([new Uint8Array(file.bytes)], { type: file.contentType }), error: null };
        },
        async remove(paths: string[]) {
          if (takeFailure('storage:remove')) return { data: null, error: lost };
          for (const path of paths) files.delete(key(path));
          return { data: [], error: null };
        },
      };
    },
  };

  const client = { from: (table: string) => new Query(table), rpc, storage };

  return {
    client: client as unknown as SupabaseClient,
    files,
    calls,
    settings,
    /** Fails the next `times` calls, after letting `skip` of them through. With `after`, the work happens and only the answer is lost. */
    failNext(operation: string, opts: { times?: number; after?: boolean; skip?: number } = {}) {
      failures.set(operation, { times: opts.times ?? 1, after: opts.after ?? false, skip: opts.skip ?? 0 });
    },
    /** Clears stored files, failures and booking data. */
    async reset() {
      files.clear();
      failures.clear();
      calls.length = 0;
      settings.down = false;
      settings.maxRows = options.maxRows ?? 1000;
      await bdb.reset();
    },
  };
}

export type FakeSupabase = ReturnType<typeof createFakeSupabase>;

/** A valid uuid for rows a test inserts directly. */
export const newId = () => randomUUID();
