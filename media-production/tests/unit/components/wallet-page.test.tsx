// AI-authored (Claude Code), feature 009.
/** T050 and T064: "My Balance", with the top-up form and the history in it. */
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import WalletPage from '@/app/[locale]/wallet/page';
import { getMyWallet, type HistoryEntry, type TopUpSummary } from '@/lib/wallet/get-my-wallet';
import { findStudio } from '@/lib/db/queries';
import { translate } from '../../helpers/messages';
import ar from '../../../messages/ar.json';
import en from '../../../messages/en.json';

const session = vi.hoisted(() => ({ user: { id: 'customer_1' } as { id: string } | null }));

vi.mock('@/lib/wallet/get-my-wallet', () => ({ getMyWallet: vi.fn() }));
vi.mock('@/lib/wallet/submit-top-up', () => ({ submitTopUp: vi.fn() }));
vi.mock('@/lib/db/queries', () => ({ findStudio: vi.fn() }));
vi.mock('@clerk/nextjs/server', () => ({ currentUser: async () => session.user }));
vi.mock('next-intl/server', async () => (await import('../../helpers/messages')).nextIntlServerMock);
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
  notFound: () => {
    throw new Error('NOT_FOUND');
  },
  redirect: (to: string) => {
    throw new Error(`REDIRECT ${to}`);
  },
}));

const request = (over: Partial<TopUpSummary>): TopUpSummary => ({
  id: 't1', status: 'pending', declaredAmountEgp: 600, receivedAmountEgp: null, rejectionReason: null,
  createdAtUtc: '2030-12-05T10:00:00.000Z', decidedAtUtc: null, ...over,
});

function seed(balanceEgp: number, latestTopUp: TopUpSummary | null = null, history: HistoryEntry[] = []) {
  vi.mocked(getMyWallet).mockResolvedValue({ ok: true, balanceEgp, history, latestTopUp });
}

const html = async (locale: 'ar' | 'en' = 'en') =>
  renderToStaticMarkup(await WalletPage({ params: Promise.resolve({ locale }) }));

/** The receipt field: the sign that a request can be sent from this page. */
const FORM = 'type="file"';
const ACCOUNT = '01000000000';
const studio = {
  id: 's', name: 'Studio', instapay_destination: ACCOUNT,
  instapay_account_holder: 'Studio Owner', instapay_mobile: null,
};

beforeEach(() => {
  session.user = { id: 'customer_1' };
  seed(0);
  vi.mocked(findStudio).mockResolvedValue(studio);
  vi.stubEnv('WALLET_ENABLED', 'true');
});

