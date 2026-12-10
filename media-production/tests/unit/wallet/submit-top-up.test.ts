// @vitest-environment node
// AI-authored (Claude Code), feature 009.
/** T047: a customer asks to add money (User Story 1). The balance never changes here. */
import { revalidatePath } from 'next/cache';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { submitTopUp } from '@/lib/wallet/submit-top-up';
import { queueTopUpNotification } from '@/lib/email/notify-wallet';
import { createAppDb, type AppDb } from '../../helpers/app-db';
import { balanceOf, requestTopup } from '../../helpers/wallet-db';

const CUSTOMER = 'user_clerk_customer';
const person = vi.hoisted(() => ({
  userId: null as string | null,
  /** Runs after the early checks and before the file is stored. */
  beforeStore: null as null | (() => Promise<void>),
}));

vi.mock('@/lib/supabase/server', async () => (await import('../../helpers/app-db')).supabaseServerMock);
vi.mock('@/lib/auth/session', () => ({
  auth: async () => ({ userId: person.userId }),
  currentUser: async () => {
    await person.beforeStore?.();
    return {
      id: person.userId,
      firstName: 'Mona',
      lastName: 'Adel',
      primaryEmailAddress: { emailAddress: 'mona@example.com' },
      emailAddresses: [{ emailAddress: 'mona@example.com' }],
    };
  },
}));
vi.mock('@/lib/email/notify-wallet', () => ({ queueTopUpNotification: vi.fn() }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));

// A real 1x1 PNG, so the content check runs for real.
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);
const receipt = () => new File([PNG], 'receipt.png', { type: 'image/png' });

let app: AppDb;

function form(over: { amount?: string; file?: File | null; locale?: string } = {}) {
  const data = new FormData();
  const { amount = '1000', file = receipt(), locale = 'en' } = over;
  data.append('amount', amount);
  data.append('locale', locale);
  if (file) data.append('file', file);
  return data;
}

const requests = async () =>
  (await app.db.query<Record<string, unknown>>('SELECT * FROM wallet_topups ORDER BY created_at')).rows;
const storedPaths = () => [...app.fake.files.keys()];

beforeAll(async () => {
  app = await createAppDb();
}, 60_000);

beforeEach(async () => {
  vi.clearAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  await app.fake.reset();
  person.userId = CUSTOMER;
  person.beforeStore = null;
  vi.stubEnv('WALLET_ENABLED', 'true');
});

describe('submitTopUp: an accepted request', () => {
  it('saves one waiting request with a private receipt, and leaves the balance alone', async () => {
    expect(await submitTopUp(form())).toEqual({ ok: true });

    const [row, ...more] = await requests();
    expect(more).toEqual([]);
    expect(row).toMatchObject({
      customer_id: CUSTOMER, customer_name: 'Mona Adel', customer_email: 'mona@example.com',
      customer_locale: 'en', declared_amount_egp: 1000, status: 'pending',
      mime_type: 'image/png', file_size_bytes: PNG.byteLength,
    });
    expect(row!.storage_path).toMatch(/^topups\/[0-9a-f-]{36}\.png$/);
    expect(storedPaths()).toEqual([`payment-proofs/${row!.storage_path}`]);
    expect(await balanceOf(app, CUSTOMER)).toBe(0);
    expect(queueTopUpNotification).toHaveBeenCalledExactlyOnceWith(row!.id, 'admin_topup_requested');
    expect(revalidatePath).toHaveBeenCalledWith('/[locale]/wallet', 'page');
  });

  it('reads an amount typed with Arabic digits', async () => {
    await submitTopUp(form({ amount: ' ٦٠٠ ' }));
    expect((await requests())[0]!.declared_amount_egp).toBe(600);
  });

  it('writes to the customer in Arabic unless the page was English', async () => {
    await submitTopUp(form({ locale: 'fr' }));
    expect((await requests())[0]!.customer_locale).toBe('ar');
  });

  it('still succeeds when the admin email fails', async () => {
    vi.mocked(queueTopUpNotification).mockRejectedValueOnce(new Error('mail down'));
    expect(await submitTopUp(form())).toEqual({ ok: true });
    expect(await requests()).toHaveLength(1);
  });
});

