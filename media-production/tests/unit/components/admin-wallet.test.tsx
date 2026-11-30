// AI-authored (Claude Code), feature 009.
/** T074: the admin's page for one customer's balance. Nothing is recorded without a deliberate confirmation. */
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import AdminCustomerWalletPage from '@/app/[locale]/admin/wallets/[customerId]/page';
import AdminTopUpsPage from '@/app/[locale]/admin/top-ups/page';
import { PayBackForm, type PayBackLabels } from '@/components/admin/pay-back-form';
import {
  getCustomerBalances,
  getCustomerWallet,
  payBackBalance,
  type CustomerWallet,
  type PayBackResult,
} from '@/lib/admin/customer-wallet';
import { getTopUpQueue } from '@/lib/admin/top-ups';
import { translate } from '../../helpers/messages';

const admin = vi.hoisted(() => ({ ok: true }));
const router = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn() }));

vi.mock('@/lib/admin/customer-wallet', () => ({
  getCustomerWallet: vi.fn(),
  getCustomerBalances: vi.fn(),
  payBackBalance: vi.fn(),
}));
vi.mock('@/lib/admin/top-ups', () => ({ getTopUpQueue: vi.fn(), approveTopUp: vi.fn(), rejectTopUp: vi.fn() }));
vi.mock('@/lib/auth/require-admin', () => ({
  requireAdmin: async () => (admin.ok ? { ok: true, userId: 'admin_1' } : { ok: false, error: 'NOT_AUTHORIZED' }),
}));
vi.mock('next-intl/server', async () => (await import('../../helpers/messages')).nextIntlServerMock);
vi.mock('next/navigation', () => ({
  useRouter: () => router,
  redirect: (to: string) => {
    throw new Error(`REDIRECT ${to}`);
  },
}));

type Locale = 'ar' | 'en';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

const wallet = (over: Partial<CustomerWallet> = {}): CustomerWallet => ({
  customerId: 'user_a',
  customerName: 'Mona Adel',
  customerEmail: 'mona@example.com',
  balanceEgp: 700,
  history: [
    {
      id: 'e3', type: 'pay_back', amountEgp: -100, balanceAfterEgp: 700, createdAtUtc: '2030-12-03T10:00:00.000Z',
      booking: null, reason: 'Asked for it', transferReference: 'OUT-77',
      recordedBy: { adminId: 'admin_2', isMe: false },
    },
    {
      id: 'e2', type: 'booking_payment', amountEgp: -400, balanceAfterEgp: 800, createdAtUtc: '2030-12-02T10:00:00.000Z',
      booking: { id: 'b-1', referenceCode: 'LK-ABC123' }, reason: null, transferReference: null, recordedBy: null,
    },
    {
      id: 'e1', type: 'top_up', amountEgp: 1200, balanceAfterEgp: 1200, createdAtUtc: '2030-12-01T10:00:00.000Z',
      booking: null, reason: null, transferReference: null, recordedBy: { adminId: 'admin_1', isMe: true },
    },
  ],
  ...over,
});

const seed = (value: CustomerWallet | null = wallet()) =>
  vi.mocked(getCustomerWallet).mockResolvedValue({ ok: true, wallet: value });

const html = async (locale: Locale = 'en') =>
  renderToStaticMarkup(
    await AdminCustomerWalletPage({ params: Promise.resolve({ locale, customerId: 'user_a' }) }),
  );
const text = (markup: string) => markup.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

beforeEach(() => {
  vi.resetAllMocks();
  admin.ok = true;
  seed();
});
afterEach(cleanup);

