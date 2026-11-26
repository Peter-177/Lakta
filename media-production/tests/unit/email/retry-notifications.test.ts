// @vitest-environment node
// AI-authored (Claude Code), feature 009.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NotificationLog } from '@/lib/db/types';
import type { BookingNotificationType } from '@/types/notifications';
import { sendNotification, sendRecordedEmail } from '@/lib/email/send-notification';
import { requestTopup } from '../../helpers/wallet-db';
import { buildPayload, loadNotifiableBooking } from '@/lib/email/notify-booking';
import { retryDueNotifications } from '@/lib/email/retry-notifications';
import { createAppDb, reserve, type AppDb } from '../../helpers/app-db';

vi.mock('@/lib/supabase/server', async () => (await import('../../helpers/app-db')).supabaseServerMock);

const MINUTE = 60 * 1000;
const mockFetch = vi.fn<typeof fetch>();

const accepted = () => new Response(JSON.stringify({ id: 'resend-id-9' }), { status: 200 });
const limited = () => new Response('{}', { status: 429 });

let app: AppDb;
let bookingId: string;
let start: number;

async function logs(): Promise<NotificationLog[]> {
  const { rows } = await app.db.query<NotificationLog & { first_attempt_at: Date | string }>(
    'SELECT * FROM notification_logs ORDER BY attempt_number, created_at',
  );
  return rows.map((row) => ({
    ...row,
    first_attempt_at: new Date(row.first_attempt_at).toISOString(),
  }));
}

const later = (minutes: number) => vi.setSystemTime(Date.now() + minutes * MINUTE);

/** Changes the stored booking directly. Values are SQL expressions or parameters. */
async function change(assignments: string, params: unknown[] = []) {
  await app.db.query(`UPDATE bookings SET ${assignments} WHERE id = $1`, [bookingId, ...params]);
}

/** A booking in the "rejected, waiting for a new receipt" state. */
const rejected = () =>
  change(
    `status = 'awaiting_payment', rejection_count = 1, last_rejection_reason = 'unclear',
     last_rejection_at = $2, expires_at = $3`,
    [new Date(start - 1000).toISOString(), new Date(start + 12 * 60 * MINUTE).toISOString()],
  );

/** Sends the first email for the stored booking and has Resend rate-limit it. */
async function firstAttemptIsLimited(type: BookingNotificationType = 'customer_confirmed') {
  mockFetch.mockResolvedValueOnce(limited());
  const loaded = await loadNotifiableBooking(bookingId);
  await sendNotification(await buildPayload(loaded!, type));
  mockFetch.mockClear();
}

beforeAll(async () => {
  app = await createAppDb();
}, 60_000);

