// @vitest-environment node
// AI-authored (Claude Code), feature 009.
/** The admin's screens and decisions on a real database. */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { confirmBooking } from '@/lib/admin/confirm-booking';
import { rejectBooking } from '@/lib/admin/reject-booking';
import { markRefundComplete } from '@/lib/admin/mark-refund-complete';
import { getAdminBookingDetail } from '@/lib/admin/get-admin-booking-detail';
import { getAdminBookingQueue } from '@/lib/admin/get-admin-booking-queue';
import { getAdminBookings } from '@/lib/admin/get-admin-bookings';
import { getDashboardStats } from '@/lib/admin/get-dashboard-stats';
import { getPendingRefunds } from '@/lib/admin/get-pending-refunds';
import { getProofSignedUrl } from '@/lib/admin/get-proof-signed-url';
import { GET } from '@/app/api/admin/proofs/[fileName]/route';
import { uploadPaymentProof } from '@/lib/booking/upload-proof';
import { cancelBooking } from '@/lib/booking/cancel-booking';
import { buildPayload, loadNotifiableBooking, queueBookingNotification } from '@/lib/email/notify-booking';
import { dayHours, futureDay } from '../../helpers/booking-db';
import { createAppDb, reserve, type AppDb } from '../../helpers/app-db';

const clerk = vi.hoisted(() => ({
  userId: null as string | null,
  role: undefined as string | undefined,
}));

vi.mock('@/lib/supabase/server', async () => (await import('../../helpers/app-db')).supabaseServerMock);
vi.mock('@clerk/nextjs/server', () => ({
  auth: async () => ({ userId: clerk.userId, sessionClaims: { metadata: { role: clerk.role } } }),
  currentUser: async () => ({ publicMetadata: { role: clerk.role } }),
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

const DAY = futureDay(5);
let app: AppDb;
let bookingId: string;

const asAdmin = () => Object.assign(clerk, { userId: 'admin_1', role: 'admin' });
const asCustomer = () => Object.assign(clerk, { userId: 'customer_1', role: undefined });

const booking = () =>
  app.row<Record<string, unknown>>('SELECT * FROM bookings WHERE id = $1', [bookingId]);

async function upload() {
  asCustomer();
  const data = new FormData();
  data.append('bookingId', bookingId);
  data.append('file', new File([PNG], 'receipt.png'));
  expect(await uploadPaymentProof(data)).toEqual({ ok: true });
  asAdmin();
}

/** What the admin sees on the review page. */
async function review() {
  const result = await getAdminBookingDetail({ bookingId });
  if (!result.ok) throw new Error(result.error);
  return result.booking;
}

const decision = async () => ({ bookingId, expectedProofId: (await review()).currentProofId! });

function open(link: string) {
  const url = new URL(link, 'http://localhost');
  const fileName = url.pathname.split('/').pop()!;
  return GET(new Request(url), { params: Promise.resolve({ fileName }) });
}

beforeAll(async () => {
  vi.stubEnv('CLERK_SECRET_KEY', 'test-secret');
  app = await createAppDb();
}, 60_000);
afterAll(() => vi.unstubAllEnvs());

beforeEach(async () => {
  vi.clearAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  await app.fake.reset();
  bookingId = (await reserve(app, 'customer_1', dayHours(DAY).slice(2, 4))).booking_id;
  asAdmin();
});
afterEach(() => vi.useRealTimers());

describe('receipts', () => {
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
    clerk.userId = null;
    expect((await open(link)).status).toBe(401);

    asAdmin();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.now() + 15 * 60 * 1000 + 1000);
    expect((await open(link)).status).toBe(403);
  });

  it('refuses a file that no booking records, even with a valid link', async () => {
    await upload();
    const link = (await review()).currentProofSignedUrl!;
    await app.db.exec('UPDATE bookings SET current_proof_id = NULL; DELETE FROM payment_proofs');

    expect((await open(link)).status).toBe(404);
  });

  it('answers 404 when the stored file is gone and 500 when the database is down', async () => {
    await upload();
    const link = (await review()).currentProofSignedUrl!;

    app.fake.failNext('storage:download');
    expect((await open(link)).status).toBe(404);
    app.fake.settings.down = true;
    expect((await open(link)).status).toBe(500);
  });

  it('gives a link for a receipt only to an admin', async () => {
    await upload();
    const proofId = (await review()).currentProofId!;

    const result = await getProofSignedUrl({ proofId });
    expect(result).toMatchObject({ ok: true, expiresInSeconds: 900 });
    if (result.ok) expect((await open(result.signedUrl)).status).toBe(200);

    expect(await getProofSignedUrl({ proofId: 'bad' })).toEqual({ ok: false, error: 'NOT_FOUND' });
    asCustomer();
    expect(await getProofSignedUrl({ proofId })).toEqual({ ok: false, error: 'NOT_AUTHORIZED' });
  });
});

