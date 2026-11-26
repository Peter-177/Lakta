// @vitest-environment node
import { describe, it, expect, vi, beforeAll, beforeEach, afterAll, afterEach } from 'vitest';
import fs from 'fs';
import { confirmBooking } from '@/lib/admin/confirm-booking';
import { rejectBooking } from '@/lib/admin/reject-booking';
import { getAdminBookingDetail } from '@/lib/admin/get-admin-booking-detail';
import { GET } from '@/app/api/admin/proofs/[fileName]/route';
import { uploadPaymentProof } from '@/lib/booking/upload-proof';
import { buildPayload, loadNotifiableBooking, queueBookingNotification } from '@/lib/email/notify-booking';
import type { Booking, JsonDatabase } from '@/lib/db/json-store';

const BOOKING_ID = '00000000-0000-0000-0000-00000000000a';

const store = vi.hoisted(() => {
  const os = process.getBuiltinModule('os');
  const fsModule = process.getBuiltinModule('fs');
  return {
    db: null as unknown as JsonDatabase,
    userId: null as string | null,
    role: undefined as string | undefined,
    dir: fsModule.mkdtempSync(`${os.tmpdir()}/admin-test-`),
  };
});

vi.mock('@/lib/db/json-store', () => ({
  readDb: () => structuredClone(store.db),
  writeDb: (db: JsonDatabase) => {
    store.db = db;
  },
  UPLOADS_DIR: store.dir,
}));
vi.mock('@clerk/nextjs/server', () => ({
  auth: async () => ({ userId: store.userId, sessionClaims: { metadata: { role: store.role } } }),
  currentUser: async () => ({ publicMetadata: { role: store.role } }),
}));
vi.mock('@/lib/email/notify-booking', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/email/notify-booking')>()),
  queueBookingNotification: vi.fn(),
}));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);
const NOW = new Date('2026-12-01T10:00:00.000Z');
const HOUR = 60 * 60 * 1000;

const booking = () => store.db.bookings[0]!;
const asAdmin = () => Object.assign(store, { userId: 'admin_1', role: 'admin' });
const asCustomer = () => Object.assign(store, { userId: 'customer_1', role: undefined });

async function upload() {
  asCustomer();
  const data = new FormData();
  data.append('bookingId', BOOKING_ID);
  data.append('file', new File([PNG], 'receipt.png'));
  expect(await uploadPaymentProof(data)).toEqual({ ok: true });
  asAdmin();
}

/** What the admin sees on the review page. */
async function review() {
  const result = await getAdminBookingDetail({ bookingId: BOOKING_ID });
  if (!result.ok) throw new Error(result.error);
  return result.booking;
}

function open(link: string) {
  const url = new URL(link, 'http://localhost');
  const fileName = url.pathname.split('/').pop()!;
  return GET(new Request(url), { params: Promise.resolve({ fileName }) });
}