describe('the admin’s customer balance page', () => {
  it('sends anyone else home without reading anything', async () => {
    admin.ok = false;
    await expect(html()).rejects.toThrow('REDIRECT /en');
    expect(getCustomerWallet).not.toHaveBeenCalled();
  });

  it('shows who the customer is, the balance and the history with references', async () => {
    const page = await html();
    const words = text(page);

    expect(words).toContain('Mona Adel');
    expect(words).toContain('mona@example.com');
    expect(words).toContain('Balance now 700 EGP');
    expect(words).toContain('Money paid back');
    expect(words).toContain('Taken 100 EGP');
    expect(words).toContain('Added 1200 EGP');
    expect(words).toContain('Transfer reference: OUT-77');
    expect(words).toContain('Reason shown to the customer: Asked for it');
    expect(words).toContain('Recorded by you');
    expect(words).toContain('Recorded by another admin admin_2');
    // The customer's wording would be wrong here.
    expect(words).not.toContain('sent money back to you');
    // The admin booking page, not the customer's, which would send the admin home.
    expect(page).toContain('href="/en/admin/booking/b-1"');
    expect(page).not.toContain('/en/booking/b-1');
    expect(page).toMatch(/href="\/en\/admin\/top-ups"[^>]*aria-current="page"|aria-current="page"[^>]*href="\/en\/admin\/top-ups"/);
  });

  it('is written in Arabic with Arabic digits, references left to right', async () => {
    const page = await html('ar');
    expect(page).toContain('٧٠٠ ج.م');
    expect(page).toContain(translate('ar', 'walletAdmin')('type-pay_back'));
    expect(page).toMatch(/<bdi dir="ltr"[^>]*>OUT-77<\/bdi>/);
    expect(page).not.toMatch(/\{\w+\}/);
  });

  it.each(['en', 'ar'] as const)('says when the address has no balance at all, and offers no form (%s)', async (locale) => {
    seed(null);
    const page = await html(locale);
    expect(page).toContain(translate(locale, 'walletAdmin')('none'));
    expect(page).not.toContain('<form');
  });

  it('offers no form when there is nothing to pay back', async () => {
    seed(wallet({ balanceEgp: 0, history: [] }));
    const page = await html();
    expect(page).toContain(translate('en', 'walletAdmin.pay-back')('nothing-to-pay'));
    expect(page).toContain(translate('en', 'walletAdmin')('history-empty'));
    expect(page).not.toContain('<form');
  });

  it('shows an error, never an empty balance, when it cannot be read', async () => {
    vi.mocked(getCustomerWallet).mockResolvedValue({ ok: false, error: 'INTERNAL' });
    const page = await html();
    expect(page).toContain(translate('en', 'walletAdmin')('load-error'));
    expect(page).not.toContain('Balance now');
    expect(page).not.toContain('<form');
  });

  // FR-023: the open item from Phase 6, and the studio sends the money itself.
  it.each([
    ['en', 'Send the money by InstaPay first. This only records it: the site sends no money.', 'The customer reads this reason in their history.'],
    ['ar', 'ابعت الفلوس بإنستاباي الأول. الخطوة دي بتسجّل بس، والموقع مابيبعتش فلوس.', 'العميل هيقرا السبب ده في سجل رصيده.'],
  ] as const)('warns before anything is typed (%s)', async (locale, sendFirst, readsReason) => {
    const page = await html(locale);
    expect(page).toContain(sendFirst);
    expect(page).toContain(readsReason);
  });
});

