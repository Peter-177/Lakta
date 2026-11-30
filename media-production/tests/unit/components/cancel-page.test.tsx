import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import CancelBookingPage from '@/app/[locale]/booking/[bookingId]/cancel/page';
import { getCancellationPreview, type CancellationPreview } from '@/lib/booking/get-cancellation-preview';
import { cancelBooking, type CancelBookingResult } from '@/lib/booking/cancel-booking';

const router = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn() }));

vi.mock('@/lib/booking/get-cancellation-preview', () => ({ getCancellationPreview: vi.fn() }));
vi.mock('@clerk/nextjs/server', () => ({ currentUser: async () => ({ id: 'customer_1' }) }));
vi.mock('next/navigation', () => ({ redirect: vi.fn(), useRouter: () => router }));
vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: React.AnchorHTMLAttributes<HTMLAnchorElement>) => (
    <a href={href} {...rest}>{children}</a>
  ),
}));
vi.mock('@/lib/booking/cancel-booking', () => ({ cancelBooking: vi.fn() }));

type Locale = 'ar' | 'en';

const SESSIONS = [{ startUtc: '2030-12-07T08:00:00.000Z', endUtc: '2030-12-07T10:00:00.000Z' }];

/** A receipt booking inside its free window. */
const receipt = (over: Partial<CancellationPreview> = {}): CancellationPreview => ({
  outcome: 'refundable',
  freeCancellationDeadlineUtc: '2030-12-06T08:00:00.000Z',
  depositEgp: 500,
  slotStartUtc: SESSIONS[0]!.startUtc,
  sessions: SESSIONS,
  balance: null,
  ...over,
});

/** 3 hours from the balance: 600 paid, 300 kept after the deadline. */
const fromBalance = (
  when: 'in-time' | 'late' | 'no-window',
  over: Partial<CancellationPreview> = {},
): CancellationPreview =>
  receipt({
    outcome: when === 'in-time' ? 'refundable' : 'forfeited',
    freeCancellationDeadlineUtc: when === 'no-window' ? null : '2030-12-06T08:00:00.000Z',
    depositEgp: 300,
    balance:
      when === 'in-time'
        ? { totalPaidEgp: 600, returnedEgp: 600, keptEgp: 0 }
        : { totalPaidEgp: 600, returnedEgp: 300, keptEgp: 300 },
    ...over,
  });

const seed = (preview: CancellationPreview) =>
  vi.mocked(getCancellationPreview).mockResolvedValue({ ok: true, preview });

const page = async (locale: Locale = 'en') =>
  CancelBookingPage({ params: Promise.resolve({ locale, bookingId: 'b1' }) });
const html = async (locale: Locale) => renderToStaticMarkup(await page(locale));

const open = async (locale: Locale = 'en') => render(await page(locale));
const shown = () => document.body.textContent!;
const confirmButton = () => screen.getByRole('button') as HTMLButtonElement;
const answers = (result: CancelBookingResult) => vi.mocked(cancelBooking).mockResolvedValueOnce(result);
const sent = () => vi.mocked(cancelBooking).mock.calls.map(([input]) => input);

beforeEach(() => {
  vi.resetAllMocks();
  seed(receipt());
});
afterEach(cleanup);

describe('Cancel booking page, receipt booking', () => {
  it('writes the Arabic deposit with Arabic digits and names only the Cairo time zone', async () => {
    const markup = await html('ar');
    expect(markup).toContain('العربون: ٥٠٠ ج.م');
    expect(markup).not.toContain('500');
    expect(markup).not.toContain('أوروبا');
    expect(markup).toContain('توقيت القاهرة');
  });

  it('keeps "@instapay" left to right inside the Arabic hint', async () => {
    expect(await html('ar')).toContain('<bdi dir="ltr">@instapay</bdi>');
  });

  // 005 FR-008: the handle has no "@", so the form must not ask for one.
  it.each(['ar', 'en'] as const)('does not show an InstaPay example the server refuses (%s)', async (locale) => {
    const placeholder = (await html(locale)).match(/placeholder="([^"]*01x[^"]*)"/)?.[1];
    expect(placeholder).toBeDefined();
    expect(placeholder).not.toContain('@');
  });

  it('sends the accepted outcome and the InstaPay account, with no amount', async () => {
    const user = userEvent.setup();
    answers({ ok: true, outcome: 'refundable' });
    await open();
    expect(shown()).toContain('full refund of 500 EGP to the InstaPay account');

    await user.type(screen.getByPlaceholderText('01xxxxxxxxx or username'), '01012345678');
    await user.click(confirmButton());

    expect(sent()).toEqual([
      { bookingId: 'b1', acceptedOutcome: 'refundable', instapayDestination: '01012345678', reason: undefined },
    ]);
    await waitFor(() => expect(router.push).toHaveBeenCalledWith('/en/bookings'));
  });

  it('asks for no account once the free window closed', async () => {
    seed(receipt({ outcome: 'forfeited' }));
    await open();
    expect(shown()).toContain('Your deposit is non-refundable');
    expect(screen.queryByPlaceholderText('01xxxxxxxxx or username')).toBeNull();
  });
});

