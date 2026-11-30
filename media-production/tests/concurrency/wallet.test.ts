// AI-authored (Claude Code), feature 009.
/**
 * T041: every race in quickstart.md "Concurrency" (FR-017, SC-003), on real database
 * connections that have the application's rights. Each race runs once in a fixed order,
 * with the second side made to wait, and then many times freely. In every run the
 * balance must equal the history.
 */
import { randomUUID } from 'crypto';
import type { Client } from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createArgs, futureHours, RESET_SQL } from '../helpers/booking-db';
import { dataProblems } from '../helpers/db-invariants';
import { startPgServer, type PgServer } from '../helpers/pg-server';
import { payArgs, payBackArgs, topupArgs, type WalletData } from '../helpers/wallet-db';

const ROUNDS = 25;

let server: PgServer;
let owner: Client;
let first: Client;
let second: Client;

beforeAll(async () => {
  server = await startPgServer();
  owner = await server.connect();
  first = await server.connect();
  second = await server.connect();
  await first.query('SET ROLE service_role');
  await second.query('SET ROLE service_role');
});

afterAll(async () => {
  await server?.stop();
});

const reset = () => owner.query(RESET_SQL);

const ledgerIsRight = async () => expect(await dataProblems((sql) => owner.query(sql))).toEqual([]);

beforeEach(async () => {
  await reset();
});
afterEach(ledgerIsRight);

async function call(client: Client, name: string, args: Record<string, unknown>) {
  const keys = Object.keys(args);
  const list = keys.map((key, i) => `${key} => $${i + 1}`).join(', ');
  const result = await client.query<{ result: WalletData & Record<string, string & number> }>(
    `SELECT ${name}(${list}) AS result`,
    keys.map((key) => args[key]),
  );
  return result.rows[0]!.result;
}

const requestTopup = (client: Client, customer: string) => call(client, 'wallet_topup_request', topupArgs(customer));
const approve = (client: Client, topupId: string, amount: number, reference: string = randomUUID()) =>
  call(client, 'wallet_topup_approve', {
    p_topup_id: topupId, p_admin_id: 'admin_1', p_received_amount: amount, p_reference: reference,
  });

async function addMoney(customer: string, amount: number) {
  const request = await requestTopup(first, customer);
  expect(await approve(first, request.topup_id!, amount)).toMatchObject({ ok: true });
}

const pay = (client: Client, customer: string, hours: string[], over: Record<string, unknown> = {}) =>
  call(client, 'booking_pay_with_balance', payArgs(customer, hours, over));
const payBack = (client: Client, customer: string, amount: number, over: Record<string, unknown> = {}) =>
  call(client, 'wallet_pay_back', payBackArgs(customer, amount, over));
const cancel = (client: Client, bookingId: string, accepted: number) =>
  call(client, 'booking_cancel_balance', {
    p_booking_id: bookingId, p_customer_id: 'user_a', p_accepted_return: accepted, p_reason: null,
  });
const reserve = (client: Client, customer: string, hours: string[]) =>
  call(client, 'booking_create', createArgs(customer, hours));

const number = async (sql: string) => (await owner.query<{ n: number }>(sql)).rows[0]!.n;
const balance = (customer: string) =>
  number(`SELECT COALESCE((SELECT balance_egp FROM wallets WHERE customer_id = '${customer}'), 0) AS n`);
const entries = (type: string) => number(`SELECT count(*)::int AS n FROM wallet_entries WHERE type = '${type}'`);
const activeBookings = () =>
  number("SELECT count(*)::int AS n FROM bookings WHERE status IN ('awaiting_payment', 'proof_uploaded', 'confirmed')");

/** Runs `a` inside an open transaction, starts `b`, waits until `b` is blocked, then commits. */
async function whileHolding<A, B>(a: () => Promise<A>, b: () => Promise<B>): Promise<[A, B]> {
  await first.query('BEGIN');
  const resultA = await a();
  const pending = b();
  await server.waitUntilBlocked(second);
  await first.query('COMMIT');
  return [resultA, await pending];
}

/** Both sides at the same moment, many times, from a clean start each time. */
async function race(
  setUp: () => Promise<(readonly [() => Promise<WalletData>, () => Promise<WalletData>])>,
  check: (a: WalletData, b: WalletData) => Promise<void>,
) {
  for (let round = 0; round < ROUNDS; round++) {
    await reset();
    const [sideA, sideB] = await setUp();
    // Taking turns to start first lets each side win some rounds.
    const [a, b] = round % 2 === 0
      ? await Promise.all([sideA(), sideB()])
      : await Promise.all([sideB(), sideA()]).then(([y, x]) => [x, y] as const);
    await check(a, b);
    await ledgerIsRight();
  }
}

const winners = (...results: WalletData[]) => results.filter((r) => r.ok).length;
const loser = (...results: WalletData[]) => results.find((r) => !r.ok);