beforeEach(async () => {
  await app.fake.reset();
  bookingId = (await reserve(app, 'customer-1')).booking_id;
  await change(`status = 'confirmed', expires_at = NULL`);

  vi.useFakeTimers({ toFake: ['Date'] });
  start = Date.now();
  vi.setSystemTime(start);
  mockFetch.mockReset();
  mockFetch.mockImplementation(async () => accepted());
  vi.stubGlobal('fetch', mockFetch);
  vi.stubEnv('RESEND_API_KEY', 'test-secret-key');
  vi.stubEnv('STUDIO_ADMIN_EMAIL', 'admin@test.com');
  vi.stubEnv('EMAIL_OVERRIDE_RECIPIENT', '');
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('loadNotifiableBooking', () => {
  it('reports when the latest rejection happened', async () => {
    await rejected();

    const loaded = await loadNotifiableBooking(bookingId);

    expect(loaded!.last_rejection_at).toBe(new Date(start - 1000).toISOString());
  });

  it.each(['en', 'ar'] as const)('writes the customer email in the booking language "%s" (006 FR-007)', async (locale) => {
    await change('customer_locale = $2', [locale]);

    await sendNotification(await buildPayload((await loadNotifiableBooking(bookingId))!, 'customer_confirmed'));

    const body = JSON.parse(mockFetch.mock.calls[0]![1]!.body as string) as { html: string };
    expect(body.html).toContain(`lang="${locale}"`);
    expect((await logs())[0]!.customer_locale).toBe(locale);
  });
});

describe('a rate-limited email about a top-up', () => {
  // No code can rebuild it until the top-up emails exist (US1, US2), so it must stay.
  it('is left waiting, and does not stop the booking retries', async () => {
    const { topup_id } = await requestTopup(app, 'customer-1');
    mockFetch.mockResolvedValueOnce(limited());
    await sendRecordedEmail({
      type: 'customer_topup_approved', about: { topupId: topup_id }, customerEmail: 'a@test.com',
      customerLocale: 'en', email: { subject: 's', html: 'h' },
    });
    await firstAttemptIsLimited();
    later(5);

    expect(await retryDueNotifications()).toEqual({ ok: true, summary: { attempted: 1, skipped: 0 } });

    const waiting = (await logs()).filter((row) => row.topup_id === topup_id);
    expect(waiting).toMatchObject([{ status: 'failed', is_retry_eligible: true }]);
  });
});

describe('retryDueNotifications (006 FR-013, FR-014)', () => {
  it('waits until the retry is due', async () => {
    await firstAttemptIsLimited();
    later(4);

    expect(await retryDueNotifications()).toEqual({ ok: true, summary: { attempted: 0, skipped: 0 } });
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('sends a due retry as a new record and then stops', async () => {
    await firstAttemptIsLimited();
    const originalId = (await logs())[0]!.id;
    later(5);

    expect(await retryDueNotifications()).toEqual({ ok: true, summary: { attempted: 1, skipped: 0 } });

    const rows = await logs();
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ status: 'failed', is_retry_eligible: false, next_retry_at: null });
    expect(rows[1]).toMatchObject({
      status: 'sent',
      attempt_number: 2,
      parent_id: originalId,
      first_attempt_at: new Date(start).toISOString(),
    });

    later(10);
    await retryDueNotifications();
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  it('stops after 3 retries', async () => {
    await firstAttemptIsLimited();
    mockFetch.mockImplementation(async () => limited());

    for (const wait of [5, 10, 20, 20]) {
      later(wait);
      await retryDueNotifications();
    }

    const rows = await logs();
    expect(mockFetch).toHaveBeenCalledTimes(3);
    expect(rows.map((row) => row.attempt_number)).toEqual([1, 2, 3, 4]);
    expect(new Set(rows.slice(1).map((row) => row.parent_id))).toEqual(new Set([rows[0]!.id]));
    expect(rows.every((row) => row.status === 'failed' && !row.is_retry_eligible)).toBe(true);
  });

  it('does not retry once the hour has passed', async () => {
    await firstAttemptIsLimited();
    later(61);

    expect(await retryDueNotifications()).toEqual({ ok: true, summary: { attempted: 0, skipped: 1 } });
    expect(mockFetch).not.toHaveBeenCalled();
    expect((await logs())[0]!.is_retry_eligible).toBe(false);
  });

  it('sends once when two runs overlap', async () => {
    await firstAttemptIsLimited();
    later(5);

    await Promise.all([retryDueNotifications(), retryDueNotifications()]);

    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(await logs()).toHaveLength(2);
  });

  it('skips a retry when the booking is no longer confirmed', async () => {
    await firstAttemptIsLimited();
    await change(`status = 'cancelled_refundable'`);
    later(5);

    expect(await retryDueNotifications()).toEqual({ ok: true, summary: { attempted: 0, skipped: 1 } });
    expect(mockFetch).not.toHaveBeenCalled();
    expect((await logs())[0]!.is_retry_eligible).toBe(false);
  });

  it('retries a rejection email that is still true', async () => {
    await rejected();
    await firstAttemptIsLimited('customer_rejected');
    later(5);

    expect(await retryDueNotifications()).toEqual({ ok: true, summary: { attempted: 1, skipped: 0 } });
  });

  it.each<[string, () => Promise<void>]>([
    ['a new receipt was uploaded', () => change(`status = 'proof_uploaded'`)],
    ['the booking was confirmed', () => change(`status = 'confirmed'`)],
    [
      'the upload deadline passed',
      () => change('expires_at = $2', [new Date(start + MINUTE).toISOString()]),
    ],
    [
      'a newer rejection replaced it',
      () => change('last_rejection_at = $2', [new Date(start + 2 * MINUTE).toISOString()]),
    ],
  ])('drops a rejection retry when %s', async (_label, apply) => {
    await rejected();
    await firstAttemptIsLimited('customer_rejected');
    await apply();
    later(5);

    expect(await retryDueNotifications()).toEqual({ ok: true, summary: { attempted: 0, skipped: 1 } });
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('keeps the language of the first attempt', async () => {
    await firstAttemptIsLimited();
    await app.db.exec(`UPDATE notification_logs SET customer_locale = 'ar'`);
    later(5);

    await retryDueNotifications();

    const body = JSON.parse(mockFetch.mock.calls[0]![1]!.body as string) as { html: string };
    expect(body.html).toContain('lang="ar"');
    expect((await logs())[1]!.customer_locale).toBe('ar');
  });

  it('leaves the email waiting when the booking cannot be read', async () => {
    await firstAttemptIsLimited();
    later(5);
    app.fake.failNext('select:bookings');

    expect(await retryDueNotifications()).toEqual({ ok: false });
    expect((await logs())[0]!.is_retry_eligible).toBe(true);
  });

  it('reports failure when the data cannot be read', async () => {
    app.fake.settings.down = true;

    expect(await retryDueNotifications()).toEqual({ ok: false });
  });
});
