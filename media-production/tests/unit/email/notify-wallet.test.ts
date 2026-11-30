// @vitest-environment node
// AI-authored (Claude Code), feature 009.
/** T051: the studio is told about a new top-up request (FR-025). */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { queueTopUpNotification } from '@/lib/email/notify-wallet';
import { retryDueNotifications } from '@/lib/email/retry-notifications';
import { createAppDb, type AppDb } from '../../helpers/app-db';
import { approveTopup, requestTopup } from '../../helpers/wallet-db';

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

  it('drops it once the request has been decided', async () => {
    const id = await limitedOnce();
    await approveTopup(app, id, 600);

    expect(await retryDueNotifications()).toEqual({ ok: true, summary: { attempted: 0, skipped: 1 } });

    expect(mockFetch).not.toHaveBeenCalled();
    expect(await logs()).toMatchObject([{ is_retry_eligible: false }]);
  });
});
