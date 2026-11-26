import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Booking, JsonDatabase } from '@/lib/db/json-store';
import type { NotificationType } from '@/types/notifications';

// In-memory store: the real data/db.json is never touched.
const store = vi.hoisted(() => ({ db: null as unknown as JsonDatabase, broken: false }));

vi.mock('@/lib/db/json-store', () => ({
  readDb: () => {
    if (store.broken) throw new Error('[json-db] Cannot read db.json');
    return structuredClone(store.db);
  },
  writeDb: (db: JsonDatabase) => {
    store.db = structuredClone(db);
  },
}));

import { sendNotification } from '@/lib/email/send-notification';
import { buildPayload, loadNotifiableBooking } from '@/lib/email/notify-booking';
import { retryDueNotifications } from '@/lib/email/retry-notifications';

const START = Date.parse('2026-12-01T10:00:00Z');
const BOOKING_ID = '11111111-1111-4111-8111-111111111111';
const mockFetch = vi.fn<typeof fetch>();

const accepted = () => new Response(JSON.stringify({ id: 'resend-id-9' }), { status: 200 });
const limited = () => new Response('{}', { status: 429 });

const logs = () => store.db.notification_logs;
const later = (minutes: number) => vi.setSystemTime(Date.now() + minutes * 60 * 1000);

function booking(overrides: Partial<Booking> = {}): Booking {
  return {
    id: BOOKING_ID,
    studio_id: 'studio-1',
    customer_id: 'customer-1',
    customer_name: 'Customer',
    customer_phone: '+200000000002',
    customer_email: 'customer@test.com',
    slot_start_utc: '2026-12-05T10:00:00Z',
    slot_end_utc: '2026-12-05T12:00:00Z',
    status: 'confirmed',
    deposit_amount_egp: 200,
    reference_code: 'LK-ABCDEF',
    payment_proof_url: null,
    payment_proof_uploaded_at: null,
    rejection_count: 0,
    last_rejection_reason: null,
    expires_at: null,
    free_cancellation_deadline_utc: null,
    confirmed_at: null,
    created_at: '2026-12-01T09:00:00Z',
    updated_at: '2026-12-01T09:00:00Z',
    ...overrides,
  };
}

const rejection = (at: number) => ({
  id: `audit-${at}`,
  actor_type: 'admin' as const,
  actor_id: 'admin-1',
  action: 'rejected' as const,
  previous_status: 'proof_uploaded' as const,
  new_status: 'awaiting_payment' as const,
  reason: 'unclear',
  created_at: new Date(at).toISOString(),
});

/** A booking in the "rejected, waiting for a new receipt" state. */
const rejected = (overrides: Partial<Booking> = {}) =>
  booking({
    status: 'awaiting_payment',
    last_rejection_reason: 'unclear',
    expires_at: new Date(START + 12 * 60 * 60 * 1000).toISOString(),
    audit_log: [rejection(START - 1000)],
    ...overrides,
  });