describe('two payments that together exceed the balance', () => {
  it('make the second wait for the first, then refuse it', async () => {
    await addMoney('user_a', 600);
    const [a, b] = await whileHolding(
      () => pay(first, 'user_a', futureHours(5)),
      () => pay(second, 'user_a', futureHours(6)),
    );
    expect(a.ok).toBe(true);
    expect(b).toMatchObject({ error: 'INSUFFICIENT_BALANCE', balance_egp: 200, total_egp: 400 });
  });

  it(`never take the balance below zero in ${ROUNDS} races`, async () => {
    await race(
      async () => {
        await addMoney('user_a', 600);
        return [() => pay(first, 'user_a', futureHours(5)), () => pay(second, 'user_a', futureHours(6))];
      },
      async (a, b) => {
        expect(winners(a, b)).toBe(1);
        expect(loser(a, b)).toMatchObject({ error: 'INSUFFICIENT_BALANCE' });
        expect(await balance('user_a')).toBe(200);
        expect(await activeBookings()).toBe(1);
      },
    );
  });
});

describe('two customers paying for overlapping hours', () => {
  it(`give one booking, and the other keeps their money, in ${ROUNDS} races`, async () => {
    await race(
      async () => {
        await addMoney('user_a', 600);
        await addMoney('user_b', 600);
        return [() => pay(first, 'user_a', futureHours(5, 4, 3)), () => pay(second, 'user_b', futureHours(5, 6, 3))];
      },
      async (a, b) => {
        expect(winners(a, b)).toBe(1);
        expect(loser(a, b)).toMatchObject({ error: 'SLOT_CONFLICT' });
        expect((await balance('user_a')) + (await balance('user_b'))).toBe(600);
        expect(await activeBookings()).toBe(1);
        expect(await entries('booking_payment')).toBe(1);
      },
    );
  });
});

describe('a balance payment against a receipt reservation of the same hours', () => {
  it('refuses the payment that waited for the reservation', async () => {
    await addMoney('user_a', 400);
    const [a, b] = await whileHolding(
      () => reserve(first, 'user_b', futureHours()),
      () => pay(second, 'user_a', futureHours()),
    );
    expect(a.ok).toBe(true);
    expect(b).toMatchObject({ error: 'SLOT_CONFLICT' });
    expect(await balance('user_a')).toBe(400);
  });

  it(`lets exactly one succeed in ${ROUNDS} races`, async () => {
    await race(
      async () => {
        await addMoney('user_a', 400);
        return [() => pay(first, 'user_a', futureHours()), () => reserve(second, 'user_b', futureHours())];
      },
      async (paid, reserved) => {
        expect(winners(paid, reserved)).toBe(1);
        expect(loser(paid, reserved)).toMatchObject({ error: 'SLOT_CONFLICT' });
        expect(await balance('user_a')).toBe(paid.ok ? 0 : 400);
        expect(await activeBookings()).toBe(1);
      },
    );
  });
});

describe('one payment request sent twice at once', () => {
  it('answers the copy that waited with the first result', async () => {
    await addMoney('user_a', 1000);
    const same = { p_request_id: randomUUID() };
    const [a, b] = await whileHolding(
      () => pay(first, 'user_a', futureHours(), same),
      () => pay(second, 'user_a', futureHours(), same),
    );
    expect(a.ok).toBe(true);
    expect(b).toEqual(a);
  });

  it(`books once and deducts once in ${ROUNDS} races`, async () => {
    await race(
      async () => {
        await addMoney('user_a', 1000);
        const same = { p_request_id: randomUUID() };
        return [() => pay(first, 'user_a', futureHours(), same), () => pay(second, 'user_a', futureHours(), same)];
      },
      async (a, b) => {
        expect(a).toMatchObject({ ok: true });
        expect(b).toEqual(a);
        expect(await balance('user_a')).toBe(600);
        expect(await activeBookings()).toBe(1);
        expect(await entries('booking_payment')).toBe(1);
      },
    );
  });
});

describe('two approvals of one request', () => {
  it(`add the money once in ${ROUNDS} races`, async () => {
    await race(
      async () => {
        const { topup_id } = await requestTopup(first, 'user_a');
        return [() => approve(first, topup_id!, 500, 'A-1'), () => approve(second, topup_id!, 500, 'A-2')];
      },
      async (a, b) => {
        expect(winners(a, b)).toBe(1);
        expect(loser(a, b)).toMatchObject({ error: 'ALREADY_DECIDED' });
        expect(await balance('user_a')).toBe(500);
      },
    );
  });
});