describe('decisions', () => {
  it('confirms once and records the deadline and the history', async () => {
    await upload();
    const input = await decision();

    expect(await confirmBooking(input)).toEqual({ ok: true });
    expect(await confirmBooking(input)).toEqual({ ok: false, error: 'ALREADY_DECIDED' });
    expect(await booking()).toMatchObject({ status: 'confirmed', confirmed_by: 'admin_1', expires_at: null });

    const detail = await review();
    expect(detail.auditLog.map((e) => e.action)).toEqual(['created', 'proof_uploaded', 'confirmed']);
    expect(detail.currentProofId).toBe(input.expectedProofId);
    expect(queueBookingNotification).toHaveBeenCalledWith(bookingId, 'customer_confirmed');
  });

  it('stays confirmed when the email fails', async () => {
    await upload();
    vi.mocked(queueBookingNotification).mockRejectedValueOnce(new Error('mail down'));

    expect(await confirmBooking(await decision())).toEqual({ ok: true });
    expect((await booking()).status).toBe('confirmed');
  });

  it('rejects with a fresh hold, keeps the old receipt, and refuses a stale decision', async () => {
    await upload();
    const first = await decision();

    expect(await rejectBooking({ ...first, reason: ' Wrong amount ' })).toEqual({ ok: true });
    expect(await booking()).toMatchObject({
      status: 'awaiting_payment',
      rejection_count: 1,
      last_rejection_reason: 'Wrong amount',
      current_proof_id: null,
    });
    expect((await review()).auditLog.at(-1)).toMatchObject({
      action: 'rejected',
      actorId: 'admin_1',
      metadata: { reason: 'Wrong amount' },
    });

    await upload();
    const detail = await review();
    expect(detail.currentProofId).not.toBe(first.expectedProofId);
    expect(detail.proofHistory.map((p) => p.isCurrent)).toEqual([true, false]);
    expect((await open(detail.proofHistory[1]!.viewUrl)).status).toBe(200);

    // A tab still showing the first receipt cannot decide on the second.
    expect(await confirmBooking(first)).toEqual({ ok: false, error: 'STALE_STATE' });
    expect(await rejectBooking({ ...first, reason: 'x' })).toEqual({ ok: false, error: 'STALE_STATE' });
    expect((await booking()).status).toBe('proof_uploaded');
  });

  it('only allows confirming once the session has started', async () => {
    await upload();
    const input = await decision();
    // Move the order into the past; its sessions move with it.
    await app.db.exec(`
      UPDATE bookings SET slot_start_utc = date_trunc('hour', now()) - interval '2 hours',
                          slot_end_utc = date_trunc('hour', now());
      UPDATE booking_sessions SET start_utc = date_trunc('hour', now()) - interval '2 hours',
                                  end_utc = date_trunc('hour', now());
    `);

    expect(await rejectBooking({ ...input, reason: 'late' }))
      .toEqual({ ok: false, error: 'SESSION_ALREADY_STARTED' });
    expect(await confirmBooking(input)).toEqual({ ok: true });
    expect((await booking()).free_cancellation_deadline_utc).toBeNull();
  });

  it('refuses a customer who calls the actions directly', async () => {
    await upload();
    const input = await decision();
    asCustomer();

    expect(await confirmBooking(input)).toEqual({ ok: false, error: 'NOT_AUTHORIZED' });
    expect((await booking()).status).toBe('proof_uploaded');
  });

  it.each(['customer_confirmed', 'customer_rejected'] as const)('can build the %s email', async (type) => {
    const loaded = await loadNotifiableBooking(bookingId);
    const payload = await buildPayload(loaded!, type);

    expect(payload).toMatchObject({ type, customerEmail: 'customer@example.com', depositAmountEgp: 200 });
    expect(payload.reuploadDeadlineUtc).toBe(
      type === 'customer_rejected' ? loaded!.expires_at : undefined,
    );
  });
});

