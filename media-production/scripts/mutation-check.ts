// AI-authored (Claude Code), feature 009.
/**
 * Removes one database guard at a time, ON THE TEMPORARY TEST SERVER ONLY, and runs the
 * race tests. A guard whose removal makes no test fail is not proven by these tests.
 *
 *   npx tsx scripts/mutation-check.ts            all guards, after a run with none removed
 *   npx tsx scripts/mutation-check.ts studio     only the guards whose name has "studio"
 */
import { spawnSync } from 'child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';

const CREATE = 'booking_create(uuid,text,timestamptz[],text,text,text,text)';
const PAY = 'booking_pay_with_balance(uuid,text,timestamptz[],text,text,text,text,integer,uuid)';

const quote = (text: string) => `$q$${text}$q$`;

/** Rewrites one function. `from` must be in it exactly once. */
const edit = (signature: string, from: string, to: string) => `
DO $mutation$
DECLARE
  def text := replace(pg_get_functiondef(${quote(signature)}::regprocedure), E'\\r\\n', E'\\n');
BEGIN
  IF (length(def) - length(replace(def, ${quote(from)}, ''))) <> length(${quote(from)}) THEN
    RAISE EXCEPTION 'not found exactly once in %', ${quote(signature)};
  END IF;
  EXECUTE replace(def, ${quote(from)}, ${quote(to)});
END
$mutation$;`;

/** Takes one lock clause out of the statement that has it. */
const unlock = (signature: string, statement: string, clause = ' FOR UPDATE') =>
  edit(signature, `${statement}${clause}`, statement);

const customerLock = 'PERFORM pg_advisory_xact_lock(hashtextextended(p_customer_id, 0));';
const studioLock = 'PERFORM pg_advisory_xact_lock(hashtextextended(p_studio_id::text, 1));';
const bookingRow = 'SELECT * INTO v_booking FROM bookings WHERE id = p_booking_id';
const walletRow = 'SELECT balance_egp INTO v_balance FROM wallets WHERE customer_id = p_customer_id';

const EXPIRY = 'PERFORM booking_expire_overdue();';

/** Puts the expiry back above the locks, as it was before migration 014. */
const expiryFirst = (signature: string) =>
  edit(signature, EXPIRY, '') + edit(signature, customerLock, `${EXPIRY}\n  ${customerLock}`);

/** The groups that force an order with a booking lock, and test migration 014. */
const GATED = '(overdue hold|starts while the request waits)';
// These two groups use a booking lock as the way to force an order, so removing that
// lock would fail them without showing any harm.
const NOT_GATED = `^(?!.*${GATED})`;

