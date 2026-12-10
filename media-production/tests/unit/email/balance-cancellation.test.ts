// @vitest-environment node
// AI-authored (Claude Code), feature 009.
/** T071: the cancellation emails state what returned and what was kept (FR-025). */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildPayload, loadNotifiableBooking } from '@/lib/email/notify-booking';
import { renderEmail } from '@/lib/email/templates';
import type { BookingNotificationType } from '@/types/notifications';
import { createAppDb, confirmedBooking, futureHours, type AppDb } from '../../helpers/app-db';
import { addMoney, cancelBalance, pay } from '../../helpers/wallet-db';

vi.mock('@/lib/supabase/server', async () => (await import('../../helpers/app-db')).supabaseServerMock);

let app: AppDb;

beforeAll(async () => {
  app = await createAppDb();
}, 60_000);
beforeEach(async () => {
  await app.fake.reset();
  vi.stubEnv('NEXT_PUBLIC_APP_URL', 'https://studio.test');
});
afterEach(() => vi.unstubAllEnvs());

const render = async (bookingId: string, type: BookingNotificationType) =>
  renderEmail(await buildPayload((await loadNotifiableBooking(bookingId))!, type));

const pastDeadline = (bookingId: string) =>
  app.db.query("UPDATE bookings SET free_cancellation_deadline_utc = now() - interval '1 minute' WHERE id = $1", [
    bookingId,
  ]);

/** A 3-hour balance booking (600 of 1000), cancelled in time or late. */
async function cancelled(locale: 'ar' | 'en', when: 'in-time' | 'late') {
  await addMoney(app, 'user_a', 1000);
  const { booking_id } = await pay(app, 'user_a', futureHours(5, 4, 3), { p_locale: locale });
  if (when === 'late') await pastDeadline(booking_id);
  // Late: 3 hours at 50 an hour are kept, 150 of the 600.
  const result = await cancelBalance(app, booking_id, when === 'late' ? 450 : 600);
  if (!result.ok) throw new Error(result.error);
  return booking_id;
}

/** The receipt wording would be false for money that went back to the balance. */
const RECEIPT_WORDING = /InstaPay|deposit|non-refundable|refunded|Refund|إنستاباي|العربون|استرداد/i;

describe('cancellation emails of a booking paid from the balance', () => {
  it('states a full return', async () => {
    const email = await render(await cancelled('en', 'in-time'), 'customer_cancelled_refundable');

    expect(email.subject).toBe('Booking Cancelled — Full Amount Returned to Your Balance');
    expect(email.html).toContain('Returned to your balance: <strong>600 EGP</strong>');
    expect(email.html).toContain('Kept: <strong>0 EGP</strong>');
    expect(email.html + email.subject).not.toMatch(/Booking reference|LK-/);
    expect(email.html + email.subject).not.toMatch(RECEIPT_WORDING);
  });

  it('states what a late cancellation kept and returned', async () => {
    const email = await render(await cancelled('en', 'late'), 'customer_cancelled_forfeited');

    expect(email.subject).toBe('Booking Cancelled — 150 EGP Kept');
    expect(email.html).toContain('Returned to your balance: <strong>450 EGP</strong>');
    expect(email.html).toContain('Kept: <strong>150 EGP</strong>');
    expect(email.html + email.subject).not.toMatch(RECEIPT_WORDING);
  });

  it.each([
    ['in-time', 'customer_cancelled_refundable', 'تم إلغاء حجزك — المبلغ كله رجع لرصيدك', '٦٠٠ ج.م', '٠ ج.م'],
    ['late', 'customer_cancelled_forfeited', 'تم إلغاء حجزك — اتخصم ١٥٠ ج.م', '٤٥٠ ج.م', '١٥٠ ج.م'],
  ] as const)('says it in Arabic (%s)', async (when, type, subject, returned, kept) => {
    const email = await render(await cancelled('ar', when), type);

    expect(email.subject).toBe(subject);
    expect(email.html).toContain('lang="ar"');
    expect(email.html).toContain(`رجع لرصيدك: <strong>${returned}</strong>`);
    expect(email.html).toContain(`اتخصم: <strong>${kept}</strong>`);
    expect(email.html + email.subject).not.toMatch(RECEIPT_WORDING);
  });

  // A cheaper hour can leave nothing to return: the kept deposit is then the whole price.
  it('says so when nothing returned', async () => {
    await app.db.query('UPDATE studios SET hour_price_egp = 100');
    try {
      await addMoney(app, 'user_a', 1000);
      const { booking_id } = await pay(app, 'user_a', futureHours(5), { p_expected_total: 200 });
      // The deposit is 50 an hour now, so an old booking (100 an hour) stands for the case.
      await app.db.query('UPDATE bookings SET deposit_amount_egp = 200 WHERE id = $1', [booking_id]);
      await pastDeadline(booking_id);
      expect(await cancelBalance(app, booking_id, 0)).toMatchObject({ ok: true });

      const email = await render(booking_id, 'customer_cancelled_forfeited');
      expect(email.html).toContain('Returned to your balance: <strong>0 EGP</strong>');
      expect(email.html).toContain('Kept: <strong>200 EGP</strong>');
    } finally {
      await app.db.query('UPDATE studios SET hour_price_egp = 200');
    }
  });

  it('fails, so nothing false is sent, when the amounts are missing', async () => {
    await addMoney(app, 'user_a', 1000);
    const { booking_id } = await pay(app, 'user_a', futureHours(5, 4, 3));
    await expect(render(booking_id, 'customer_cancelled_refundable')).rejects.toThrow(/no cancellation record/);
  });
});

describe('cancellation emails of a receipt booking', () => {
  async function receiptBooking() {
    const { bookingId } = await confirmedBooking(app, 'user_b', futureHours(6));
    return bookingId;
  }

  it('still promises the InstaPay refund', async () => {
    const email = await render(await receiptBooking(), 'customer_cancelled_refundable');
    expect(email.subject).toBe('Booking Cancelled — Refund Pending');
    expect(email.html).toContain('100 EGP will be refunded to your InstaPay account within 24–48 hours.');
    expect(email.html).not.toContain('balance');
  });

  it('still says the deposit is kept', async () => {
    const email = await render(await receiptBooking(), 'customer_cancelled_forfeited');
    expect(email.subject).toBe('Booking Cancelled — Deposit Non-Refundable');
    expect(email.html).toContain('The 100 EGP deposit is non-refundable under our policy.');
    expect(email.html).not.toContain('balance');
  });
});