describe('My Balance page', () => {
  it('asks a signed-out visitor to sign in and come back (US1 scenario 5)', async () => {
    session.user = null;
    await expect(html()).rejects.toThrow('REDIRECT /en/sign-in?redirect_url=/en/wallet');
  });

  it('does not exist while the wallet is closed', async () => {
    vi.stubEnv('WALLET_ENABLED', '');
    await expect(html()).rejects.toThrow('NOT_FOUND');
    expect(getMyWallet).not.toHaveBeenCalled();
  });

  it('shows an empty balance with a way to add money', async () => {
    const page = await html();
    expect(page).toContain('0 EGP');
    expect(page).toContain(FORM);
  });

  // US6 scenario 3: money goes back only through the studio.
  it.each(['en', 'ar'] as const)('has no control to take money out (%s)', async (locale) => {
    const controls = (page: string) => (page.match(/<(button|input|select|textarea|form)\b/g) ?? []).sort();
    seed(0);
    const empty = await html(locale);
    seed(700);
    const page = await html(locale);

    // Money in the balance adds no button or field: only those of the request to add money.
    expect(controls(empty).length).toBeGreaterThan(0);
    expect(controls(page)).toEqual(controls(empty));
    expect(page).not.toContain('admin/wallets');
    expect(page).toContain(translate(locale, 'wallet.topup')('terms-payback'));
  });

  it('writes the Arabic balance with Arabic digits', async () => {
    seed(600);
    const page = await html('ar');
    expect(page).toContain('٦٠٠ ج.م');
    expect(page).toContain(FORM);
  });

  it.each(['en', 'ar'] as const)('states all the terms before the transfer details (FR-011, %s)', async (locale) => {
    const page = await html(locale);
    const t = translate(locale, 'wallet.topup');
    const account = page.indexOf(ACCOUNT);

    expect(account).toBeGreaterThan(0);
    expect(page.indexOf(FORM)).toBeGreaterThan(account);
    for (const key of ['terms-use', 'terms-payback', 'terms-review']) {
      const at = page.indexOf(t(key));
      expect(at, key).toBeGreaterThan(0);
      expect(at, key).toBeLessThan(account);
    }
  });

  it.each([
    ['the studio has no account', () => vi.mocked(findStudio).mockResolvedValue({ ...studio, instapay_destination: null })],
    ['the studio cannot be read', () => vi.mocked(findStudio).mockRejectedValue(new Error('down'))],
  ])('never shows a made-up account when %s, and still shows the balance', async (_what, arrange) => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    seed(250);
    arrange();
    const page = await html();

    expect(page).toContain('250 EGP');
    expect(page).toContain(translate('en', 'wallet.topup')('no-details'));
    expect(page).not.toContain(FORM);
  });

  it('shows a waiting request, keeps the balance, and offers no second one', async () => {
    seed(100, request({}));
    const page = await html();

    expect(page).toContain('100 EGP');
    expect(page).toContain(translate('en', 'wallet')('pending-title'));
    expect(page).toContain('600 EGP');
    expect(page).toContain('December 5, 2030');
    expect(page).not.toContain(FORM);
    expect(page).not.toContain(ACCOUNT);
  });

  it('shows why the last request was rejected, as plain text, and allows a new one', async () => {
    seed(0, request({ status: 'rejected', rejectionReason: '<img src=x> No transfer' }));
    const page = await html();

    expect(page).toContain(translate('en', 'wallet')('rejected-title'));
    expect(page).toContain('&lt;img src=x&gt; No transfer');
    expect(page).toContain(FORM);
    expect(page).toContain(translate('en', 'wallet')('top-up-again'));
  });

  it('shows no waiting or rejected box after an approval', async () => {
    seed(600, request({ status: 'approved', receivedAmountEgp: 600 }));
    const page = await html();

    expect(page).not.toContain(translate('en', 'wallet')('pending-title'));
    expect(page).not.toContain(translate('en', 'wallet')('rejected-title'));
    expect(page).toContain(FORM);
  });

  it('says how much an approval added', async () => {
    seed(600, request({ status: 'approved', receivedAmountEgp: 600 }));
    const page = await html();

    expect(page).toContain(translate('en', 'wallet')('approved-body', { amount: '600 EGP' }));
    expect(page).not.toContain(translate('en', 'wallet')('approved-differs', { declared: '600 EGP' }));
  });

  // The customer wrote 600 and 400 arrived: the page must say why they see 400.
  it.each(['en', 'ar'] as const)('explains an approved amount that differs from the stated one (%s)', async (locale) => {
    seed(400, request({ status: 'approved', receivedAmountEgp: 400 }));
    const page = await html(locale);
    const money = (n: number) => (locale === 'ar' ? `${n.toLocaleString('ar-EG')} ج.م` : `${n} EGP`);

    expect(page).toContain(translate(locale, 'wallet')('approved-body', { amount: money(400) }));
    expect(page).toContain(translate(locale, 'wallet')('approved-differs', { declared: money(600) }));
  });

  it('never shows an unreadable balance as zero', async () => {
    vi.mocked(getMyWallet).mockResolvedValue({ ok: false, error: 'INTERNAL' });
    const page = await html();

    expect(page).toContain(translate('en', 'wallet')('unavailable'));
    expect(page).not.toContain('0 EGP');
    expect(page).not.toContain(FORM);
    expect(page).not.toContain(ACCOUNT);
  });
});

const FIRST = '00000000-0000-0000-0000-0000000000b1';
const SECOND = '00000000-0000-0000-0000-0000000000b2';

const entry = (
  over: Partial<HistoryEntry> & Pick<HistoryEntry, 'id' | 'type' | 'amountEgp' | 'balanceAfterEgp'>,
): HistoryEntry => ({
  createdAtUtc: '2030-12-05T10:00:00.000Z', booking: null, reason: null, ...over,
});

/** One of each kind, newest first. */
const HISTORY: HistoryEntry[] = [
  entry({ id: 'e5', type: 'pay_back', amountEgp: -300, balanceAfterEgp: 100, reason: 'You asked for it back' }),
  entry({ id: 'e4', type: 'booking_payment', amountEgp: -600, balanceAfterEgp: 400, booking: { id: SECOND, referenceCode: 'LK-SECOND' } }),
  entry({ id: 'e3', type: 'cancellation_return', amountEgp: 400, balanceAfterEgp: 1000, booking: { id: FIRST, referenceCode: 'LK-FIRST' } }),
  entry({ id: 'e2', type: 'booking_payment', amountEgp: -400, balanceAfterEgp: 600, booking: { id: FIRST, referenceCode: 'LK-FIRST' } }),
  entry({ id: 'e1', type: 'top_up', amountEgp: 1000, balanceAfterEgp: 1000, createdAtUtc: '2030-12-01T22:30:00.000Z' }),
];

/** The history part of the page, one string for each entry. */
const rows = (page: string) => {
  const start = page.indexOf('id="wallet-history"');
  return start < 0 ? [] : (page.slice(start).match(/<li[ >].*?<\/li>/g) ?? []);
};
const text = (markup: string) => markup.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
const money = (locale: 'ar' | 'en', n: number) =>
  locale === 'ar' ? n.toLocaleString('ar-EG') + ' ج.م' : n + ' EGP';

