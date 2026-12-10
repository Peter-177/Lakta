// @vitest-environment node
// AI-authored (Claude Code), feature 009.
/** T062, T063: what the app reads about a booking paid from the balance, on a real database. */
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { getBooking } from '@/lib/booking/get-booking';
import { getCustomerBookings } from '@/lib/booking/get-customer-bookings';
import { cancelBooking } from '@/lib/booking/cancel-booking';
import { getAdminBookingDetail } from '@/lib/admin/get-admin-booking-detail';
import { getAdminBookings } from '@/lib/admin/get-admin-bookings';
import { getAdminBookingQueue } from '@/lib/admin/get-admin-booking-queue';
import { getDashboardStats } from '@/lib/admin/get-dashboard-stats';
import { createAppDb, confirmedBooking, futureHours, type AppDb } from '../../helpers/app-db';
import { addMoney, pay } from '../../helpers/wallet-db';

const person = vi.hoisted(() => ({
  userId: 'user_a' as string | null,
  role: undefined as string | undefined,
}));

vi.mock('@/lib/supabase/server', async () => (await import('../../helpers/app-db')).supabaseServerMock);
vi.mock('@/lib/auth/session', () => ({
  auth: async () => ({ userId: person.userId, sessionClaims: { metadata: { role: person.role } } }),
  currentUser: async () => ({ publicMetadata: { role: person.role } }),
}));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/lib/email/notify-booking', () => ({ queueBookingNotification: vi.fn() }));

let app: AppDb;
let balanceId: string;
let receiptId: string;

const asCustomer = () => Object.assign(person, { userId: 'user_a', role: undefined });
const asAdmin = () => Object.assign(person, { userId: 'admin_1', role: 'admin' });

beforeAll(async () => {
  app = await createAppDb();
}, 60_000);

beforeEach(async () => {
  // Receipt links are signed with it. A made-up value.
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'test-secret');
  await app.fake.reset();
  asCustomer();
  // One of each: 3 hours from the balance (600), and 2 hours by receipt (deposit 100).
  await addMoney(app, 'user_a', 1000);
  balanceId = (await pay(app, 'user_a', futureHours(5, 4, 3))).booking_id;
  receiptId = (await confirmedBooking(app, 'user_a', futureHours(6))).bookingId;
});

describe('reading how a booking was paid', () => {
  it('tells the customer pages what was taken from the balance', async () => {
    const balance = await getBooking(balanceId);
    const receipt = await getBooking(receiptId);
    expect(balance).toMatchObject({ ok: true, booking: { status: 'confirmed', paidFromBalanceEgp: 600 } });
    expect(receipt).toMatchObject({ ok: true, booking: { paidFromBalanceEgp: null, depositAmountEgp: 100 } });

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

describe('reading what a cancellation returned and kept', () => {
  const amountsRead = async () => {
    const mine = await getBooking(balanceId);
    if (!mine.ok) throw new Error(mine.error);
    const list = await getCustomerBookings('user_a');
    asAdmin();
    const detail = await getAdminBookingDetail({ bookingId: balanceId });
    const rows = await getAdminBookings({});
    if (!detail.ok || !rows.ok) throw new Error('admin read failed');
    asCustomer();
    return [
      mine.booking.balanceCancellation,
      list.find((b) => b.id === balanceId)!.balanceCancellation,
      detail.booking.balanceCancellation,
      rows.bookings.find((b) => b.id === balanceId)!.balanceCancellation,
    ];
  };

  it('is empty before one, and the same on every screen after it', async () => {
    expect(await amountsRead()).toEqual([null, null, null, null]);

    expect(await cancelBooking({ bookingId: balanceId, acceptedReturnEgp: 600 })).toMatchObject({ ok: true });

    const amounts = { returnedEgp: 600, keptEgp: 0 };
    expect(await amountsRead()).toEqual([amounts, amounts, amounts, amounts]);
  });

  it('is empty for a cancelled receipt booking', async () => {
    await cancelBooking({ bookingId: receiptId, acceptedOutcome: 'refundable', instapayDestination: '01012345678' });
    expect(await getBooking(receiptId)).toMatchObject({
      booking: { status: 'cancelled_refundable', balanceCancellation: null },
    });
  });

  // The receipt path would create an InstaPay refund for money that belongs in the balance.
  it('never happens through the receipt path', async () => {
    const result = await cancelBooking({
      bookingId: balanceId,
      acceptedOutcome: 'refundable',
      instapayDestination: '01012345678',
    });
    expect(result).toMatchObject({ ok: false, error: 'NOT_RECEIPT_BOOKING' });
    expect(await getBooking(balanceId)).toMatchObject({ booking: { status: 'confirmed' } });
  });
});
