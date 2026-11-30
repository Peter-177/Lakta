// @vitest-environment node
// AI-authored (Claude Code), feature 009.
/** T062, T063: what the app reads about a booking paid from the balance, on a real database. */
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { getBooking } from '@/lib/booking/get-booking';
import { getCustomerBookings } from '@/lib/booking/get-customer-bookings';
import { getCancellationPreview } from '@/lib/booking/get-cancellation-preview';
import { cancelBooking } from '@/lib/booking/cancel-booking';
import { getAdminBookingDetail } from '@/lib/admin/get-admin-booking-detail';
import { getAdminBookings } from '@/lib/admin/get-admin-bookings';
import { getAdminBookingQueue } from '@/lib/admin/get-admin-booking-queue';
import { getDashboardStats } from '@/lib/admin/get-dashboard-stats';
import { createAppDb, confirmedBooking, futureHours, type AppDb } from '../../helpers/app-db';
import { addMoney, pay } from '../../helpers/wallet-db';

const clerk = vi.hoisted(() => ({
  userId: 'user_a' as string | null,
  role: undefined as string | undefined,
}));

vi.mock('@/lib/supabase/server', async () => (await import('../../helpers/app-db')).supabaseServerMock);
vi.mock('@clerk/nextjs/server', () => ({
  auth: async () => ({ userId: clerk.userId, sessionClaims: { metadata: { role: clerk.role } } }),
  currentUser: async () => ({ publicMetadata: { role: clerk.role } }),
}));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/lib/email/notify-booking', () => ({ queueBookingNotification: vi.fn() }));

let app: AppDb;
let balanceId: string;
let receiptId: string;

const asCustomer = () => Object.assign(clerk, { userId: 'user_a', role: undefined });
const asAdmin = () => Object.assign(clerk, { userId: 'admin_1', role: 'admin' });

beforeAll(async () => {
  app = await createAppDb();
}, 60_000);

beforeEach(async () => {
  // Receipt links are signed with it. A made-up value.
  vi.stubEnv('CLERK_SECRET_KEY', 'test-secret');
  await app.fake.reset();
  asCustomer();
  // One of each: 3 hours from the balance (600), and 2 hours by receipt (deposit 200).
  await addMoney(app, 'user_a', 1000);
  balanceId = (await pay(app, 'user_a', futureHours(5, 4, 3))).booking_id;
  receiptId = (await confirmedBooking(app, 'user_a', futureHours(6))).bookingId;
});

describe('reading how a booking was paid', () => {
  it('tells the customer pages what was taken from the balance', async () => {
    const balance = await getBooking(balanceId);
    const receipt = await getBooking(receiptId);
    expect(balance).toMatchObject({ ok: true, booking: { status: 'confirmed', paidFromBalanceEgp: 600 } });
    expect(receipt).toMatchObject({ ok: true, booking: { paidFromBalanceEgp: null, depositAmountEgp: 200 } });

    const list = await getCustomerBookings('user_a');
    expect(Object.fromEntries(list.map((b) => [b.id, b.paidFromBalanceEgp]))).toEqual({
      [balanceId]: 600,
      [receiptId]: null,
    });
  });

  it('tells the admin pages the same', async () => {
    asAdmin();
    expect(await getAdminBookingDetail({ bookingId: balanceId })).toMatchObject({
      ok: true,
      booking: {
        paidFromBalanceEgp: 600,
        proofHistory: [],
        confirmedBy: null,
        auditLog: expect.arrayContaining([expect.objectContaining({ action: 'paid_from_balance' })]),
      },
    });
    expect(await getAdminBookingDetail({ bookingId: receiptId })).toMatchObject({
      ok: true,
      booking: { paidFromBalanceEgp: null },
    });

    const rows = await getAdminBookings({});
    if (!rows.ok) throw new Error(rows.error);
    expect(Object.fromEntries(rows.bookings.map((b) => [b.id, b.paidFromBalanceEgp]))).toEqual({
      [balanceId]: 600,
      [receiptId]: null,
    });
  });

  // A balance booking never waits for review.
  it('counts both kinds as confirmed and puts no balance booking in the review queue', async () => {
    asAdmin();
    expect(await getDashboardStats()).toMatchObject({
      ok: true,
      stats: { total: 2, confirmed: 2, proof_uploaded: 0 },
    });
    expect(await getAdminBookingQueue()).toMatchObject({ ok: true, bookings: [] });
  });
});

describe('cancelling a booking paid from the balance, before Phase 7', () => {
  // The old cancel screen would promise an InstaPay refund that the database refuses.
  it('shows no refund outcome', async () => {
    expect(await getCancellationPreview({ bookingId: balanceId })).toEqual({
      ok: false,
      error: 'BALANCE_CANCEL_UNAVAILABLE',
    });
    expect(await getCancellationPreview({ bookingId: receiptId })).toMatchObject({ ok: true });
  });

  it('still hides another customer’s booking', async () => {
    Object.assign(clerk, { userId: 'user_b' });
    expect(await getCancellationPreview({ bookingId: balanceId })).toEqual({
      ok: false,
      error: 'NOT_AUTHORIZED',
    });
  });

  it('is refused by the database, and nothing changes', async () => {
    const result = await cancelBooking({
      bookingId: balanceId,
      acceptedOutcome: 'refundable',
      instapayDestination: '01012345678',
    });
    expect(result).toMatchObject({ ok: false, error: 'NOT_RECEIPT_BOOKING' });
    expect(await getBooking(balanceId)).toMatchObject({ booking: { status: 'confirmed' } });
  });
});