describe('submitTopUp: refusals that store nothing', () => {
  async function refused(data: FormData, error: string) {
    expect(await submitTopUp(data)).toEqual({ ok: false, error });
    expect(await requests()).toEqual([]);
    expect(storedPaths()).toEqual([]);
    expect(queueTopUpNotification).not.toHaveBeenCalled();
  }

  // The wallet stays shut until the release checks: nobody may be led to send money.
  it.each(['', 'false', '1', 'TRUE'])('refuses everyone while WALLET_ENABLED is %j', async (value) => {
    vi.stubEnv('WALLET_ENABLED', value);
    await refused(form(), 'NOT_AVAILABLE');
  });

  it('refuses a signed-out visitor', async () => {
    person.userId = null;
    await refused(form(), 'NOT_AUTHENTICATED');
  });

  it.each(['', '  ', '0', '000', '-5', '+5', '10.5', '10,5', '1,000', '1e3', 'abc', '١٠٫٥', '10000000'])(
    'refuses the amount %j',
    async (amount) => {
      await refused(form({ amount }), 'INVALID_AMOUNT');
    },
  );

  it('refuses a request with no amount field', async () => {
    const data = form();
    data.delete('amount');
    await refused(data, 'INVALID_AMOUNT');
  });

  it.each([
    ['no file', null, 'FILE_EMPTY'],
    ['an empty file', new File([], 'receipt.png', { type: 'image/png' }), 'FILE_EMPTY'],
    ['a file over 10 MB', new File([new Uint8Array(10 * 1024 * 1024 + 1)], 'big.png'), 'FILE_TOO_LARGE'],
    ['text that claims to be an image', new File(['hello'], 'receipt.png', { type: 'image/png' }), 'INVALID_FILE_TYPE'],
  ])('refuses %s', async (_what, file, error) => {
    await refused(form({ file }), error);
  });

  it('refuses when the early check cannot be read', async () => {
    app.fake.failNext('select:wallet_topups');
    await refused(form(), 'INTERNAL');
  });

  it('refuses when the file cannot be stored', async () => {
    app.fake.failNext('storage:upload');
    await refused(form(), 'STORAGE_ERROR');
  });
});

describe('submitTopUp: one waiting request', () => {
  it('stores no file when a request is already waiting', async () => {
    await requestTopup(app, CUSTOMER);

    expect(await submitTopUp(form())).toEqual({ ok: false, error: 'TOPUP_PENDING' });

    expect(await requests()).toHaveLength(1);
    expect(storedPaths()).toEqual([]);
  });

  it('removes its file when the database finds a request that arrived meanwhile', async () => {
    person.beforeStore = async () => {
      await requestTopup(app, CUSTOMER);
    };

    expect(await submitTopUp(form())).toEqual({ ok: false, error: 'TOPUP_PENDING' });

    expect(await requests()).toHaveLength(1);
    expect(storedPaths()).toEqual([]);
    expect(queueTopUpNotification).not.toHaveBeenCalled();
  });
});

describe('submitTopUp: when the answer is lost', () => {
  it('succeeds when the request was saved after all', async () => {
    app.fake.failNext('rpc:wallet_topup_request', { after: true });

    expect(await submitTopUp(form())).toEqual({ ok: true });

    expect(storedPaths()).toHaveLength(1);
    expect(queueTopUpNotification).toHaveBeenCalledOnce();
  });

  it('removes the file when nothing was saved', async () => {
    app.fake.failNext('rpc:wallet_topup_request');

    expect(await submitTopUp(form())).toEqual({ ok: false, error: 'INTERNAL' });

    expect(await requests()).toEqual([]);
    expect(storedPaths()).toEqual([]);
  });

  it('keeps the file when it cannot tell whether the request was saved', async () => {
    person.beforeStore = async () => {
      app.fake.failNext('rpc:wallet_topup_request', { after: true });
      app.fake.failNext('select:wallet_topups');
    };

    expect(await submitTopUp(form())).toEqual({ ok: false, error: 'INTERNAL' });

    expect(storedPaths()).toHaveLength(1);
  });
});
