// @vitest-environment node
// AI-authored (Claude Code), feature 009.
/** T061: the confirmation of a booking paid from the balance (FR-025). */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildPayload, loadNotifiableBooking } from '@/lib/email/notify-booking';
import { renderEmail } from '@/lib/email/templates';
import { createAppDb, confirmedBooking, futureHours, type AppDb } from '../../helpers/app-db';
import { addMoney, call, pay } from '../../helpers/wallet-db';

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

const render = async (bookingId: string) => {
  const payload = await buildPayload((await loadNotifiableBooking(bookingId))!, 'customer_confirmed');
  return renderEmail(payload).html;
};

/** A 3-hour balance booking: 600 EGP of 1000, so 150 (50 an hour) is kept after the deadline. */
async function balanceBooking(locale: 'ar' | 'en', hours = futureHours(5, 4, 3)) {
  await addMoney(app, 'user_a', 1000);
  const paid = await pay(app, 'user_a', hours, { p_locale: locale });
  return paid.booking_id;
}

describe('confirmation of a booking paid from the balance', () => {
  it('states what was paid, the balance after it and both cancellation outcomes', async () => {
    const html = await render(await balanceBooking('en'));

    expect(html).toContain('Paid from your balance: <strong>600 EGP</strong>');
    expect(html).toContain('Balance after this payment: <strong>400 EGP</strong>');
    expect(html).toContain('cancel by the deadline, the full 600 EGP returns to your balance');
    expect(html).toContain('After the deadline 150 EGP is kept and 450 EGP returns');
    expect(html).toContain('Full return if you cancel by:');
    // The site can cancel it now, so nothing sends the customer to the studio.
    expect(html).not.toMatch(/on the site yet|Contact the studio/);
    // The receipt wording would be false here.
    expect(html).not.toMatch(/deposit is refunded|non-refundable|Deposit:/i);
  });

  it('says it in Arabic with Arabic digits', async () => {
    const html = await render(await balanceBooking('ar'));

    expect(html).toContain('lang="ar"');
    expect(html).toContain('اتدفع من رصيدك: <strong>٦٠٠ ج.م</strong>');
    expect(html).toContain('رصيدك بعد الدفع: <strong>٤٠٠ ج.م</strong>');
    expect(html).toContain('١٥٠ ج.م');
    expect(html).toContain('٤٥٠ ج.م');
    expect(html).not.toContain('لسه مينفعش');
    expect(html).not.toContain('العربون يترد');
    expect(html).not.toContain('يسترد العربون');
  });

  // A retry an hour later must not show whatever the balance is by then.
  it('keeps the balance right after the payment', async () => {
    const id = await balanceBooking('en');
    await addMoney(app, 'user_a', 5000);
    expect(await render(id)).toContain('Balance after this payment: <strong>400 EGP</strong>');
  });

  it('says there is no free window when the session is within a day', async () => {
    const id = await balanceBooking('en');
    await app.db.query('UPDATE bookings SET free_cancellation_deadline_utc = NULL WHERE id = $1', [id]);
    const html = await render(id);

    expect(html).toContain('No free cancellation window: a cancellation keeps 150 EGP and returns 450 EGP');
    expect(html).not.toContain('Full return if you cancel by:');
  });

  it('fails, so nothing false is sent, when the payment cannot be read', async () => {
    const id = await balanceBooking('en');
    app.fake.failNext('select:wallet_entries');
    await expect(render(id)).rejects.toThrow(/\[db\]/);
  });

  it('leaves the receipt confirmation as it was', async () => {
    const { bookingId } = await confirmedBooking(app, 'user_b', futureHours(6));
    const html = await render(bookingId);

    expect(html).toContain('Deposit: 100 EGP');
    expect(html).toContain('The deposit is refunded if you cancel by the deadline');
    expect(html).not.toContain('balance');
    expect(html).not.toContain('Contact the studio.');
    expect(app.fake.calls).not.toContain('select:wallet_entries');
  });

  it('still cancels in the database as the email describes', async () => {
    const id = await balanceBooking('en');
    await app.db.query("UPDATE bookings SET free_cancellation_deadline_utc = now() - interval '1 minute' WHERE id = $1", [id]);
    expect(await call(app, 'booking_cancel_balance', {
      p_booking_id: id, p_customer_id: 'user_a', p_accepted_return: 450, p_reason: null,
    })).toMatchObject({ ok: true, kept_egp: 150, returned_egp: 450 });
  });
});
