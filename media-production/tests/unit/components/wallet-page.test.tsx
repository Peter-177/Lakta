// AI-authored (Claude Code), feature 009.
/** T050: the first version of "My Balance". The history comes with US5. */
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import WalletPage from '@/app/[locale]/wallet/page';
import { getMyWallet, type TopUpSummary } from '@/lib/wallet/get-my-wallet';
import { translate } from '../../helpers/messages';

const session = vi.hoisted(() => ({ user: { id: 'customer_1' } as { id: string } | null }));

vi.mock('@/lib/wallet/get-my-wallet', () => ({ getMyWallet: vi.fn() }));
vi.mock('@clerk/nextjs/server', () => ({ currentUser: async () => session.user }));
vi.mock('next-intl/server', async () => (await import('../../helpers/messages')).nextIntlServerMock);
vi.mock('next/navigation', () => ({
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

const TOP_UP = 'href="/en/wallet/top-up"';

beforeEach(() => {
  session.user = { id: 'customer_1' };
  seed(0);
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
    expect(page).toContain(TOP_UP);
  });

  it('writes the Arabic balance with Arabic digits', async () => {
    seed(600);
    const page = await html('ar');
    expect(page).toContain('٦٠٠ ج.م');
    expect(page).toContain('href="/ar/wallet/top-up"');
  });

  it('shows a waiting request, keeps the balance, and offers no second one', async () => {
    seed(100, request({}));
    const page = await html();

    expect(page).toContain('100 EGP');
    expect(page).toContain(translate('en', 'wallet')('pending-title'));
    expect(page).toContain('600 EGP');
    expect(page).toContain('December 5, 2030');
    expect(page).not.toContain(TOP_UP);
  });

  it('shows why the last request was rejected, as plain text, and allows a new one', async () => {
    seed(0, request({ status: 'rejected', rejectionReason: '<img src=x> No transfer' }));
    const page = await html();

    expect(page).toContain(translate('en', 'wallet')('rejected-title'));
    expect(page).toContain('&lt;img src=x&gt; No transfer');
    expect(page).toContain(TOP_UP);
    expect(page).toContain(translate('en', 'wallet')('top-up-again'));
  });

  it('shows no waiting or rejected box after an approval', async () => {
    seed(600, request({ status: 'approved', receivedAmountEgp: 600 }));
    const page = await html();

    expect(page).not.toContain(translate('en', 'wallet')('pending-title'));
    expect(page).not.toContain(translate('en', 'wallet')('rejected-title'));
    expect(page).toContain(TOP_UP);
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
    expect(page).not.toContain(TOP_UP);
  });
});