describe('admin review against the local store', () => {
  beforeAll(() => vi.stubEnv('CLERK_SECRET_KEY', 'test-secret'));
  afterAll(() => {
    vi.unstubAllEnvs();
    fs.rmSync(store.dir, { recursive: true, force: true });
  });
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    store.db = {
      studios: [],
      studio_schedules: [],
      notification_logs: [],
      bookings: [
        {
          id: BOOKING_ID,
          customer_id: 'customer_1',
          customer_name: 'Test',
          status: 'awaiting_payment',
          slot_start_utc: new Date(NOW.getTime() + 96 * HOUR).toISOString(),
          deposit_amount_egp: 200,
          payment_proof_url: null,
          rejection_count: 0,
          expires_at: new Date(NOW.getTime() + 12 * HOUR).toISOString(),
          updated_at: NOW.toISOString(),
        } as Booking,
      ],
    };
  });
  afterEach(() => vi.useRealTimers());

  it('lets only an admin open a receipt, through an unaltered link, for 15 minutes', async () => {
    await upload();
    const link = (await review()).currentProofSignedUrl!;

    const ok = await open(link);
    expect(ok.status).toBe(200);
    expect(ok.headers.get('content-type')).toBe('image/png');
    expect(ok.headers.get('cache-control')).toBe('private, no-store');
    expect(Buffer.from(await ok.arrayBuffer())).toEqual(PNG);

    expect((await open(link.replace(/signature=.{4}/, 'signature=0000'))).status).toBe(403);
    expect((await open(link.replace(/expires=\d+/, 'expires=9999999999'))).status).toBe(403);
    expect((await open('/api/admin/proofs/..%2Fdb.json')).status).toBe(404);

    asCustomer();
    expect((await open(link)).status).toBe(403);
    store.userId = null;
    expect((await open(link)).status).toBe(401);

    asAdmin();
    vi.setSystemTime(NOW.getTime() + 15 * 60 * 1000);
    expect((await open(link)).status).toBe(403);
  });

  it('confirms once and records the deadline and the audit entry', async () => {
    await upload();
    const input = { bookingId: BOOKING_ID, expectedProofId: (await review()).currentProofId! };

    expect(await confirmBooking(input)).toEqual({ ok: true });
    expect(await confirmBooking(input)).toEqual({ ok: false, error: 'ALREADY_DECIDED' });
    expect(booking()).toMatchObject({
      status: 'confirmed',
      confirmed_by: 'admin_1',
      expires_at: null,
      free_cancellation_deadline_utc: new Date(NOW.getTime() + 24 * HOUR).toISOString(),
    });
    expect(booking().audit_log).toHaveLength(1);
    expect(queueBookingNotification).toHaveBeenCalledWith(BOOKING_ID, 'customer_confirmed');
  });

  it('stays confirmed when the email fails', async () => {
    await upload();
    vi.mocked(queueBookingNotification).mockRejectedValueOnce(new Error('mail down'));
    const result = await confirmBooking({
      bookingId: BOOKING_ID,
      expectedProofId: (await review()).currentProofId!,
    });
    expect(result).toEqual({ ok: true });
    expect(booking().status).toBe('confirmed');
  });

  it('rejects with a fresh hold, keeps the old receipt, and refuses a stale decision', async () => {
    await upload();
    const first = (await review()).currentProofId!;
    vi.setSystemTime(NOW.getTime() + HOUR);

    expect(await rejectBooking({ bookingId: BOOKING_ID, expectedProofId: first, reason: ' Wrong amount ' }))
      .toEqual({ ok: true });
    expect(booking()).toMatchObject({
      status: 'awaiting_payment',
      rejection_count: 1,
      last_rejection_reason: 'Wrong amount',
      payment_proof_url: null,
      expires_at: new Date(NOW.getTime() + 13 * HOUR).toISOString(),
    });

    await upload();
    const detail = await review();
    expect(detail.currentProofId).not.toBe(first);
    expect(detail.proofHistory.map((p) => p.isCurrent)).toEqual([true, false]);
    expect((await open(detail.proofHistory[1]!.viewUrl)).status).toBe(200);

    // A tab still showing the first receipt cannot decide on the second.
    expect(await confirmBooking({ bookingId: BOOKING_ID, expectedProofId: first }))
      .toEqual({ ok: false, error: 'STALE_STATE' });
    expect(await rejectBooking({ bookingId: BOOKING_ID, expectedProofId: first, reason: 'x' }))
      .toEqual({ ok: false, error: 'STALE_STATE' });
    expect(booking().status).toBe('proof_uploaded');
  });

  it('allows repeated rejections without expiring the booking', async () => {
    for (let round = 1; round <= 3; round++) {
      await upload();
      await rejectBooking({
        bookingId: BOOKING_ID,
        expectedProofId: (await review()).currentProofId!,
        reason: `Round ${round}`,
      });
      expect(booking()).toMatchObject({ status: 'awaiting_payment', rejection_count: round });
    }
    expect(booking().proof_history).toHaveLength(3);
    expect(booking().audit_log).toHaveLength(3);
  });

  it('only allows confirming once the session has started', async () => {
    await upload();
    const proofId = (await review()).currentProofId!;
    vi.setSystemTime(Date.parse(booking().slot_start_utc));

    expect(await rejectBooking({ bookingId: BOOKING_ID, expectedProofId: proofId, reason: 'late' }))
      .toEqual({ ok: false, error: 'SESSION_ALREADY_STARTED' });
    expect(await confirmBooking({ bookingId: BOOKING_ID, expectedProofId: proofId })).toEqual({ ok: true });
    expect(booking().free_cancellation_deadline_utc).toBeNull();
  });

  it('refuses a customer who calls the actions directly', async () => {
    await upload();
    const proofId = (await review()).currentProofId!;
    asCustomer();
    expect(await confirmBooking({ bookingId: BOOKING_ID, expectedProofId: proofId }))
      .toEqual({ ok: false, error: 'NOT_AUTHORIZED' });
    expect(booking().status).toBe('proof_uploaded');
  });

  it.each(['customer_confirmed', 'customer_rejected'] as const)('can build the %s email', async (type) => {
    const loaded = await loadNotifiableBooking(BOOKING_ID);
    const payload = await buildPayload(loaded!, type);
    expect(payload.type).toBe(type);
    expect(payload.reuploadDeadlineUtc).toBe(type === 'customer_rejected' ? booking().expires_at : undefined);
  });
});