describe('two approvals of different requests with one reference', () => {
  const twoRequests = async () => {
    const a = await requestTopup(first, 'user_a');
    const b = await requestTopup(first, 'user_b');
    return [a.topup_id!, b.topup_id!] as const;
  };

  it('make the second wait, then refuse the reference', async () => {
    const [one, two] = await twoRequests();
    const [a, b] = await whileHolding(
      () => approve(first, one, 500, 'TRX-1'),
      () => approve(second, two, 500, 'trx-1 '),
    );
    expect(a.ok).toBe(true);
    expect(b).toEqual({ ok: false, error: 'REFERENCE_USED' });
    expect(await number("SELECT count(*)::int AS n FROM wallet_topups WHERE status = 'pending'")).toBe(1);
  });

  it(`credit it once in ${ROUNDS} races`, async () => {
    await race(
      async () => {
        const [one, two] = await twoRequests();
        return [() => approve(first, one, 500, 'TRX-1'), () => approve(second, two, 500, 'TRX-1')];
      },
      async (a, b) => {
        expect(winners(a, b)).toBe(1);
        expect(loser(a, b)).toMatchObject({ error: 'REFERENCE_USED' });
        expect((await balance('user_a')) + (await balance('user_b'))).toBe(500);
      },
    );
  });
});

describe('one customer asking for two top-ups at once', () => {
  it('keeps a single waiting request', async () => {
    const [a, b] = await whileHolding(
      () => requestTopup(first, 'user_a'),
      () => requestTopup(second, 'user_a'),
    );
    expect(b).toEqual({ ok: false, error: 'TOPUP_PENDING', existing_topup_id: a.topup_id });
  });
});

describe('two cancellations of one booking', () => {
  it(`return the money once in ${ROUNDS} races`, async () => {
    await race(
      async () => {
        await addMoney('user_a', 400);
        const { booking_id } = await pay(first, 'user_a', futureHours(10));
        return [() => cancel(first, booking_id!, 400), () => cancel(second, booking_id!, 400)];
      },
      async (a, b) => {
        expect(winners(a, b)).toBe(1);
        expect(loser(a, b)).toMatchObject({ error: 'BOOKING_NOT_CONFIRMED' });
        expect(await balance('user_a')).toBe(400);
        expect(await entries('cancellation_return')).toBe(1);
      },
    );
  });
});

describe('a pay-back against a payment', () => {
  it('refuses the pay-back that waited for the payment', async () => {
    await addMoney('user_a', 500);
    const [a, b] = await whileHolding(
      () => pay(first, 'user_a', futureHours()),
      () => payBack(second, 'user_a', 500),
    );
    expect(a.ok).toBe(true);
    expect(b).toMatchObject({ error: 'INSUFFICIENT_BALANCE', balance_egp: 100 });
  });

  it(`never takes the balance below zero in ${ROUNDS} races`, async () => {
    await race(
      async () => {
        await addMoney('user_a', 500);
        return [() => pay(first, 'user_a', futureHours()), () => payBack(second, 'user_a', 500)];
      },
      async (paid, returned) => {
        expect(winners(paid, returned)).toBe(1);
        expect(loser(paid, returned)).toMatchObject({ error: 'INSUFFICIENT_BALANCE' });
        expect(await balance('user_a')).toBe(paid.ok ? 100 : 0);
      },
    );
  });
});

describe('one pay-back request sent twice at once', () => {
  it(`records it once in ${ROUNDS} races`, async () => {
    await race(
      async () => {
        await addMoney('user_a', 900);
        const same = { p_request_id: randomUUID(), p_reference: 'OUT-1' };
        return [() => payBack(first, 'user_a', 300, same), () => payBack(second, 'user_a', 300, same)];
      },
      async (a, b) => {
        expect(a).toEqual({ ok: true, balance_egp: 600 });
        expect(b).toEqual(a);
        expect(await entries('pay_back')).toBe(1);
      },
    );
  });
});

// A cancellation frees hours and adds money; a payment takes both. If each held what
// the other needs, the database would stop one with "deadlock detected" (an error here).
describe('a customer cancelling while paying for the same hours', () => {
  const booked = async () => {
    await addMoney('user_a', 800);
    return (await pay(first, 'user_a', futureHours(10))).booking_id!;
  };

  it('lets the payment that waited take the freed hours', async () => {
    const id = await booked();
    const [a, b] = await whileHolding(
      () => cancel(first, id, 400),
      () => pay(second, 'user_a', futureHours(10)),
    );
    expect([a.ok, b.ok]).toEqual([true, true]);
  });

  it(`never deadlocks in ${ROUNDS * 4} races`, async () => {
    for (let pass = 0; pass < 4; pass++) {
      await race(
        async () => {
          const id = await booked();
          return [() => cancel(first, id, 400), () => pay(second, 'user_a', futureHours(10))];
        },
        async (cancelled, paid) => {
          expect(cancelled).toMatchObject({ ok: true });
          if (!paid.ok) expect(paid).toMatchObject({ error: 'SLOT_CONFLICT' });
          expect(await balance('user_a')).toBe(paid.ok ? 400 : 800);
        },
      );
    }
  });
});