describe('recording a payment back', () => {
  const labels = (locale: Locale) =>
    translate(locale, 'walletAdmin').raw('pay-back') as unknown as PayBackLabels;

  const open = (balanceEgp = 700, locale: Locale = 'en') =>
    render(
      <PayBackForm customerId="user_a" customerName="Mona Adel" customerEmail="mona@example.com" balanceEgp={balanceEgp} locale={locale} labels={labels(locale)} />,
    );
  const shown = () => document.body.textContent!;
  const answers = (result: PayBackResult) => vi.mocked(payBackBalance).mockResolvedValueOnce(result);
  const sent = () => vi.mocked(payBackBalance).mock.calls.map(([input]) => input);
  const button = (name: string | RegExp) => screen.getByRole('button', { name });
  const noButton = (name: string | RegExp) => screen.queryByRole('button', { name });

  async function fill(amount = '500', reference = 'OUT-1', reason = 'Asked for it') {
    const user = userEvent.setup();
    const set = async (label: RegExp, value: string) => {
      const input = screen.getByLabelText(label);
      await user.clear(input);
      if (value) await user.type(input, value);
    };
    await set(/Amount you sent/, amount);
    await set(/transfer reference/, reference);
    await set(/^Reason/, reason);
    await user.click(button('Continue'));
    return user;
  }
  const confirmName = 'I sent 500 EGP: record it';

  it('records nothing until the summary is confirmed', async () => {
    open();
    await fill();

    expect(payBackBalance).not.toHaveBeenCalled();
    const summary = screen.getByRole('group', { name: 'Check before recording' }).textContent!;
    // The studio keeps the first name only on a request: the email tells two customers apart.
    for (const part of ['Mona Adel', 'mona@example.com', 'Amount paid back500 EGP', 'Balance now700 EGP', 'Balance after200 EGP', 'OUT-1', 'Asked for it']) {
      expect(summary).toContain(part);
    }
    expect(summary).toContain('The customer will read');
    expect(summary).toContain('Once recorded, this cannot be changed or removed on the site.');
    expect(summary).toContain('the site sends no money');
  });

  it('sends the confirmed details once, then says what was recorded', async () => {
    open();
    const user = await fill();
    let finish!: (result: PayBackResult) => void;
    vi.mocked(payBackBalance).mockReturnValue(new Promise((resolve) => (finish = resolve)));

    await user.click(button(confirmName));
    await user.click(button('Recording...'));

    expect(sent()).toEqual([
      { customerId: 'user_a', amount: '500', reference: 'OUT-1', reason: 'Asked for it', requestId: expect.stringMatching(UUID) },
    ]);
    finish({ ok: true, balanceEgp: 200 });
    // The balance after this entry: a repeated request answers with it, however old.
    expect((await screen.findByRole('status')).textContent).toContain('Recorded: 500 EGP paid back. Balance after it: 200 EGP.');
    expect(router.refresh).toHaveBeenCalled();
  });

  // For example the customer booked while the admin was checking.
  it('will not record figures that are no longer true', async () => {
    const view = open();
    const user = await fill();

    view.rerender(
      <PayBackForm customerId="user_a" customerName="Mona Adel" customerEmail="mona@example.com" balanceEgp={300} locale="en" labels={labels('en')} />,
    );

    expect(screen.getByRole('alert').textContent).toContain('The balance changed to 300 EGP. Go back and check.');
    expect(noButton(confirmName)).toBeNull();
    await user.click(button('Back'));
    expect((screen.getByLabelText(/transfer reference/) as HTMLInputElement).value).toBe('OUT-1');
    expect(payBackBalance).not.toHaveBeenCalled();
  });

  it('keeps the success message when the reloaded balance is zero', async () => {
    const view = open(500);
    const user = await fill();
    answers({ ok: true, balanceEgp: 0 });
    await user.click(button(confirmName));
    await screen.findByRole('status');

    view.rerender(
      <PayBackForm customerId="user_a" customerName="Mona Adel" customerEmail="mona@example.com" balanceEgp={0} locale="en" labels={labels('en')} />,
    );
    expect(screen.getByRole('status').textContent).toContain('Recorded: 500 EGP');
  });

  it('starts empty again, with a new request id', async () => {
    open();
    let user = await fill();
    answers({ ok: true, balanceEgp: 200 });
    await user.click(button(confirmName));
    await user.click(await screen.findByRole('button', { name: 'Record another payment back' }));
    expect((screen.getByLabelText(/Amount you sent/) as HTMLInputElement).value).toBe('');

    user = await fill('500', 'OUT-1');
    answers({ ok: false, error: 'REFERENCE_USED' });
    await user.click(button(confirmName));
    expect(sent()[1]!.requestId).not.toBe(sent()[0]!.requestId);
  });

  it.each([
    [['', 'OUT-1', 'why'], 'Enter a whole amount in pounds.'],
    [['1.5', 'OUT-1', 'why'], 'Enter a whole amount in pounds.'],
    [['800', 'OUT-1', 'why'], 'The amount is more than the balance (700 EGP). Nothing was recorded.'],
    [['500', '', 'why'], 'Enter the transfer reference.'],
    [['500', 'OUT-1', ''], 'Write the reason.'],
  ] as const)('stays on the form for %o', async ([amount, reference, reason], message) => {
    open();
    await fill(amount, reference, reason);

    expect(screen.getByRole('alert').textContent).toContain(message);
    expect(screen.queryByRole('group')).toBeNull();
    expect(payBackBalance).not.toHaveBeenCalled();
  });

  it('accepts Arabic digits and shows Arabic amounts', async () => {
    open(700, 'ar');
    const user = userEvent.setup();
    await user.type(screen.getByLabelText(/المبلغ اللي بعته/), '٥٠٠');
    await user.type(screen.getByLabelText(/رقم تحويل إنستاباي/), 'OUT-1');
    await user.type(screen.getByLabelText(/^السبب/), 'طلبها');
    await user.click(button('متابعة'));

    expect(shown()).toContain('٥٠٠ ج.م');
    expect(shown()).toContain('٢٠٠ ج.م');
    expect(shown()).not.toMatch(/\{\w+\}/);
    answers({ ok: true, balanceEgp: 200 });
    await user.click(button('بعت ٥٠٠ ج.م: سجّلها'));
    expect(sent()[0]!.amount).toBe('500');
  });

  // The database does not compare the reason, so nothing may change after an unknown outcome.
  it.each([
    ['an answer that says nothing', () => answers({ ok: false, error: 'INTERNAL' })],
    ['a broken connection', () => vi.mocked(payBackBalance).mockRejectedValueOnce(new Error('offline'))],
  ])('locks everything after %s, and retries the same request', async (_, lose) => {
    open();
    const user = await fill();
    lose();
    await user.click(button(confirmName));

    expect((await screen.findByRole('alert')).textContent).toContain('We could not tell whether it was recorded.');
    expect(screen.getByRole('alert').textContent).toContain('Do not send the money again.');
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(noButton('Back')).toBeNull();

    await user.click(button('Reload the history'));
    expect(router.refresh).toHaveBeenCalled();

    answers({ ok: true, balanceEgp: 200 });
    await user.click(button('Try again with the same details'));
    expect(sent()[1]).toEqual(sent()[0]);
    expect((await screen.findByRole('status')).textContent).toContain('Recorded: 500 EGP');
  });

  it('keeps the first balance on the locked summary after the page reloads', async () => {
    const view = open();
    const user = await fill();
    answers({ ok: false, error: 'INTERNAL' });
    await user.click(button(confirmName));
    await screen.findByRole('alert');

    view.rerender(
      <PayBackForm customerId="user_a" customerName="Mona Adel" customerEmail="mona@example.com" balanceEgp={200} locale="en" labels={labels('en')} />,
    );
    expect(shown()).toContain('Balance after200 EGP');
    expect(shown()).toContain('Balance now700 EGP');
  });

  it('stays locked when a retry cannot even be checked', async () => {
    open();
    const user = await fill();
    answers({ ok: false, error: 'INTERNAL' });
    await user.click(button(confirmName));
    await screen.findByRole('alert');

    answers({ ok: false, error: 'NOT_AUTHENTICATED' });
    await user.click(button('Try again with the same details'));

    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('Sign in again.'));
    expect(screen.getByRole('alert').textContent).toContain('We could not tell whether it was recorded.');
    expect(screen.queryByRole('textbox')).toBeNull();
  });

  // The database checks the request id first, so a refusal of a retry means nothing was saved.
  it('opens the form again when a retry is refused by the records', async () => {
    open();
    const user = await fill();
    answers({ ok: false, error: 'INTERNAL' });
    await user.click(button(confirmName));
    await screen.findByRole('alert');

    answers({ ok: false, error: 'INSUFFICIENT_BALANCE', balanceEgp: 300 });
    await user.click(button('Try again with the same details'));

    await waitFor(() => expect(screen.getAllByRole('textbox').length).toBeGreaterThan(0));
    expect(screen.getByRole('alert').textContent).toContain('The amount is more than the balance (300 EGP).');
  });

  it.each([
    ['INSUFFICIENT_BALANCE', 'The amount is more than the balance (300 EGP). Nothing was recorded.', true],
    ['REFERENCE_USED', 'This reference is already recorded for a payment back.', false],
    ['REQUEST_ALREADY_USED', 'This request was already used. Nothing new was recorded.', true],
    ['NOT_AUTHORIZED', 'Sign in again.', false],
    ['INVALID_REQUEST', 'Nothing was recorded.', false],
  ] as const)('explains %s and keeps what was typed', async (error, message, reloads) => {
    open();
    const user = await fill();
    answers(error === 'INSUFFICIENT_BALANCE' ? { ok: false, error, balanceEgp: 300 } : { ok: false, error });
    await user.click(button(confirmName));

    expect((await screen.findByRole('alert')).textContent).toContain(message);
    expect((screen.getByLabelText(/transfer reference/) as HTMLInputElement).value).toBe('OUT-1');
    expect(router.refresh.mock.calls.length > 0).toBe(reloads);
  });

  it('keeps one request id while the amount and reference stay the same', async () => {
    open();
    let user = await fill();
    answers({ ok: false, error: 'NOT_AUTHORIZED' });
    await user.click(button(confirmName));
    await screen.findByRole('alert');

    user = await fill('500', 'OUT-1', 'Another reason');
    answers({ ok: false, error: 'NOT_AUTHORIZED' });
    await user.click(button(confirmName));
    await screen.findByRole('alert');

    user = await fill('500', 'OUT-2');
    answers({ ok: false, error: 'NOT_AUTHORIZED' });
    await user.click(button(confirmName));

    const ids = sent().map((input) => input.requestId);
    expect(ids[1]).toBe(ids[0]);
    expect(ids[2]).not.toBe(ids[0]);
  });

  it('says there is nothing to pay back at zero', () => {
    open(0);
    expect(shown()).toContain('There is nothing to pay back: the balance is 0.');
    expect(screen.queryByRole('textbox')).toBeNull();
  });
});

