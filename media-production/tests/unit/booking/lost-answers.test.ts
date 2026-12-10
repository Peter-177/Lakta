// AI-authored (Claude Code), feature 009.
/**
 * The database saves the change and its answer never arrives. The saved change must be
 * reported as done, and the customer's email written once. When what is saved is not
 * what this request sent, or cannot be read, the result stays unknown.
 */
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { confirmBooking } from '@/lib/admin/confirm-booking';
import { rejectBooking } from '@/lib/admin/reject-booking';
import { cancelBooking } from '@/lib/booking/cancel-booking';
import { createBooking } from '@/lib/booking/create-booking';
import { queueBookingNotification } from '@/lib/email/notify-booking';
import { STUDIO_ID } from '../../helpers/booking-db';
import { addMoney, pay } from '../../helpers/wallet-db';
import { confirmedBooking, createAppDb, futureHours, reserve, submitProof, type AppDb } from '../../helpers/app-db';

const person = vi.hoisted(() => ({ userId: 'user_a' as string }));

vi.mock('@/lib/auth/session', () => ({
  auth: async () => ({ userId: person.userId }),
  currentUser: async () => ({
    id: person.userId,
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
  person.userId = 'user_a';
  vi.mocked(queueBookingNotification).mockReset();
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

const emails = () => vi.mocked(queueBookingNotification).mock.calls.map(([, type]) => type);
const statusOf = async (id: string) =>
  (await app.row<{ status: string }>('SELECT status FROM bookings WHERE id = $1', [id])).status;

/** An email the app already wrote, `minutesAgo` minutes ago. */
async function recordEmail(bookingId: string, type: string, minutesAgo = 0) {
  await app.db.query(
    `INSERT INTO notification_logs (booking_id, notification_type, recipient_email, subject, customer_locale,
       status, attempt_number, first_attempt_at, is_retry_eligible, created_at)
     VALUES ($1, $2, 'customer@example.com', 'Subject', 'en', 'sent', 1, now(), false,
       now() - make_interval(mins => $3))`,
    [bookingId, type, minutesAgo],
  );
}

/** What earlier steps of a test wrote is not the subject of the next one. */
const forgetEmails = () => vi.mocked(queueBookingNotification).mockClear();

async function underReview() {
  const { booking_id } = await reserve(app, 'user_a');
  const { proof_id } = await submitProof(app, booking_id, 'user_a');
  return { bookingId: booking_id, expectedProofId: proof_id };
}

const uploadAgain = async (bookingId: string) => (await submitProof(app, bookingId, 'user_a')).proof_id;

describe('a lost answer while reserving by InstaPay', () => {
  it('the second try shows the saved order', async () => {
    const order = { studioId: STUDIO_ID, hourStartsUtc: futureHours(), phoneNumber: '01012345678' };
    app.fake.failNext('rpc:booking_create', { after: true });

    expect(await createBooking(order)).toEqual({ ok: false, error: 'INTERNAL' });
    const again = await createBooking(order);

    const saved = await app.row<{ id: string }>('SELECT id FROM bookings');
    expect(again).toMatchObject({ ok: false, error: 'EXISTING_PENDING_BOOKING', existingBookingId: saved.id });
  });
});

describe('a lost answer while confirming', () => {
  it('reports the saved confirmation and writes the email', async () => {
    const booking = await underReview();
    app.fake.failNext('rpc:booking_confirm', { after: true });

    expect(await confirmBooking(booking)).toEqual({ ok: true });
    expect(await statusOf(booking.bookingId)).toBe('confirmed');
    expect(emails()).toEqual(['customer_confirmed']);
  });

  it('stays unknown when nothing was saved', async () => {
    const booking = await underReview();
    app.fake.failNext('rpc:booking_confirm');

    expect(await confirmBooking(booking)).toEqual({ ok: false, error: 'INTERNAL' });
    expect(await statusOf(booking.bookingId)).toBe('proof_uploaded');
    expect(emails()).toEqual([]);
  });

  it('writes no second email when this confirmation already has one', async () => {
    const booking = await underReview();
    await confirmBooking(booking);
    await recordEmail(booking.bookingId, 'customer_confirmed');
    forgetEmails();
    app.fake.failNext('rpc:booking_confirm');

    expect(await confirmBooking(booking)).toEqual({ ok: true });
    expect(emails()).toEqual([]);
  });

  it('does not claim the confirmation of another admin', async () => {
    const booking = await underReview();
    await app.rpc('booking_confirm', {
      p_booking_id: booking.bookingId, p_admin_id: 'admin_2', p_proof_id: booking.expectedProofId,
    });
    app.fake.failNext('rpc:booking_confirm');

    expect(await confirmBooking(booking)).toEqual({ ok: false, error: 'INTERNAL' });
    expect(emails()).toEqual([]);
  });

  it('does not claim the confirmation of a newer receipt', async () => {
    const booking = await underReview();
    await rejectBooking({ ...booking, reason: 'The receipt is unclear' });
    const newer = await uploadAgain(booking.bookingId);
    await confirmBooking({ ...booking, expectedProofId: newer });
    forgetEmails();
    app.fake.failNext('rpc:booking_confirm');

    expect(await confirmBooking(booking)).toEqual({ ok: false, error: 'INTERNAL' });
    expect(emails()).toEqual([]);
  });

  it('stays unknown when the booking cannot be read', async () => {
    const booking = await underReview();
    app.fake.failNext('rpc:booking_confirm', { after: true });
    app.fake.failNext('select:bookings');

    expect(await confirmBooking(booking)).toEqual({ ok: false, error: 'INTERNAL' });
    expect(emails()).toEqual([]);
  });
});

describe('a lost answer while rejecting', () => {
  const REASON = 'The receipt is unclear';
  const rejectSaved = (bookingId: string, proofId: string, reason = REASON, admin = 'admin_2') =>
    app.rpc('booking_reject', {
      p_booking_id: bookingId, p_admin_id: admin, p_proof_id: proofId, p_reason: reason,
    });

  it('reports the saved rejection and writes the email', async () => {
    const booking = await underReview();
    app.fake.failNext('rpc:booking_reject', { after: true });

    expect(await rejectBooking({ ...booking, reason: REASON })).toEqual({ ok: true });
    expect(await statusOf(booking.bookingId)).toBe('awaiting_payment');
    expect(emails()).toEqual(['customer_rejected']);
  });

  // An order can be rejected several times: an earlier email must not hide this one.
  it('writes the email of a second rejection although the first has one', async () => {
    const booking = await underReview();
    await rejectBooking({ ...booking, reason: REASON });
    await recordEmail(booking.bookingId, 'customer_rejected', 5);
    const expectedProofId = await uploadAgain(booking.bookingId);
    forgetEmails();
    app.fake.failNext('rpc:booking_reject', { after: true });

    expect(await rejectBooking({ ...booking, expectedProofId, reason: REASON })).toEqual({ ok: true });
    expect(emails()).toEqual(['customer_rejected']);
  });

  it('writes no second email when this rejection already has one', async () => {
    const booking = await underReview();
    await rejectBooking({ ...booking, reason: REASON });
    await recordEmail(booking.bookingId, 'customer_rejected');
    forgetEmails();
    app.fake.failNext('rpc:booking_reject');

    expect(await rejectBooking({ ...booking, reason: REASON })).toEqual({ ok: true });
    expect(emails()).toEqual([]);
  });

  it('finds a long reason that the cut left ending in a space', async () => {
    const booking = await underReview();
    app.fake.failNext('rpc:booking_reject', { after: true });

    expect(await rejectBooking({ ...booking, reason: `${'a'.repeat(499)} and more` })).toEqual({ ok: true });
    expect(emails()).toEqual(['customer_rejected']);
  });

  it('stays unknown when nothing was saved', async () => {
    const booking = await underReview();
    app.fake.failNext('rpc:booking_reject');

    expect(await rejectBooking({ ...booking, reason: REASON })).toEqual({ ok: false, error: 'INTERNAL' });
    expect(emails()).toEqual([]);
  });

  it('does not claim a rejection saved with another reason', async () => {
    const booking = await underReview();
    await rejectSaved(booking.bookingId, booking.expectedProofId, 'Another reason');
    app.fake.failNext('rpc:booking_reject');

    expect(await rejectBooking({ ...booking, reason: REASON })).toEqual({ ok: false, error: 'INTERNAL' });
    expect(emails()).toEqual([]);
  });

  it('does not claim the rejection of a newer receipt', async () => {
    const booking = await underReview();
    await rejectSaved(booking.bookingId, booking.expectedProofId);
    await rejectSaved(booking.bookingId, await uploadAgain(booking.bookingId));
    app.fake.failNext('rpc:booking_reject');

    expect(await rejectBooking({ ...booking, reason: REASON })).toEqual({ ok: false, error: 'INTERNAL' });
    expect(emails()).toEqual([]);
  });

  it.each(['select:bookings', 'select:payment_proofs'])('stays unknown when %s fails', async (read) => {
    const booking = await underReview();
    app.fake.failNext('rpc:booking_reject', { after: true });
    app.fake.failNext(read);

    expect(await rejectBooking({ ...booking, reason: REASON })).toEqual({ ok: false, error: 'INTERNAL' });
    expect(emails()).toEqual([]);
  });
});

describe('a lost answer while cancelling a receipt booking', () => {
  async function confirmed() {
    return (await confirmedBooking(app, 'user_a', futureHours(10))).bookingId;
  }
  const refundable = (bookingId: string, instapayDestination = '01012345678') => ({
    bookingId, acceptedOutcome: 'refundable' as const, instapayDestination,
  });
  const unknown = { ok: false, error: 'INTERNAL', actualOutcome: undefined };

  it('reports the saved cancellation, leaves one refund and writes the email', async () => {
    const id = await confirmed();
    app.fake.failNext('rpc:booking_cancel', { after: true });

    expect(await cancelBooking(refundable(id))).toEqual({ ok: true, outcome: 'refundable' });
    expect(await statusOf(id)).toBe('cancelled_refundable');
    expect(
      (await app.row<{ n: number }>("SELECT count(*)::int AS n FROM refund_records WHERE status = 'pending'")).n,
    ).toBe(1);
    expect(emails()).toEqual(['customer_cancelled_refundable']);
  });

  it('does the same after the free window, without a refund', async () => {
    const id = await confirmed();
    await app.db.query(
      "UPDATE bookings SET free_cancellation_deadline_utc = now() - interval '1 minute' WHERE id = $1",
      [id],
    );
    app.fake.failNext('rpc:booking_cancel', { after: true });

    expect(await cancelBooking({ bookingId: id, acceptedOutcome: 'forfeited' })).toEqual({
      ok: true, outcome: 'forfeited',
    });
    expect(emails()).toEqual(['customer_cancelled_forfeited']);
  });

  it('writes no second email when this cancellation already has one', async () => {
    const id = await confirmed();
    await cancelBooking(refundable(id));
    await recordEmail(id, 'customer_cancelled_refundable');
    forgetEmails();
    app.fake.failNext('rpc:booking_cancel');

    expect(await cancelBooking(refundable(id))).toEqual({ ok: true, outcome: 'refundable' });
    expect(emails()).toEqual([]);
  });

  it('stays unknown when nothing was saved', async () => {
    const id = await confirmed();
    app.fake.failNext('rpc:booking_cancel');

    expect(await cancelBooking(refundable(id))).toEqual(unknown);
    expect(await statusOf(id)).toBe('confirmed');
    expect(emails()).toEqual([]);
  });

  // The money goes where the saved refund says. Another number must not look saved.
  it('does not claim a refund saved to another InstaPay number', async () => {
    const id = await confirmed();
    await cancelBooking(refundable(id));
    forgetEmails();
    app.fake.failNext('rpc:booking_cancel');

    expect(await cancelBooking(refundable(id, '01198765432'))).toEqual(unknown);
    expect(emails()).toEqual([]);
  });

  // A cancelled balance booking has the same status. Its money did not go by InstaPay.
  it('does not claim a cancelled balance booking', async () => {
    await addMoney(app, 'user_a', 1000);
    const { booking_id } = await pay(app, 'user_a', futureHours(10));
    await cancelBooking({ bookingId: booking_id, acceptedReturnEgp: 400 });
    await app.db.query("UPDATE bookings SET status = 'cancelled_forfeited' WHERE id = $1", [booking_id]);
    forgetEmails();
    app.fake.failNext('rpc:booking_cancel');

    expect(await cancelBooking({ bookingId: booking_id, acceptedOutcome: 'forfeited' })).toEqual(unknown);
    expect(emails()).toEqual([]);
  });

  it('tells another customer nothing', async () => {
    const id = await confirmed();
    await cancelBooking(refundable(id));
    forgetEmails();
    person.userId = 'user_b';
    app.fake.failNext('rpc:booking_cancel');

    expect(await cancelBooking(refundable(id))).toEqual(unknown);
    expect(emails()).toEqual([]);
  });

  it.each(['select:bookings', 'select:refund_records'])('stays unknown when %s fails', async (read) => {
    const id = await confirmed();
    app.fake.failNext('rpc:booking_cancel', { after: true });
    app.fake.failNext(read);

    expect(await cancelBooking(refundable(id))).toEqual(unknown);
    expect(emails()).toEqual([]);
  });
});
