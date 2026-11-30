// @vitest-environment node
// AI-authored (Claude Code), feature 009.
/** T051 and T056: the studio hears about a request, the customer about its decision (FR-025). */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { queueTopUpNotification } from '@/lib/email/notify-wallet';
import { retryDueNotifications } from '@/lib/email/retry-notifications';
import { createAppDb, type AppDb } from '../../helpers/app-db';
import { addMoney, approveTopup, call, requestTopup } from '../../helpers/wallet-db';

vi.mock('@/lib/supabase/server', async () => (await import('../../helpers/app-db')).supabaseServerMock);

const MINUTE = 60_000;
const mockFetch = vi.fn<typeof fetch>();
const accepted = () => new Response(JSON.stringify({ id: 'resend-1' }), { status: 200 });
const limited = () => new Response('{}', { status: 429 });

let app: AppDb;

interface Log {
  topup_id: string | null;
  notification_type: string;
  recipient_email: string;
  status: string;
  customer_locale: string;
  attempt_number: number;
  is_retry_eligible: boolean;
}

const logs = async () =>
  (await app.db.query<Log>('SELECT * FROM notification_logs ORDER BY attempt_number, created_at')).rows;
const finished = (count: number) =>
  vi.waitFor(async () => {
    const rows = await logs();
    expect(rows.filter((r) => r.status !== 'pending')).toHaveLength(count);
    return rows;
  });
const sent = (call = 0) =>
  JSON.parse(mockFetch.mock.calls[call]![1]!.body as string) as { to: string; subject: string; html: string };

const request = async (over: Record<string, unknown> = {}) =>
  (await requestTopup(app, 'user_a', {
    p_customer_name: 'Mona <b>Adel</b>', p_customer_email: 'mona@example.com', p_locale: 'ar',
    p_declared_amount: 600, p_storage_path: 'topups/secret-file.png', p_file_name: 'secret-file.png', ...over,
  })).topup_id;

beforeAll(async () => {
  app = await createAppDb();
}, 60_000);