const MUTATIONS: [name: string, sql: string, tests?: string][] = [
  ['overlap constraint', 'ALTER TABLE booking_sessions DROP CONSTRAINT booking_sessions_no_overlap;'],
  ['create: customer lock', edit(CREATE, customerLock, '')],
  ['create: studio lock', edit(CREATE, studioLock, '')],
  ['pay: customer lock', edit(PAY, customerLock, '')],
  ['pay: studio lock', edit(PAY, studioLock, '')],
  ['pay: wallet row lock', unlock(PAY, walletRow)],
  ['pay: price row lock', unlock(PAY, 'SELECT hour_price_egp INTO v_price FROM studios WHERE id = p_studio_id', ' FOR SHARE')],
  [
    'pay: second repeat check',
    edit(
      PAY,
      `-- A second copy of the request that waited here finds the first one's booking.
  v_repeat := wallet_payment_repeat(p_request_id, p_customer_id, v_hours, p_expected_total);`,
      'v_repeat := NULL;',
    ),
  ],
  ['expiry: skip locked', edit('booking_expire_overdue()', ' SKIP LOCKED', '')],
  ['upload: booking row lock', unlock('booking_submit_proof(uuid,text,text,text,text,integer)', bookingRow)],
  ['confirm: booking row lock', unlock('booking_confirm(uuid,text,uuid)', bookingRow)],
  ['reject: booking row lock', unlock('booking_reject(uuid,text,uuid,text)', bookingRow)],
  ['cancel receipt: booking row lock', unlock('booking_cancel(uuid,text,text,text,text)', bookingRow)],
  ['cancel balance: booking row lock', unlock('booking_cancel_balance(uuid,text,integer,text)', bookingRow)],
  ['cancel balance: wallet row lock', unlock('booking_cancel_balance(uuid,text,integer,text)', walletRow)],
  [
    'refund: refund row lock',
    unlock('refund_complete(uuid,text,text)', 'SELECT * INTO v_refund FROM refund_records WHERE id = p_refund_id'),
  ],
  [
    'top-up approve: request row lock',
    unlock('wallet_topup_approve(uuid,text,integer,text)', 'SELECT * INTO v_topup FROM wallet_topups WHERE id = p_topup_id'),
  ],
  [
    'top-up reject: request row lock',
    unlock('wallet_topup_reject(uuid,text,text)', 'SELECT status INTO v_status FROM wallet_topups WHERE id = p_topup_id'),
  ],
  [
    'top-up request: customer lock',
    edit(
      'wallet_topup_request(text,text,text,text,integer,text,text,text,integer)',
      'PERFORM pg_advisory_xact_lock(hashtextextended(p_customer_id, 2));',
      '',
    ),
  ],
  ['pay-back: wallet row lock', unlock('wallet_pay_back(text,text,integer,text,text,uuid)', walletRow)],
  [
    'wallet entry: wallet row lock',
    unlock('wallet_entry_prepare()', 'SELECT balance_egp INTO v_balance FROM wallets WHERE customer_id = NEW.customer_id'),
  ],
  ['index: one waiting top-up', 'DROP INDEX idx_one_pending_topup_per_customer;'],
  ['index: top-up reference', 'DROP INDEX idx_topup_reference;'],
  ['index: pay-back reference', 'DROP INDEX idx_pay_back_reference;'],
  ['index: payment request id', 'DROP INDEX idx_bookings_client_request;'],
  ['index: pay-back request id', 'DROP INDEX idx_entry_request_id;'],
  ['index: one entry per top-up', 'DROP INDEX idx_one_entry_per_topup;'],
  ['index: one entry per booking and type', 'DROP INDEX idx_one_entry_per_booking_and_type;'],
  ['index: one pending refund', 'DROP INDEX idx_one_pending_refund_per_booking;'],
  ['index: one unpaid order per customer', 'DROP INDEX idx_one_active_booking_per_customer;'],
  ['create: expiry above the locks', expiryFirst(CREATE), GATED],
  ['pay: expiry above the locks', expiryFirst(PAY), GATED],
  [
    'create: started-hour check removed',
    edit(CREATE, 'IF v_starts[1] <= clock_timestamp() THEN', 'IF false AND v_starts[1] <= clock_timestamp() THEN'),
    GATED,
  ],
];

const folder = mkdtempSync(join(tmpdir(), 'pg-mutation-'));

/** Runs the race tests, stopping at the first failure. */
function runTests(mutationFile?: string, tests?: string) {
  const result = spawnSync(
    process.execPath,
    [
      join('node_modules', 'vitest', 'vitest.mjs'), 'run', '--config', 'vitest.concurrency.config.ts',
      'booking-overlap', 'wallet', 'edge-cases', '--bail=1',
      ...(tests ? ['--testNamePattern', tests] : []),
    ],
    {
      encoding: 'utf-8',
      maxBuffer: 64 * 1024 * 1024,
      env: { ...process.env, NO_COLOR: '1', PG_MUTATION_FILE: mutationFile ?? '' },
    },
  );
  const output = `${result.stdout}\n${result.stderr}`;
  const lines = output.split('\n');
  const test = lines.find((line) => /^\s+(×|✗)\s/.test(line))?.trim()
    ?? lines.find((line) => line.includes(' FAIL '))?.trim();
  // The first line that says what went wrong: an assertion or a database error.
  const reason = lines.find((line) => /AssertionError|^(Serialized )?Error:|^error:|→/.test(line.trim()))?.trim();
  return { passed: result.status === 0, output, failed: `${test ?? '(no test line found)'}\n               ${reason ?? ''}` };
}

const only = process.argv[2];
const chosen = MUTATIONS.filter(([name]) => !only || name.includes(only));
let broken = false;

try {
  if (!only) {
    const control = runTests();
    if (!control.passed) throw new Error(`The tests fail with nothing removed:\n${control.output.slice(-3000)}`);
    console.log('control (nothing removed): all tests pass');
  }
  for (const [name, sql, tests] of chosen) {
    const file = join(folder, 'mutation.sql');
    writeFileSync(file, sql);
    const run = runTests(file, tests ?? NOT_GATED);
    if (run.output.includes('MUTATION_NOT_APPLIED')) {
      broken = true;
      console.log(`NOT APPLIED  ${name}: ${run.output.match(/MUTATION_NOT_APPLIED:.*/)?.[0]}`);
    } else if (run.passed) {
      console.log(`SURVIVED     ${name}`);
    } else {
      console.log(`CAUGHT       ${name}  <-  ${run.failed}`);
    }
  }
} finally {
  rmSync(folder, { recursive: true, force: true });
}
process.exit(broken ? 1 : 0);
