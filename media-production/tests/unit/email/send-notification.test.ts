// @vitest-environment node
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NotificationLog } from '@/lib/db/types';
import type { BookingNotificationType, NotificationPayload } from '@/types/notifications';
import { dayHours, futureDay } from '../../helpers/booking-db';
import { createAppDb, reserve, type AppDb } from '../../helpers/app-db';

// Emails are logged to an in-process database; Resend is replaced by a stub.
vi.mock('@/lib/supabase/server', async () => (await import('../../helpers/app-db')).supabaseServerMock);

import {
  MAX_ATTEMPTS,
  RETRY_WINDOW_MS,
  nextRetryAt,
  sendNotification,
  sendRecordedEmail,
} from '@/lib/email/send-notification';
import { requestTopup } from '../../helpers/wallet-db';
import { renderEmail } from '@/lib/email/templates';

const API_KEY = 'test-secret-key';
const mockFetch = vi.fn<typeof fetch>();
let consoleError: ReturnType<typeof vi.spyOn>;

let app: AppDb;
let payload: NotificationPayload;
const basePayload: Omit<NotificationPayload, 'bookingId'> = {
  type: 'admin_proof_uploaded',
  customerEmail: 'customer@test.com',
  customerName: 'Test Customer',
  customerLocale: 'en',
  slotStartUtc: '2026-12-05T10:00:00Z',
  referenceCode: 'LK-ABCDEF',
};

const reply = (status: number, body: unknown = {}, headers?: HeadersInit) =>
  new Response(JSON.stringify(body), { status, headers });

/** The saved rows, oldest first, with times as ISO strings. */
async function logs(): Promise<NotificationLog[]> {
  const { rows } = await app.db.query<Record<string, unknown>>(
    'SELECT * FROM notification_logs ORDER BY created_at, attempt_number',
  );
  return rows.map(
    (row) =>
      Object.fromEntries(
        Object.entries(row).map(([key, value]) => [
          key,
          value instanceof Date ? value.toISOString() : value,
        ]),
      ) as unknown as NotificationLog,
  );
}

const newBooking = async (customer: string, from: number) =>
  (await reserve(app, customer, dayHours(futureDay(5)).slice(from, from + 2))).booking_id;

function sentRequest() {
  const [url, init] = mockFetch.mock.calls[0]!;
  return {
    url,
    init: init!,
    headers: init!.headers as Record<string, string>,
    body: JSON.parse(init!.body as string) as Record<string, string>,
  };
}

beforeAll(async () => {
  app = await createAppDb();
}, 60_000);