describe('the balance history on My Balance (US5)', () => {
  it.each(['en', 'ar'] as const)('shows all four kinds in order, each with its direction, amount and balance after (%s)', async (locale) => {
    seed(100, null, HISTORY);
    const list = rows(await html(locale));
    const t = translate(locale, 'wallet.history');

    expect(list).toHaveLength(5);
    HISTORY.forEach((e, i) => {
      const row = text(list[i]!);
      expect(row).toContain(t('type-' + e.type));
      expect(row).toContain(t(e.amountEgp > 0 ? 'added' : 'taken', { amount: money(locale, Math.abs(e.amountEgp)) }));
      expect(row).toContain(t('balance-after', { amount: money(locale, e.balanceAfterEgp) }));
    });
    // A word says the direction: a minus sign can land on the wrong side in Arabic.
    expect(text(list.join(''))).not.toMatch(/[-−]\s?[\d٠-٩]+ (EGP|ج\.م)/);
  });

  it('dates each entry in Cairo time', async () => {
    seed(100, null, HISTORY);
    const oldest = text(rows(await html())[4]!);
    // 22:30 UTC on 1 December is already 2 December in Cairo.
    expect(oldest).toContain('December 2, 2030');
    expect(oldest).toContain('12:30');
    expect(oldest).toContain('Cairo Time');
  });

  it.each(['en', 'ar'] as const)('links each payment and return to its booking, and nothing else (%s)', async (locale) => {
    seed(100, null, HISTORY);
    const list = rows(await html(locale));
    const links = list.map((row) => row.match(/href="([^"]+)"/)?.[1] ?? null);
    const to = (id: string) => '/' + locale + '/booking/' + id + '/checkout';

    expect(links).toEqual([null, to(SECOND), to(FIRST), to(FIRST), null]);
    expect(list[1]).toContain('<bdi dir="ltr">LK-SECOND</bdi>');
  });

  it('still links a booking that has no reference code', async () => {
    seed(0, null, [
      entry({ id: 'x', type: 'booking_payment', amountEgp: -400, balanceAfterEgp: 0, booking: { id: FIRST, referenceCode: null } }),
    ]);
    const row = rows(await html())[0]!;
    expect(row).toContain('/en/booking/' + FIRST + '/checkout');
    expect(text(row)).toContain(translate('en', 'wallet.history')('view-booking'));
  });

  it('shows the reason of a payment back as plain text, in its own direction', async () => {
    seed(0, null, [
      entry({ id: 'p', type: 'pay_back', amountEgp: -50, balanceAfterEgp: 0, reason: '<img src=x> asked' }),
    ]);
    const row = rows(await html('ar'))[0]!;
    expect(row).toContain('&lt;img src=x&gt; asked');
    expect(row).toMatch(/<span dir="auto"[^>]*>&lt;img/);
  });

  it.each(['en', 'ar'] as const)('says when there is no history yet (%s)', async (locale) => {
    const page = await html(locale);
    const t = translate(locale, 'wallet.history');

    expect(page).toContain(t('heading'));
    expect(page).toContain(t('empty'));
    expect(rows(page)).toHaveLength(0);
    expect(page).not.toContain('href="#wallet-history"');
  });

  // The form above the list is long: a phone user must find the history.
  it('offers a way down to the history from the balance', async () => {
    seed(100, null, HISTORY);
    const page = await html();
    const link = page.indexOf('href="#wallet-history"');

    expect(link).toBeGreaterThan(0);
    expect(link).toBeLessThan(page.indexOf(FORM));
    expect(page.indexOf('id="wallet-history"')).toBeGreaterThan(page.indexOf(FORM));
    expect(page).not.toContain(translate('en', 'wallet.history')('empty'));
  });

  it('shows the history while a request waits', async () => {
    seed(100, request({}), HISTORY);
    expect(rows(await html())).toHaveLength(5);
  });

  it('never shows an unreadable history as an empty one', async () => {
    vi.mocked(getMyWallet).mockResolvedValue({ ok: false, error: 'INTERNAL' });
    const page = await html();
    expect(page).not.toContain(translate('en', 'wallet.history')('empty'));
    expect(page).not.toContain('id="wallet-history"');
  });

  it('has the same texts and placeholders in both languages', () => {
    const holes = (value: string) => (value.match(/\{\w+\}/g) ?? []).sort();
    expect(Object.keys(ar.wallet.history)).toEqual(Object.keys(en.wallet.history));
    for (const key of Object.keys(en.wallet.history) as (keyof typeof en.wallet.history)[]) {
      expect(holes(ar.wallet.history[key]), key).toEqual(holes(en.wallet.history[key]));
    }
  });
});