describe('admin lists', () => {
  it('queues receipts, the one waiting longest first', async () => {
    await upload();
    const second = (await reserve(app, 'customer_2', dayHours(DAY).slice(8, 10))).booking_id;
    const first = bookingId;
    bookingId = second;
    asAdmin();
    await app.rpc('booking_submit_proof', {
      p_booking_id: second,
      p_customer_id: 'customer_2',
      p_storage_path: `${second}/${second}.png`,
      p_file_name: 'r.png',
      p_mime_type: 'image/png',
      p_file_size: 5,
    });
    await app.db.query(
      `UPDATE payment_proofs SET uploaded_at = now() - interval '1 hour' WHERE booking_id = $1`,
      [second],
    );

    const queue = await getAdminBookingQueue();
    if (!queue.ok) throw new Error(queue.error);
    expect(queue.bookings.map((b) => b.id)).toEqual([second, first]);
    expect(queue.bookings[1]).toMatchObject({ proofMimeType: 'image/png', depositAmountEgp: 200 });
  });

  it('filters bookings by status and by the day of any session', async () => {
    const later = futureDay(12);
    const other = (await reserve(app, 'customer_2', [
      ...dayHours(DAY).slice(8, 10),
      ...dayHours(later).slice(0, 2),
    ])).booking_id;

    const ids = async (input: Parameters<typeof getAdminBookings>[0]) => {
      const result = await getAdminBookings(input);
      if (!result.ok) throw new Error(result.error);
      expect(result.total).toBe(result.bookings.length);
      return result.bookings.map((b) => b.id);
    };

    expect(await ids({})).toEqual([other, bookingId]);
    expect(await ids({ dateFrom: later, dateTo: later })).toEqual([other]);
    expect(await ids({ dateFrom: DAY, dateTo: DAY })).toEqual([other, bookingId]);
    // A day between the two sessions has neither.
    expect(await ids({ dateFrom: futureDay(9), dateTo: futureDay(9) })).toEqual([]);
    expect(await ids({ statusFilter: 'confirmed' })).toEqual([]);
    expect(await ids({ dateFrom: 'not-a-date' })).toEqual([other, bookingId]);
  });

  it('counts bookings by status', async () => {
    await upload();
    await confirmBooking(await decision());
    await reserve(app, 'customer_2', dayHours(DAY).slice(8, 10));

    expect(await getDashboardStats()).toMatchObject({
      ok: true,
      stats: { total: 2, confirmed: 1, awaiting_payment: 1, expired: 0 },
    });
  });

  it('lists a pending refund and records it once', async () => {
    await upload();
    await confirmBooking(await decision());
    asCustomer();
    expect(await cancelBooking({ bookingId, acceptedOutcome: 'refundable', instapayDestination: '01012345678' }))
      .toMatchObject({ ok: true });
    asAdmin();

    const pending = await getPendingRefunds();
    if (!pending.ok) throw new Error(pending.error);
    expect(pending.refunds).toEqual([
      expect.objectContaining({ bookingId, amountEgp: 200, instapayDestination: '01012345678' }),
    ]);

    const input = { refundId: pending.refunds[0]!.id, adminReference: 'REF-1' };
    expect(await markRefundComplete(input)).toEqual({ ok: true });
    expect(await markRefundComplete(input)).toEqual({ ok: false, error: 'ALREADY_COMPLETED' });
    expect(await getPendingRefunds()).toEqual({ ok: true, refunds: [] });
  });

  it('refuses every list to a customer', async () => {
    asCustomer();
    const results = [
      await getAdminBookingQueue(),
      await getAdminBookings({}),
      await getDashboardStats(),
      await getPendingRefunds(),
      await getAdminBookingDetail({ bookingId }),
    ];

    for (const result of results) expect(result).toEqual({ ok: false, error: 'NOT_AUTHORIZED' });
    expect(app.fake.calls).toEqual([]);
  });

  it('reports INTERNAL, never an empty list, when the data cannot be read', async () => {
    app.fake.settings.down = true;
    const results = [
      await getAdminBookingQueue(),
      await getAdminBookings({}),
      await getDashboardStats(),
      await getPendingRefunds(),
      await getAdminBookingDetail({ bookingId }),
    ];

    for (const result of results) expect(result).toEqual({ ok: false, error: 'INTERNAL' });
  });
});