describe('the ways to a customer’s balance', () => {
  beforeEach(() => {
    vi.mocked(getTopUpQueue).mockResolvedValue({
      ok: true,
      requests: [
        {
          id: 't1', customerId: 'user_b', customerName: 'Sara', customerEmail: null, declaredAmountEgp: 600,
          createdAtUtc: '2030-12-05T10:00:00.000Z', receiptUrl: '/x',
        },
      ],
    });
    vi.mocked(getCustomerBalances).mockResolvedValue({
      ok: true,
      customers: [{ customerId: 'user_a', name: 'Mona Adel', email: 'mona@example.com', balanceEgp: 700 }],
    });
  });

  const queue = async (locale: Locale = 'en') =>
    renderToStaticMarkup(await AdminTopUpsPage({ params: Promise.resolve({ locale }) }));

  it('links each waiting request and each customer with money', async () => {
    const page = await queue();
    expect(page).toContain('href="/en/admin/wallets/user_b"');
    expect(page).toContain('href="/en/admin/wallets/user_a"');
    expect(text(page)).toContain('Customers with a balance');
    expect(text(page)).toContain('Mona Adel');
    expect(text(page)).toContain('700 EGP');
  });

  it('lists the customers also when no request is waiting', async () => {
    vi.mocked(getTopUpQueue).mockResolvedValue({ ok: true, requests: [] });
    const page = await queue('ar');
    expect(page).toContain('href="/ar/admin/wallets/user_a"');
    expect(page).toContain('٧٠٠ ج.م');
  });

  it('says when nobody has money', async () => {
    vi.mocked(getCustomerBalances).mockResolvedValue({ ok: true, customers: [] });
    expect(await queue()).toContain(translate('en', 'topUpAdmin')('balances-empty'));
  });

  it('keeps the waiting requests when the balances cannot be read', async () => {
    vi.mocked(getCustomerBalances).mockResolvedValue({ ok: false, error: 'INTERNAL' });
    const page = await queue();
    expect(page).toContain('Sara');
    expect(page).toContain(translate('en', 'topUpAdmin')('balances-error'));
  });
});
