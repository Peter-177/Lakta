// AI-authored (Claude Code), feature 009.
/** T060: paying from the balance inside the booking dialog (US3). */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { SlotCalendar } from '@/components/ui/slot-calendar';
import { parseSelection, saveSelection } from '@/components/ui/booking-calendar/saved-selection';
import { createBooking } from '@/lib/booking/create-booking';
import { getBalanceQuote, type BalanceQuote } from '@/lib/wallet/get-balance-quote';
import { payWithBalance } from '@/lib/wallet/pay-with-balance';
import { generateHourSlots } from '@/lib/slots/generate-day-slots';
import ar from '../../../messages/ar.json';
import en from '../../../messages/en.json';

const STUDIO_ID = '00000000-0000-0000-0000-000000000001';
const KEY = `booking-selection:${STUDIO_ID}`;
const clerk = vi.hoisted(() => ({ isLoaded: true, isSignedIn: true }));
const router = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn() }));

vi.mock('@clerk/nextjs', () => ({ useAuth: () => clerk }));
vi.mock('next/navigation', () => ({ useRouter: () => router }));
vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: React.AnchorHTMLAttributes<HTMLAnchorElement>) => (
    <a href={href} {...rest}>{children}</a>
  ),
}));
vi.mock('@/lib/booking/create-booking', () => ({ createBooking: vi.fn() }));
vi.mock('@/lib/wallet/get-balance-quote', () => ({ getBalanceQuote: vi.fn() }));
vi.mock('@/lib/wallet/pay-with-balance', () => ({ payWithBalance: vi.fn() }));

const slots = generateHourSlots({ operatingDayDate: '2030-12-07', studioTimezone: 'Africa/Cairo' });
const hours = (from: number, count: number) => slots.slice(from, from + count).map((s) => s.startUtc);
const labels = new Proxy({} as Record<string, string>, { get: (_, key) => String(key) }) as never;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

/** 3 hours at 200: 600, and 300 is kept after the deadline. */
const quote = (changes: Partial<BalanceQuote> = {}): BalanceQuote => ({
  hourPriceEgp: 200,
  hours: 3,
  totalEgp: 600,
  balanceEgp: 1000,
  balanceAfterEgp: 400,
  missingEgp: 0,
  freeCancellationDeadlineUtc: '2030-12-06T06:00:00.000Z',
  keptIfLateEgp: 300,
  returnedIfLateEgp: 300,
  topUpPending: false,
  ...changes,
});
const short = (changes: Partial<BalanceQuote> = {}) =>
  quote({ balanceEgp: 250, balanceAfterEgp: null, missingEgp: 350, ...changes });
const answers = (value: BalanceQuote) => vi.mocked(getBalanceQuote).mockResolvedValue({ ok: true, quote: value });

function open({ locale = 'en' as 'ar' | 'en', balance = true, chosen = hours(2, 3), resume = true } = {}) {
  saveSelection(STUDIO_ID, { hours: chosen, resume });
  return render(
    <SlotCalendar
      slots={slots}
      locale={locale}
      studioId={STUDIO_ID}
      signInUrl={`/${locale}/sign-in`}
      labels={labels}
      balanceLabels={balance ? (locale === 'ar' ? ar : en).wallet.pay : undefined}
    />,
  );
}
const dialog = () => within(screen.getByRole('dialog', { hidden: true }));
const payButton = () => screen.findByRole('button', { name: 'Pay 600 EGP from your balance' });
const anyPayButton = () => screen.queryByRole('button', { name: /from your balance/ });
const receiptButton = () => screen.getByRole('button', { name: 'phoneSubmit' }) as HTMLButtonElement;
const shown = () => screen.getByRole('dialog').textContent!;
const sentIds = () => vi.mocked(payWithBalance).mock.calls.map(([input]) => input.requestId);