/** Sends the first email for the stored booking and has Resend rate-limit it. */
async function firstAttemptIsLimited(type: NotificationType = 'customer_confirmed') {
  mockFetch.mockResolvedValueOnce(limited());
  const loaded = await loadNotifiableBooking(BOOKING_ID);
  await sendNotification(await buildPayload(loaded!, type));
  mockFetch.mockClear();
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(START);
  store.broken = false;
  store.db = { studios: [], studio_schedules: [], bookings: [booking()], notification_logs: [] };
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
    store.db.bookings = [rejected({ audit_log: [rejection(START - 5000), rejection(START - 1000)] })];

    const loaded = await loadNotifiableBooking(BOOKING_ID);

    expect(loaded!.last_rejection_at).toBe(new Date(START - 1000).toISOString());
  });

  it.each<[string, Partial<Booking>, 'ar' | 'en']>([
    ['an English booking', { customer_locale: 'en' }, 'en'],
    ['an Arabic booking', { customer_locale: 'ar' }, 'ar'],
    ['a booking saved before the language was kept', {}, 'ar'],
  ])('writes the customer email in the right language for %s (006 FR-007)', async (_label, saved, locale) => {
    store.db.bookings = [booking(saved)];

    await sendNotification(await buildPayload((await loadNotifiableBooking(BOOKING_ID))!, 'customer_confirmed'));

    const body = JSON.parse(mockFetch.mock.calls[0]![1]!.body as string) as { html: string };
    expect(body.html).toContain(`lang="${locale}"`);
    expect(logs()[0]!.customer_locale).toBe(locale);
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
    const originalId = logs()[0]!.id;
    later(5);

    expect(await retryDueNotifications()).toEqual({ ok: true, summary: { attempted: 1, skipped: 0 } });

    expect(logs()).toHaveLength(2);
    expect(logs()[0]).toMatchObject({ status: 'failed', is_retry_eligible: false, next_retry_at: null });
    expect(logs()[1]).toMatchObject({
      status: 'sent',
      attempts: 2,
      parent_id: originalId,
      first_attempt_at: new Date(START).toISOString(),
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

    expect(mockFetch).toHaveBeenCalledTimes(3);
    expect(logs().map((row) => row.attempts)).toEqual([1, 2, 3, 4]);
    expect(new Set(logs().slice(1).map((row) => row.parent_id))).toEqual(new Set([logs()[0]!.id]));
    expect(logs().every((row) => row.status === 'failed' && !row.is_retry_eligible)).toBe(true);
  });

  it('does not retry once the hour has passed', async () => {
    await firstAttemptIsLimited();
    later(61);

    expect(await retryDueNotifications()).toEqual({ ok: true, summary: { attempted: 0, skipped: 1 } });
    expect(mockFetch).not.toHaveBeenCalled();
    expect(logs()[0]!.is_retry_eligible).toBe(false);
  });

  it('sends once when two runs overlap', async () => {
    await firstAttemptIsLimited();
    later(5);

    await Promise.all([retryDueNotifications(), retryDueNotifications()]);

    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(logs()).toHaveLength(2);
  });

  it('ignores records saved before retries existed', async () => {
    logs().push({
      id: 'old-row',
      booking_id: BOOKING_ID,
      event: 'customer_confirmed',
      recipient_email: 'customer@test.com',
      status: 'failed',
      attempts: 1,
      created_at: new Date(START).toISOString(),
    });
    later(5);

    await retryDueNotifications();

    expect(mockFetch).not.toHaveBeenCalled();
  });

  it.each<[string, Booking[]]>([
    ['the booking is no longer confirmed', [booking({ status: 'cancelled_refundable' })]],
    ['the booking no longer exists', []],
  ])('skips a retry when %s', async (_label, bookings) => {
    await firstAttemptIsLimited();
    store.db.bookings = bookings;
    later(5);

    expect(await retryDueNotifications()).toEqual({ ok: true, summary: { attempted: 0, skipped: 1 } });
    expect(mockFetch).not.toHaveBeenCalled();
    expect(logs()[0]!.is_retry_eligible).toBe(false);
  });

  it('retries a rejection email that is still true', async () => {
    store.db.bookings = [rejected()];
    await firstAttemptIsLimited('customer_rejected');
    later(5);

    expect(await retryDueNotifications()).toEqual({ ok: true, summary: { attempted: 1, skipped: 0 } });
  });

  it.each<[string, Partial<Booking>]>([
    ['a new receipt was uploaded', { status: 'proof_uploaded' }],
    ['the booking was confirmed', { status: 'confirmed' }],
    ['the upload deadline passed', { expires_at: new Date(START + 60 * 1000).toISOString() }],
    [
      'a newer rejection replaced it',
      { audit_log: [rejection(START - 1000), rejection(START + 2 * 60 * 1000)] },
    ],
  ])('drops a rejection retry when %s', async (_label, change) => {
    store.db.bookings = [rejected()];
    await firstAttemptIsLimited('customer_rejected');
    store.db.bookings = [rejected(change)];
    later(5);

    expect(await retryDueNotifications()).toEqual({ ok: true, summary: { attempted: 0, skipped: 1 } });
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('keeps the language of the first attempt', async () => {
    await firstAttemptIsLimited();
    logs()[0]!.customer_locale = 'en';
    later(5);

    await retryDueNotifications();

    const body = JSON.parse(mockFetch.mock.calls[0]![1]!.body as string) as { html: string };
    expect(body.html).toContain('lang="en"');
    expect(logs()[1]!.customer_locale).toBe('en');
  });

  it('reports failure when the data cannot be read', async () => {
    store.broken = true;

    expect(await retryDueNotifications()).toEqual({ ok: false });
  });
});