beforeEach(async () => {
  await app.fake.reset();
  payload = { ...basePayload, bookingId: await newBooking('customer_1', 2) };
  mockFetch.mockReset();
  mockFetch.mockResolvedValue(reply(200, { id: 'resend-id-123' }));
  vi.stubGlobal('fetch', mockFetch);
  vi.stubEnv('RESEND_API_KEY', API_KEY);
  vi.stubEnv('STUDIO_ADMIN_EMAIL', 'admin@test.com');
  vi.stubEnv('EMAIL_FROM', '');
  vi.stubEnv('RESEND_FROM_EMAIL', '');
  vi.stubEnv('EMAIL_OVERRIDE_RECIPIENT', '');
  consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('sendNotification: sending', () => {
  it('posts the rendered email to Resend', async () => {
    await sendNotification(payload);

    expect(mockFetch).toHaveBeenCalledTimes(1);
    const { url, init, headers, body } = sentRequest();
    expect(url).toBe('https://api.resend.com/emails');
    expect(init.method).toBe('POST');
    expect(headers.Authorization).toBe(`Bearer ${API_KEY}`);
    const { subject, html } = renderEmail(payload);
    expect(body).toEqual({ from: 'onboarding@resend.dev', to: 'admin@test.com', subject, html });
  });

  it.each(['RESEND_FROM_EMAIL', 'EMAIL_FROM'])('uses %s as the sender when it is set', async (name) => {
    vi.stubEnv(name, 'studio@test.com');

    await sendNotification(payload);

    expect(sentRequest().body.from).toBe('studio@test.com');
  });

  it('gives up on a request that never answers', async () => {
    await sendNotification(payload);

    expect(sentRequest().init.signal).toBeInstanceOf(AbortSignal);
  });

  it.each<BookingNotificationType>([
    'customer_confirmed',
    'customer_rejected',
    'customer_cancelled_refundable',
    'customer_cancelled_forfeited',
  ])('sends %s to the customer', async (type) => {
    await sendNotification({ ...payload, type });

    expect(sentRequest().body.to).toBe('customer@test.com');
    expect((await logs())[0]).toMatchObject({ notification_type: type, recipient_email: 'customer@test.com' });
  });

  it('sends everything to EMAIL_OVERRIDE_RECIPIENT when it is set', async () => {
    vi.stubEnv('EMAIL_OVERRIDE_RECIPIENT', 'inbox@test.com');

    await sendNotification({ ...payload, type: 'customer_confirmed' });

    expect(sentRequest().body.to).toBe('inbox@test.com');
    expect((await logs())[0]!.recipient_email).toBe('inbox@test.com');
  });

  it.each([
    ['the studio admin address is not set', 'admin_proof_uploaded' as const],
    ['the customer has no email', 'customer_confirmed' as const],
  ])('records a failure and sends nothing when %s (006 FR-011)', async (_label, type) => {
    vi.stubEnv('STUDIO_ADMIN_EMAIL', '');

    await sendNotification({ ...payload, type, customerEmail: '' });

    expect(mockFetch).not.toHaveBeenCalled();
    expect(await logs()).toHaveLength(1);
    expect((await logs())[0]).toMatchObject({
      status: 'failed',
      recipient_email: '',
      error_message: 'No recipient address',
      is_retry_eligible: false,
    });
  });
});

describe('sendNotification: the log', () => {
  it('records one row for an accepted email', async () => {
    await sendNotification(payload);

    expect(await logs()).toEqual([
      {
        id: expect.any(String),
        booking_id: payload.bookingId,
        topup_id: null,
        notification_type: 'admin_proof_uploaded',
        recipient_email: 'admin@test.com',
        status: 'sent',
        attempt_number: 1,
        created_at: expect.any(String),
        updated_at: expect.any(String),
        sent_at: expect.any(String),
        subject: renderEmail(payload).subject,
        customer_locale: 'en',
        parent_id: null,
        first_attempt_at: expect.any(String),
        is_retry_eligible: false,
        next_retry_at: null,
        resend_email_id: 'resend-id-123',
        error_message: null,
      },
    ]);
  });

  it('is saved as pending before the email is sent (006 FR-011)', async () => {
    let statusDuringSend: string | undefined;
    mockFetch.mockImplementation(async () => {
      statusDuringSend = (await logs())[0]?.status;
      return reply(200, { id: 'resend-id-123' });
    });

    await sendNotification(payload);

    expect(statusDuringSend).toBe('pending');
    expect(await logs()).toHaveLength(1);
  });

  it('records an accepted email even when the reply has no readable body', async () => {
    mockFetch.mockResolvedValue(new Response('not json', { status: 200 }));

    await sendNotification(payload);

    expect((await logs())[0]).toMatchObject({ status: 'sent', resend_email_id: null });
  });

  it('records a rejected email as failed, with no retry', async () => {
    mockFetch.mockResolvedValue(reply(500, { message: 'Server exploded' }));

    await sendNotification(payload);

    expect((await logs())[0]).toMatchObject({
      status: 'failed',
      error_message: 'Resend replied 500: Server exploded',
      is_retry_eligible: false,
      next_retry_at: null,
    });
  });

  it('records a network failure, with no retry', async () => {
    mockFetch.mockRejectedValue(new Error('Network error'));

    await sendNotification(payload);

    expect((await logs())[0]).toMatchObject({
      status: 'failed',
      error_message: 'Network error: Network error',
      is_retry_eligible: false,
    });
  });

  it('records a timeout as uncertain and does not resend it', async () => {
    mockFetch.mockRejectedValue(new DOMException('timed out', 'TimeoutError'));

    await sendNotification(payload);

    expect((await logs())[0]).toMatchObject({ status: 'failed', is_retry_eligible: false });
    expect((await logs())[0]!.error_message).toMatch(/may have accepted/);
  });

  it('removes the API key from a stored error', async () => {
    mockFetch.mockResolvedValue(reply(401, { message: `Bad key ${API_KEY}` }));

    await sendNotification(payload);

    expect((await logs())[0]!.error_message).toBe('Resend replied 401: Bad key [hidden]');
  });

  it('records the attempt number of a retry', async () => {
    await sendNotification(payload, { attemptNumber: 3 });

    expect((await logs())[0]!.attempt_number).toBe(3);
  });

  it('keeps the earlier rows', async () => {
    const second = await newBooking('customer_2', 8);
    await sendNotification(payload);
    await sendNotification({ ...payload, bookingId: second });

    const rows = await logs();
    expect(rows.map((row) => row.booking_id)).toEqual([payload.bookingId, second]);
    expect(rows[0]!.id).not.toBe(rows[1]!.id);
  });

  it('without an API key, sends nothing and records a failure', async () => {
    vi.stubEnv('RESEND_API_KEY', '');

    await sendNotification(payload);

    expect(mockFetch).not.toHaveBeenCalled();
    expect((await logs())[0]).toMatchObject({ status: 'failed', error_message: 'RESEND_API_KEY is not set' });
  });
});

describe('sendNotification: rate limits (006 FR-013)', () => {
  const now = Date.parse('2026-12-01T10:00:00Z');
  const inMinutes = (n: number) => new Date(now + n * 60 * 1000).toISOString();

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(now);
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it.each<[string, HeadersInit | undefined, number]>([
    ['no Retry-After', undefined, 5],
    ['a short Retry-After', { 'Retry-After': '30' }, 5],
    ['a long Retry-After', { 'Retry-After': '900' }, 15],
    ['a Retry-After date', { 'Retry-After': 'Tue, 01 Dec 2026 10:20:00 GMT' }, 20],
  ])('flags the email for retry with %s', async (_label, headers, wait) => {
    mockFetch.mockResolvedValue(reply(429, { message: 'Too many requests' }, headers));

    await sendNotification(payload);

    expect((await logs())[0]).toMatchObject({
      status: 'failed',
      is_retry_eligible: true,
      next_retry_at: inMinutes(wait),
    });
  });

  it('does not flag a retry that would fall outside the hour', async () => {
    mockFetch.mockResolvedValue(reply(429, {}, { 'Retry-After': '7200' }));

    await sendNotification(payload);

    expect((await logs())[0]).toMatchObject({ is_retry_eligible: false, next_retry_at: null });
  });

  it('does not flag the last allowed attempt', async () => {
    mockFetch.mockResolvedValue(reply(429));

    await sendNotification(payload, { attemptNumber: MAX_ATTEMPTS });

    expect((await logs())[0]).toMatchObject({ is_retry_eligible: false, next_retry_at: null });
  });
});

describe('sendNotification: failures never reach the booking action (002 FR-039)', () => {
  it('resolves when the network call fails', async () => {
    mockFetch.mockRejectedValue(new Error('Network error'));

    await expect(sendNotification(payload)).resolves.toBeUndefined();
    expect(consoleError).toHaveBeenCalled();
  });

  it('still sends and resolves when the log cannot be saved', async () => {
    app.fake.settings.down = true;

    await expect(sendNotification(payload)).resolves.toBeUndefined();
    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(consoleError).toHaveBeenCalled();
  });

  it('keeps the API key out of the email, the log and the console', async () => {
    await sendNotification(payload);
    mockFetch.mockRejectedValue(new Error('Network error'));
    await sendNotification(payload);

    expect(sentRequest().init.body).not.toContain(API_KEY);
    expect(JSON.stringify(await logs())).not.toContain(API_KEY);
    expect(consoleError.mock.calls.flat().map(String).join(' ')).not.toContain(API_KEY);
  });
});

describe('sendRecordedEmail: an email about a top-up', () => {
  const email = { subject: 'Top-up', html: '<p>Top-up</p>' };
  let topupId: string;

  beforeEach(async () => {
    topupId = (await requestTopup(app, 'customer_1')).topup_id;
  });

  it.each([
    ['admin_topup_requested', 'admin@test.com'],
    ['customer_topup_approved', 'customer@test.com'],
    ['customer_topup_rejected', 'customer@test.com'],
  ] as const)('sends %s to %s and records it against the request', async (type, recipient) => {
    await sendRecordedEmail({
      type, about: { topupId }, customerEmail: 'customer@test.com', customerLocale: 'ar', email,
    });

    expect(sentRequest().body).toMatchObject({ to: recipient, subject: 'Top-up' });
    expect(await logs()).toMatchObject([
      { topup_id: topupId, booking_id: null, notification_type: type, status: 'sent', customer_locale: 'ar' },
    ]);
  });
});

describe('nextRetryAt', () => {
  const first = Date.parse('2026-12-01T10:00:00Z');
  const minutes = (n: number) => n * 60 * 1000;
  const at = (ms: number) => new Date(ms).toISOString();

  it.each([
    [1, 5],
    [2, 10],
    [3, 20],
  ])('waits longer after attempt %i: %i minutes', (attempt, wait) => {
    expect(nextRetryAt(attempt, first, 0, first)).toBe(at(first + minutes(wait)));
  });

  it('waits for Retry-After when it is longer than the backoff', () => {
    expect(nextRetryAt(1, first, 15 * 60, first)).toBe(at(first + minutes(15)));
  });

  it('stops after the last allowed attempt', () => {
    expect(nextRetryAt(MAX_ATTEMPTS, first, 0, first)).toBeNull();
  });

  it('allows a retry exactly at the end of the window, but not after it', () => {
    const now = first + RETRY_WINDOW_MS - minutes(5);

    expect(nextRetryAt(1, first, 0, now)).toBe(at(first + RETRY_WINDOW_MS));
    expect(nextRetryAt(1, first, 0, now + 1)).toBeNull();
  });
});