describe('paying from the balance in the booking dialog', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    Object.assign(clerk, { isLoaded: true, isSignedIn: true });
    saveSelection(STUDIO_ID, { hours: [], resume: false });
    answers(quote());
  });
  afterEach(cleanup);

  it('shows nothing and asks for nothing while the balance is off', () => {
    open({ balance: false });
    expect(shown()).not.toMatch(/balance|InstaPay instead|Or send/i);
    expect(getBalanceQuote).not.toHaveBeenCalled();
    expect(receiptButton()).toBeTruthy();
  });

  it('asks for the balance only once the dialog is open', async () => {
    const user = userEvent.setup();
    open({ resume: false });
    expect(dialog().queryByText('Your balance')).toBeNull();
    expect(getBalanceQuote).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Continue' }));
    await payButton();
    expect(getBalanceQuote).toHaveBeenCalledWith({ studioId: STUDIO_ID, hourStartsUtc: hours(2, 3) });
  });

  it('asks for nothing from a signed-out visitor', () => {
    clerk.isSignedIn = false;
    open();
    expect(getBalanceQuote).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Sign in to continue' })).toBeTruthy();
  });

  it('shows the full price, the balance, what is left and both cancellation outcomes', async () => {
    open();
    await payButton();
    expect(shown()).toContain('3 hours × 200 EGP');
    expect(shown()).toContain('600 EGP');
    expect(shown()).toContain('1000 EGP');
    expect(shown()).toContain('400 EGP');
    expect(shown()).toMatch(/cancel by .*2030.*the full 600 EGP returns to your balance/);
    expect(shown()).toContain('After that, 300 EGP is kept and 300 EGP returns');
    expect(shown()).toContain('confirmed immediately');
    expect(shown()).toContain('Or send the deposit by InstaPay');
    expect(receiptButton().disabled).toBe(false);
    // The terms must not read as something the site can do today.
    expect(shown()).toContain('You cannot cancel a balance booking on the site yet. Contact the studio.');
  });

  it('says it in Arabic', async () => {
    open({ locale: 'ar' });
    await screen.findByRole('button', { name: 'ادفع ٦٠٠ ج.م من رصيدك' });
    expect(shown()).toContain('رصيدك بعد الدفع');
    expect(shown()).toContain('٤٠٠ ج.م');
    expect(shown()).toContain('٣٠٠ ج.م');
    expect(shown()).toContain('أو حوّل العربون بإنستاباي');
    expect(shown()).toContain('لسه مينفعش تلغي حجز الرصيد من الموقع. تواصل مع الاستوديو.');
    expect(shown()).not.toMatch(/\{\w+\}/);
  });

  it('says when there is no free-cancellation window', async () => {
    answers(quote({ freeCancellationDeadlineUtc: null }));
    open();
    await payButton();
    expect(shown()).toContain('No free cancellation window: a cancellation keeps 300 EGP and returns 300 EGP');
    expect(shown()).not.toContain('If you cancel by');
  });

  it('offers no partial payment: it shows what is missing and how to add it', async () => {
    answers(short());
    const user = userEvent.setup();
    open();
    const link = await screen.findByRole('link', { name: 'Top up your balance' });

    expect(shown()).toContain('350 EGP short');
    expect(anyPayButton()).toBeNull();
    expect(link.getAttribute('href')).toBe('/en/wallet');
    expect(shown()).toContain('A top-up waiting for review does not hold these hours');
    expect(shown()).toContain('Or send the deposit by InstaPay');
    expect(receiptButton().disabled).toBe(false);

    // The chosen times are there again after topping up.
    link.addEventListener('click', (e) => e.preventDefault());
    await user.click(link);
    expect(parseSelection(window.localStorage.getItem(KEY), Date.now())).toEqual({
      hours: hours(2, 3),
      resume: true,
    });
  });

  it('says a waiting top-up does not count yet', async () => {
    answers(short({ topUpPending: true }));
    open();
    await screen.findByRole('link', { name: 'Top up your balance' });
    expect(shown()).toContain('You have a top-up waiting for review. It is not in your balance yet');
  });

  it('shows nothing when the wallet is closed', async () => {
    vi.mocked(getBalanceQuote).mockResolvedValue({ ok: false, error: 'NOT_AVAILABLE' });
    open();
    await waitFor(() => expect(getBalanceQuote).toHaveBeenCalled());
    await waitFor(() => expect(screen.queryByText('Checking your balance…')).toBeNull());
    expect(shown()).not.toMatch(/balance|Or send/i);
  });

  it.each([
    ['answers with an error', () => vi.mocked(getBalanceQuote).mockResolvedValue({ ok: false, error: 'INTERNAL' })],
    ['does not answer', () => vi.mocked(getBalanceQuote).mockRejectedValue(new Error('offline'))],
  ])('keeps the InstaPay way when the balance read %s', async (_, arrange) => {
    arrange();
    open();
    await screen.findByText(/could not check your balance/);
    expect(anyPayButton()).toBeNull();
    expect(receiptButton().disabled).toBe(false);
  });

  it('pays, goes to the booking and forgets the chosen times', async () => {
    vi.mocked(payWithBalance).mockResolvedValue({ ok: true, bookingId: 'abc' });
    const user = userEvent.setup();
    open();
    await user.type(screen.getByRole('textbox'), '01012345678');
    await user.click(await payButton());

    await waitFor(() => expect(router.push).toHaveBeenCalledWith('/en/booking/abc/checkout'));
    expect(payWithBalance).toHaveBeenCalledWith({
      studioId: STUDIO_ID,
      hourStartsUtc: hours(2, 3),
      expectedTotalEgp: 600,
      requestId: expect.stringMatching(UUID),
      phoneNumber: '01012345678',
      locale: 'en',
    });
    expect(window.localStorage.getItem(KEY)).toBeNull();
    expect(createBooking).not.toHaveBeenCalled();
  });

  it('blocks both ways of paying while a payment is on its way', async () => {
    let finish!: (value: { ok: false; error: 'MISSING_PHONE' }) => void;
    vi.mocked(payWithBalance).mockReturnValue(new Promise((resolve) => { finish = resolve; }));
    const user = userEvent.setup();
    open();
    await user.click(await payButton());

    const busy = screen.getByRole('button', { name: 'Paying…' }) as HTMLButtonElement;
    expect(busy.disabled).toBe(true);
    expect(receiptButton().disabled).toBe(true);
    expect(payWithBalance).toHaveBeenCalledTimes(1);

    // It must end: React ties pending actions together, across tests too.
    finish({ ok: false, error: 'MISSING_PHONE' });
    await waitFor(() => expect(receiptButton().disabled).toBe(false));
  });

  it.each([
    ['PRICE_CHANGED', 'The price changed'],
    ['INSUFFICIENT_BALANCE', 'Your balance changed'],
  ] as const)('after %s it shows new numbers and waits for a new tap', async (error, message) => {
    vi.mocked(payWithBalance).mockResolvedValue({ ok: false, error });
    const user = userEvent.setup();
    open();
    await payButton();
    answers(quote({ hourPriceEgp: 250, totalEgp: 750, balanceAfterEgp: 250 }));
    await user.click(await payButton());

    await screen.findByRole('button', { name: 'Pay 750 EGP from your balance' });
    expect(shown()).toContain(message);
    expect(payWithBalance).toHaveBeenCalledTimes(1);
  });

  it('handles a taken hour like the other way of booking', async () => {
    vi.mocked(payWithBalance).mockResolvedValue({ ok: false, error: 'SLOT_CONFLICT' });
    const user = userEvent.setup();
    open();
    await user.click(await payButton());

    await screen.findByText('conflict');
    expect(router.refresh).toHaveBeenCalled();
  });

  // The booking may exist: pressing again must reach the database as the same request.
  it('keeps one request id when no answer came back, and says what to check', async () => {
    vi.mocked(payWithBalance)
      .mockResolvedValueOnce({ ok: false, error: 'INTERNAL' })
      .mockRejectedValueOnce(new Error('offline'));
    const user = userEvent.setup();
    open();
    await user.click(await payButton());

    await screen.findByText(/could not confirm the payment/);
    expect(shown()).toContain('will not charge you twice');
    expect(screen.getByRole('link', { name: 'Open My Bookings' }).getAttribute('href')).toBe('/en/bookings');
    expect(getBalanceQuote).toHaveBeenCalledTimes(1);

    await user.click(await payButton());
    await waitFor(() => expect(payWithBalance).toHaveBeenCalledTimes(2));
    await screen.findByText(/could not confirm the payment/);
    expect(sentIds()[1]).toBe(sentIds()[0]);
  });

  it('uses a new request id for different times, and the old one again for the first times', async () => {
    vi.mocked(payWithBalance).mockResolvedValue({ ok: false, error: 'INTERNAL' });
    const user = userEvent.setup();
    open({ chosen: [...hours(1, 2), ...hours(6, 2)] });
    answers(quote({ hours: 4, totalEgp: 600 }));
    await user.click(await payButton());
    await screen.findByText(/could not confirm the payment/);

    await user.click(within(screen.getByRole('dialog')).getAllByRole('button', { name: /remove/i })[1]!);
    await user.click(await payButton());
    await waitFor(() => expect(payWithBalance).toHaveBeenCalledTimes(2));

    expect(sentIds()[1]).not.toBe(sentIds()[0]);
  });

  it('points to My Bookings when an earlier try already paid', async () => {
    vi.mocked(payWithBalance).mockResolvedValue({
      ok: false, error: 'REQUEST_ALREADY_USED', bookingId: 'abc',
    });
    const user = userEvent.setup();
    open();
    await user.click(await payButton());

    await screen.findByText(/earlier try already paid/);
    expect(screen.getByRole('link', { name: 'Open My Bookings' })).toBeTruthy();
    expect(router.push).not.toHaveBeenCalled();
  });

  it.each([
    ['MISSING_PHONE', 'Enter a valid phone number.'],
    ['SLOT_IN_PAST', 'already started'],
    ['NOT_AUTHENTICATED', 'Nothing was taken from your balance'],
  ] as const)('explains the refusal %s', async (error, message) => {
    vi.mocked(payWithBalance).mockResolvedValue({ ok: false, error });
    const user = userEvent.setup();
    open();
    await user.click(await payButton());
    await waitFor(() => expect(shown()).toContain(message));
  });

  // A slow answer for the earlier times must not replace the newer numbers.
  it('ignores a quote that arrives for times no longer chosen', async () => {
    let late!: (value: { ok: true; quote: BalanceQuote }) => void;
    vi.mocked(getBalanceQuote)
      .mockReturnValueOnce(new Promise((resolve) => { late = resolve; }))
      .mockResolvedValue({ ok: true, quote: quote() });
    const user = userEvent.setup();
    open({ chosen: [...hours(1, 2), ...hours(6, 2)] });
    await screen.findByText('Checking your balance…');

    await user.click(within(screen.getByRole('dialog')).getAllByRole('button', { name: /remove/i })[1]!);
    await payButton();
    late({ ok: true, quote: quote({ totalEgp: 800 }) });

    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByRole('button', { name: 'Pay 800 EGP from your balance' })).toBeNull();
    expect(await payButton()).toBeTruthy();
  });
});

describe('the payment messages', () => {
  it('have the same keys and the same placeholders in both languages', () => {
    const holes = (text: string) => (text.match(/\{\w+\}/g) ?? []).sort();
    expect(Object.keys(ar.wallet.pay)).toEqual(Object.keys(en.wallet.pay));
    for (const key of Object.keys(en.wallet.pay) as (keyof typeof en.wallet.pay)[]) {
      expect(holes(ar.wallet.pay[key]), key).toEqual(holes(en.wallet.pay[key]));
    }
  });
});
