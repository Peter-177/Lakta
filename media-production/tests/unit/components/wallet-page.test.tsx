// AI-authored (Claude Code), feature 009.
/** T050: "My Balance", with the top-up form in it. The history comes with US5. */
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import WalletPage from '@/app/[locale]/wallet/page';
import { getMyWallet, type TopUpSummary } from '@/lib/wallet/get-my-wallet';
import { findStudio } from '@/lib/db/queries';
import { translate } from '../../helpers/messages';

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

function seed(balanceEgp: number, latestTopUp: TopUpSummary | null = null) {
  vi.mocked(getMyWallet).mockResolvedValue({ ok: true, balanceEgp, latestTopUp });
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