beforeEach(async () => {
  await app.fake.reset();
  mockFetch.mockReset();
  mockFetch.mockImplementation(async () => accepted());
  vi.stubGlobal('fetch', mockFetch);
  vi.stubEnv('RESEND_API_KEY', 'test-key');
  vi.stubEnv('STUDIO_ADMIN_EMAIL', 'admin@test.com');
  vi.stubEnv('EMAIL_OVERRIDE_RECIPIENT', '');
  vi.stubEnv('NEXT_PUBLIC_APP_URL', 'https://studio.test');
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('the new top-up request email', () => {
  it('goes to the studio in English, with the customer, the stated amount and the queue link', async () => {
    const id = await request();

    await queueTopUpNotification(id, 'admin_topup_requested');

    expect(await finished(1)).toMatchObject([
      { topup_id: id, notification_type: 'admin_topup_requested', recipient_email: 'admin@test.com', status: 'sent', customer_locale: 'ar' },
    ]);
    const email = sent();
    expect(email.to).toBe('admin@test.com');
    expect(email.subject).toContain('600 EGP');
    expect(email.html).toContain('lang="en"');
    expect(email.html).toContain('mona@example.com');
    expect(email.html).toContain('600 EGP');
    expect(email.html).toContain('href="https://studio.test/en/admin/top-ups"');
  });

  it('carries no receipt and no way to open it', async () => {
    await queueTopUpNotification(await request(), 'admin_topup_requested');
    await finished(1);

    const email = sent();
    for (const secret of ['secret-file', 'topups/', 'payment-proofs', '/api/', 'token']) {
      expect(email.html + email.subject).not.toContain(secret);
    }
    expect(Object.keys(JSON.parse(mockFetch.mock.calls[0]![1]!.body as string))).not.toContain('attachments');
  });

  it('shows the customer’s name as text, not as markup', async () => {
    await queueTopUpNotification(await request(), 'admin_topup_requested');
    await finished(1);

    expect(sent().html).toContain('Mona &lt;b&gt;Adel&lt;/b&gt;');
    expect(sent().html).not.toContain('<b>Adel');
  });

  it('sends nothing for a request that does not exist', async () => {
    await queueTopUpNotification('00000000-0000-0000-0000-0000000000ff', 'admin_topup_requested');
    expect(mockFetch).not.toHaveBeenCalled();
  });
});

const rejectRequest = (id: string, reason: string) =>
  call(app, 'wallet_topup_reject', { p_topup_id: id, p_admin_id: 'admin_1', p_reason: reason });

describe('the approval email', () => {
  it.each([
    ['en', 'lang="en"', '400 EGP', '700 EGP'],
    ['ar', 'lang="ar"', '٤٠٠ ج.م', '٧٠٠ ج.م'],
  ])('tells the customer in %s what was added and the new balance', async (locale, lang, added, balance) => {
    await addMoney(app, 'user_a', 300);
    const id = await request({ p_locale: locale });
    await approveTopup(app, id, 400, 'SECRET-REF');

    await queueTopUpNotification(id, 'customer_topup_approved');

    expect(await finished(1)).toMatchObject([
      { topup_id: id, notification_type: 'customer_topup_approved', recipient_email: 'mona@example.com', status: 'sent' },
    ]);
    const email = sent();
    expect(email.html).toContain(lang);
    expect(email.html).toContain(added);
    expect(email.html).toContain(balance);
    expect(email.html).toContain(`href="https://studio.test/${locale}/wallet"`);
    expect(email.html + email.subject).not.toContain('SECRET-REF');
  });

  // The customer wrote 600: the email must say why 400 was added.
  it('says what the customer wrote when it differs, and only then', async () => {
    const id = await request({ p_locale: 'en' });
    await approveTopup(app, id, 400);
    await queueTopUpNotification(id, 'customer_topup_approved');
    await finished(1);
    expect(sent().html).toContain('You wrote 600 EGP');

    await app.fake.reset();
    mockFetch.mockClear();
    const same = await request({ p_locale: 'en' });
    await approveTopup(app, same, 600);
    await queueTopUpNotification(same, 'customer_topup_approved');
    await finished(1);
    expect(sent().html).not.toContain('You wrote');
  });
});

describe('the rejection email', () => {
  it.each(['en', 'ar'])('gives the reason as text and a way to send a new request (%s)', async (locale) => {
    const id = await request({ p_locale: locale });
    await rejectRequest(id, '<a href="https://evil.test">pay here</a>\nNo transfer');

    await queueTopUpNotification(id, 'customer_topup_rejected');

    await finished(1);
    const email = sent();
    expect(email.to).toBe('mona@example.com');
    expect(email.html).toContain('&lt;a href=&quot;https://evil.test&quot;&gt;pay here&lt;/a&gt;<br>No transfer');
    expect(email.html).not.toContain('<a href="https://evil.test"');
    expect(email.html).toContain(`href="https://studio.test/${locale}/wallet"`);
  });
});

describe('a decision email that does not match the request', () => {
  it.each(['customer_topup_approved', 'customer_topup_rejected'] as const)(
    'is not sent while the request still waits (%s)',
    async (type) => {
      await queueTopUpNotification(await request(), type);
      // Sending is not awaited by the caller, so give a wrong send time to start.
      await new Promise((resolve) => setTimeout(resolve, 150));
      expect(mockFetch).not.toHaveBeenCalled();
      expect(await logs()).toEqual([]);
    },
  );
});

describe('retrying a rate-limited top-up email', () => {
  async function limitedOnce() {
    const id = await request();
    mockFetch.mockImplementationOnce(async () => limited());
    await queueTopUpNotification(id, 'admin_topup_requested');
    await finished(1);
    mockFetch.mockClear();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.now() + 6 * MINUTE);
    return id;
  }

  it('sends it again as a new record while the request still waits', async () => {
    const id = await limitedOnce();

    expect(await retryDueNotifications()).toEqual({ ok: true, summary: { attempted: 1, skipped: 0 } });

    expect(sent().to).toBe('admin@test.com');
    expect(await logs()).toMatchObject([
      { topup_id: id, attempt_number: 1, is_retry_eligible: false },
      { topup_id: id, attempt_number: 2, status: 'sent' },
    ]);
  });

  it('resends an approval with the balance right after that approval', async () => {
    const id = await request({ p_locale: 'en' });
    await approveTopup(app, id, 400);
    mockFetch.mockImplementationOnce(async () => limited());
    await queueTopUpNotification(id, 'customer_topup_approved');
    await finished(1);
    // More money arrives before the retry.
    await addMoney(app, 'user_a', 1000);
    mockFetch.mockClear();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.now() + 6 * MINUTE);

    expect(await retryDueNotifications()).toEqual({ ok: true, summary: { attempted: 1, skipped: 0 } });

    expect(sent().html).toContain('New balance: <strong>400 EGP</strong>');
  });

  it('resends a rejection', async () => {
    const id = await request({ p_locale: 'en' });
    await rejectRequest(id, 'No transfer');
    mockFetch.mockImplementationOnce(async () => limited());
    await queueTopUpNotification(id, 'customer_topup_rejected');
    await finished(1);
    mockFetch.mockClear();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.now() + 6 * MINUTE);

    expect(await retryDueNotifications()).toEqual({ ok: true, summary: { attempted: 1, skipped: 0 } });

    expect(sent().html).toContain('No transfer');
  });

  it('drops it once the request has been decided', async () => {
    const id = await limitedOnce();
    await approveTopup(app, id, 600);

    expect(await retryDueNotifications()).toEqual({ ok: true, summary: { attempted: 0, skipped: 1 } });

    expect(mockFetch).not.toHaveBeenCalled();
    expect(await logs()).toMatchObject([{ is_retry_eligible: false }]);
  });
});