describe('Cancel booking page, balance booking', () => {
  /** Nothing about it goes to InstaPay, and no account is asked for. */
  const RECEIPT_WORDING = /InstaPay|instapay|Deposit|deposit|refund|إنستاباي|العربون|استرداد/;

  it.each([
    ['en', 'Paid from your balance: 600 EGP', 'Returns to your balance now', '600 EGP', 'Kept', '0 EGP'],
    ['ar', 'اتدفع من رصيدك: ٦٠٠ ج.م', 'يرجع لرصيدك دلوقتي', '٦٠٠ ج.م', 'يتخصم', '٠ ج.م'],
  ] as const)('shows both amounts and no receipt wording (%s)', async (locale, paid, back, backAmount, kept, keptAmount) => {
    seed(fromBalance('in-time'));
    await open(locale);

    expect(shown()).toContain(paid);
    expect(screen.getByTestId('returned').textContent).toBe(`${back}${backAmount}`);
    expect(screen.getByTestId('kept').textContent).toBe(`${kept}${keptAmount}`);
    expect(shown()).not.toMatch(RECEIPT_WORDING);
    // Only the reason is asked for.
    expect(document.querySelectorAll('input')).toHaveLength(0);
    expect(document.querySelectorAll('textarea')).toHaveLength(1);
  });

  it.each([
    ['en', 'in-time', 'You are within the free cancellation window'],
    ['en', 'late', 'The free cancellation window has closed'],
    ['en', 'no-window', 'This booking has no free cancellation window'],
    ['ar', 'in-time', 'أنت في فترة الإلغاء المجاني'],
    ['ar', 'late', 'فترة الإلغاء المجاني خلصت'],
    ['ar', 'no-window', 'الحجز ده مالوش فترة إلغاء مجاني'],
  ] as const)('says which window applies (%s, %s)', async (locale, when, heading) => {
    seed(fromBalance(when));
    await open(locale);
    expect(shown()).toContain(heading);
    expect(shown()).not.toMatch(RECEIPT_WORDING);
  });

  it('gives the deadline only while the full return is still possible', async () => {
    seed(fromBalance('in-time'));
    await open();
    expect(shown()).toMatch(/Cancel by .*2030.*to get the full amount back/);
    cleanup();

    seed(fromBalance('late'));
    await open();
    expect(shown()).not.toContain('Cancel by');
  });

  it('lists every session of the order', async () => {
    seed(
      fromBalance('in-time', {
        sessions: [...SESSIONS, { startUtc: '2030-12-14T08:00:00.000Z', endUtc: '2030-12-14T10:00:00.000Z' }],
      }),
    );
    await open();
    expect(shown()).toContain('Every session in this order will be cancelled');
    expect(shown()).toContain('7 December');
    expect(shown()).toContain('14 December');
  });

  it('sends the amount shown, and no InstaPay account', async () => {
    const user = userEvent.setup();
    seed(fromBalance('late'));
    answers({ ok: true, outcome: 'forfeited', amounts: { returnedEgp: 300, keptEgp: 300 } });
    await open();

    await user.type(screen.getByRole('textbox'), 'Plans changed');
    await user.click(screen.getByRole('button', { name: 'Cancel and return 300 EGP to my balance' }));

    expect(sent()).toEqual([{ bookingId: 'b1', acceptedReturnEgp: 300, reason: 'Plans changed' }]);
    await waitFor(() => expect(router.push).toHaveBeenCalledWith('/en/bookings'));
    expect(router.refresh).toHaveBeenCalled();
    // It stays disabled while the next page loads.
    expect(confirmButton().disabled).toBe(true);
  });

  it('names the amount on the button in Arabic, and says when nothing returns', async () => {
    seed(fromBalance('in-time'));
    await open('ar');
    expect(confirmButton().textContent).toBe('الغي الحجز ورجّع ٦٠٠ ج.م لرصيدي');
    cleanup();

    seed(fromBalance('late', { balance: { totalPaidEgp: 200, returnedEgp: 0, keptEgp: 200 } }));
    await open();
    expect(confirmButton().textContent).toBe('Cancel the booking, nothing returns');
  });

  // US4 scenario 3.
  it.each([
    ['en', 'The amounts changed, so nothing was cancelled.', 'Cancel and return 300 EGP to my balance', 'The free cancellation window has closed', '300 EGP'],
    ['ar', 'المبالغ اتغيرت، فمفيش حاجة اتلغت.', 'الغي الحجز ورجّع ٣٠٠ ج.م لرصيدي', 'فترة الإلغاء المجاني خلصت', '٣٠٠ ج.م'],
  ] as const)('shows changed amounts and waits for a new confirmation (%s)', async (locale, warning, button, heading, amount) => {
    const user = userEvent.setup();
    seed(fromBalance('in-time'));
    answers({ ok: false, error: 'AMOUNTS_CHANGED', actualAmounts: { returnedEgp: 300, keptEgp: 300 } });
    await open(locale);

    await user.click(confirmButton());

    await screen.findByRole('button', { name: button });
    expect(screen.getByRole('alert').textContent).toContain(warning);
    expect(shown()).toContain(heading);
    expect(screen.getByTestId('returned').textContent).toContain(amount);
    expect(screen.getByTestId('kept').textContent).toContain(amount);
    expect(shown()).not.toMatch(/Cancel by|استرداد كامل/);
    expect(router.push).not.toHaveBeenCalled();
    expect(sent()).toHaveLength(1);

    answers({ ok: true, outcome: 'forfeited', amounts: { returnedEgp: 300, keptEgp: 300 } });
    await user.click(confirmButton());
    expect(sent()[1]).toMatchObject({ acceptedReturnEgp: 300 });
  });

  it('sends one request for a double tap', async () => {
    const user = userEvent.setup();
    let finish!: (result: CancelBookingResult) => void;
    vi.mocked(cancelBooking).mockReturnValue(new Promise((resolve) => (finish = resolve)));
    seed(fromBalance('in-time'));
    await open();

    await user.click(confirmButton());
    await user.click(confirmButton());

    expect(sent()).toHaveLength(1);
    finish({ ok: true, outcome: 'refundable', amounts: { returnedEgp: 600, keptEgp: 0 } });
    await waitFor(() => expect(router.push).toHaveBeenCalled());
  });

  it.each([
    ['SESSION_STARTED', 'The session has already started and cannot be cancelled.', false],
    ['BOOKING_NOT_CONFIRMED', 'It may already be cancelled.', true],
    ['INTERNAL', 'We could not tell whether the booking was cancelled.', true],
    ['NOT_AUTHORIZED', 'The booking could not be cancelled.', true],
    ['BOOKING_NOT_FOUND', 'The booking could not be cancelled.', true],
    ['NOT_AUTHENTICATED', 'You are signed out. Sign in again to cancel.', true],
  ] as const)('explains %s', async (error, message, checkBookings) => {
    const user = userEvent.setup();
    seed(fromBalance('in-time'));
    answers({ ok: false, error });
    await open();

    await user.click(confirmButton());

    expect((await screen.findByRole('alert')).textContent).toContain(message);
    expect(screen.queryByRole('link', { name: 'Check My Bookings' }) !== null).toBe(checkBookings);
    expect(router.push).not.toHaveBeenCalled();
  });

  // The request may have reached the server before the connection broke.
  it('does not claim a failure when the request itself breaks', async () => {
    const user = userEvent.setup();
    seed(fromBalance('in-time'));
    vi.mocked(cancelBooking).mockRejectedValueOnce(new Error('offline'));
    await open();

    await user.click(confirmButton());

    expect((await screen.findByRole('alert')).textContent).toContain(
      'We could not tell whether the booking was cancelled.',
    );
    expect(screen.getByRole('link', { name: 'Check My Bookings' }).getAttribute('href')).toBe('/en/bookings');
  });
});
