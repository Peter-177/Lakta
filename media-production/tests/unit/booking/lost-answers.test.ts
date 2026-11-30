// AI-authored (Claude Code), feature 009.
/**
 * The database saves the change and its answer never arrives. What the person is told,
 * what happens when they try again, and whether the customer's email is still written.
 */
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { confirmBooking } from '@/lib/admin/confirm-booking';
import { rejectBooking } from '@/lib/admin/reject-booking';
import { cancelBooking } from '@/lib/booking/cancel-booking';
import { createBooking } from '@/lib/booking/create-booking';
import { queueBookingNotification } from '@/lib/email/notify-booking';
import { STUDIO_ID } from '../../helpers/booking-db';
import { confirmedBooking, createAppDb, futureHours, reserve, submitProof, type AppDb } from '../../helpers/app-db';

const clerk = vi.hoisted(() => ({ userId: 'user_a' as string }));

vi.mock('@clerk/nextjs/server', () => ({
  auth: async () => ({ userId: clerk.userId }),
  currentUser: async () => ({
    id: clerk.userId,
    fullName: 'Test Customer',
    primaryEmailAddress: { emailAddress: 'customer@example.com' },
    phoneNumbers: [],
  }),
}));
vi.mock('@/lib/auth/require-admin', () => ({ requireAdmin: async () => ({ ok: true, userId: 'admin_1' }) }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/lib/email/notify-booking', () => ({ queueBookingNotification: vi.fn() }));
vi.mock('@/lib/supabase/server', async () => (await import('../../helpers/app-db')).supabaseServerMock);

let app: AppDb;

beforeAll(async () => {
  app = await createAppDb();
}, 60_000);

beforeEach(async () => {
  await app.fake.reset();
  clerk.userId = 'user_a';
  vi.mocked(queueBookingNotification).mockReset();
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

const emails = () => vi.mocked(queueBookingNotification).mock.calls.map(([, type]) => type);
const statusOf = async (id: string) =>
  (await app.row<{ status: string }>('SELECT status FROM bookings WHERE id = $1', [id])).status;

async function underReview() {
  const { booking_id } = await reserve(app, 'user_a');
  const { proof_id } = await submitProof(app, booking_id, 'user_a');
  return { bookingId: booking_id, expectedProofId: proof_id };
}

describe('a lost answer where the app recovers', () => {
  it('an InstaPay reservation: the second try shows the saved order', async () => {
    const order = { studioId: STUDIO_ID, hourStartsUtc: futureHours(), phoneNumber: '01012345678' };
    app.fake.failNext('rpc:booking_create', { after: true });

    expect(await createBooking(order)).toEqual({ ok: false, error: 'INTERNAL' });
    const again = await createBooking(order);

    const saved = await app.row<{ id: string }>('SELECT id FROM bookings');
    expect(again).toMatchObject({ ok: false, error: 'EXISTING_PENDING_BOOKING', existingBookingId: saved.id });
  });
});

// KNOWN GAP 3 (concurrency-edge-cases.md). Wanted: the saved change is reported as done
// and the customer's email is written, as cancelling a balance booking and deciding a
// top-up already do. These tests record what happens today; a fix turns them red.
describe('KNOWN GAP: a lost answer where the customer never gets the email', () => {
  it('confirm: reported as failed, and the second try says another decision was made', async () => {
    const booking = await underReview();
    app.fake.failNext('rpc:booking_confirm', { after: true });

    expect(await confirmBooking(booking)).toEqual({ ok: false, error: 'INTERNAL' });
    expect(await statusOf(booking.bookingId)).toBe('confirmed');
    expect(await confirmBooking(booking)).toEqual({ ok: false, error: 'ALREADY_DECIDED' });
    expect(emails()).toEqual([]);
  });

  it('reject: the order waits for a new receipt and the customer is not told', async () => {
    const booking = await underReview();
    const rejection = { ...booking, reason: 'The receipt is unclear' };
    app.fake.failNext('rpc:booking_reject', { after: true });

    expect(await rejectBooking(rejection)).toEqual({ ok: false, error: 'INTERNAL' });
    expect(await statusOf(booking.bookingId)).toBe('awaiting_payment');
    expect(await rejectBooking(rejection)).toEqual({ ok: false, error: 'STALE_STATE' });
    expect(emails()).toEqual([]);
  });

  it('cancel a receipt booking: the refund waits and no cancellation email is written', async () => {
    const { bookingId } = await confirmedBooking(app, 'user_a', futureHours(10));
    const cancellation = { bookingId, acceptedOutcome: 'refundable' as const, instapayDestination: '01012345678' };
    app.fake.failNext('rpc:booking_cancel', { after: true });

    expect(await cancelBooking(cancellation)).toEqual({ ok: false, error: 'INTERNAL', actualOutcome: undefined });
    expect(await statusOf(bookingId)).toBe('cancelled_refundable');
    expect(await cancelBooking(cancellation)).toMatchObject({ ok: false, error: 'BOOKING_NOT_CONFIRMED' });
    expect((await app.row<{ n: number }>("SELECT count(*)::int AS n FROM refund_records WHERE status = 'pending'")).n).toBe(1);
    expect(emails()).toEqual([]);
  });
});
