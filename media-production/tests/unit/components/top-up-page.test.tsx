// AI-authored (Claude Code), feature 009.
/** T047: the top-up screen states its terms before anyone sends money (FR-011). */
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import TopUpPage from '@/app/[locale]/wallet/top-up/page';
import { TopUpForm } from '@/components/wallet/top-up-form';
import { getMyWallet, type MyWalletResult } from '@/lib/wallet/get-my-wallet';
import { submitTopUp } from '@/lib/wallet/submit-top-up';
import { findStudio } from '@/lib/db/queries';
import { translate } from '../../helpers/messages';

const session = vi.hoisted(() => ({ user: { id: 'customer_1' } as { id: string } | null }));
const router = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn() }));

vi.mock('@/lib/wallet/get-my-wallet', () => ({ getMyWallet: vi.fn() }));
vi.mock('@/lib/wallet/submit-top-up', () => ({ submitTopUp: vi.fn() }));
vi.mock('@/lib/db/queries', () => ({ findStudio: vi.fn() }));
vi.mock('@clerk/nextjs/server', () => ({ currentUser: async () => session.user }));
vi.mock('next-intl/server', async () => (await import('../../helpers/messages')).nextIntlServerMock);
vi.mock('next/navigation', () => ({
  useRouter: () => router,
  notFound: () => {
    throw new Error('NOT_FOUND');
  },
  redirect: (to: string) => {
    throw new Error(`REDIRECT ${to}`);
  },
}));

const ACCOUNT = '01000000000';
const studio = {
  id: 's', name: 'Studio', instapay_destination: ACCOUNT,
  instapay_account_holder: 'Studio Owner', instapay_mobile: null,
};
const wallet = (status?: 'pending' | 'rejected' | 'approved'): MyWalletResult => ({
  ok: true,
  balanceEgp: 0,
  latestTopUp: status
    ? {
        id: 't1', status, declaredAmountEgp: 600, receivedAmountEgp: null, rejectionReason: null,
        createdAtUtc: '2030-12-05T10:00:00.000Z', decidedAtUtc: null,
      }
    : null,
});

const html = async (locale: 'ar' | 'en' = 'en') =>
  renderToStaticMarkup(await TopUpPage({ params: Promise.resolve({ locale }) }));

beforeEach(() => {
  vi.clearAllMocks();
  session.user = { id: 'customer_1' };
  vi.mocked(getMyWallet).mockResolvedValue(wallet());
  vi.mocked(findStudio).mockResolvedValue(studio);
  vi.stubEnv('WALLET_ENABLED', 'true');
});

describe('top-up page', () => {
  it.each(['en', 'ar'] as const)('states all the terms before the transfer details (%s)', async (locale) => {
    const page = await html(locale);
    const t = translate(locale, 'wallet.topup');
    const account = page.indexOf(ACCOUNT);

    expect(account).toBeGreaterThan(0);
    for (const key of ['terms-use', 'terms-payback', 'terms-review']) {
      const at = page.indexOf(t(key));
      expect(at, key).toBeGreaterThan(0);
      expect(at, key).toBeLessThan(account);
    }
  });

  it('never shows a made-up account when the studio’s is missing', async () => {
    vi.mocked(findStudio).mockResolvedValue({ ...studio, instapay_destination: null });
    const page = await html();
    expect(page).toContain(translate('en', 'wallet.topup')('no-details'));
    expect(page).not.toContain('type="file"');
  });

  it('offers no transfer when the wallet cannot be read', async () => {
    vi.mocked(getMyWallet).mockResolvedValue({ ok: false, error: 'INTERNAL' });
    const page = await html();
    expect(page).toContain(translate('en', 'wallet')('unavailable'));
    expect(page).not.toContain(ACCOUNT);
  });

  it('does not exist while the wallet is closed', async () => {
    vi.stubEnv('WALLET_ENABLED', '');
    await expect(html()).rejects.toThrow('NOT_FOUND');
    expect(findStudio).not.toHaveBeenCalled();
  });

  it('shows the waiting request instead of a second form', async () => {
    vi.mocked(getMyWallet).mockResolvedValue(wallet('pending'));
    await expect(html()).rejects.toThrow('REDIRECT /en/wallet');
  });

  it.each(['rejected', 'approved'] as const)('allows a new request after a %s one', async (status) => {
    vi.mocked(getMyWallet).mockResolvedValue(wallet(status));
    expect(await html()).toContain(ACCOUNT);
  });

  it('asks a signed-out visitor to sign in and come back', async () => {
    session.user = null;
    await expect(html()).rejects.toThrow('REDIRECT /en/sign-in?redirect_url=/en/wallet/top-up');
  });
});

describe('TopUpForm', () => {
  const t = translate('en', 'wallet.topup');
  const labels = {
    amountLabel: t('amount-label'), amountHint: t('amount-hint'), invalidAmount: t('error-amount'),
    notSignedIn: t('error-sign-in'), storage: t('error-storage'), internal: t('error-internal'), closed: t('error-closed'),
    uploader: {
      dragDropTitle: 'Upload', acceptedFormats: 'formats', maxSize: 'size',
      invalidType: 'Wrong type', tooLarge: 'Too large', empty: 'Empty file',
    },
  };
  const file = () => new File(['x'], 'receipt.png', { type: 'image/png' });

  async function send(amount: string) {
    const user = userEvent.setup();
    render(<TopUpForm locale="en" labels={labels} />);
    if (amount) await user.type(screen.getByLabelText(labels.amountLabel), amount);
    await user.upload(screen.getByTestId('proof-uploader-input'), file());
    await user.click(await screen.findByTestId('upload-button'));
  }

  it.each(['', '0', '10.5', '-3'])('sends nothing for the amount %j', async (amount) => {
    await send(amount);
    expect(screen.getByRole('alert')).toHaveTextContent(labels.invalidAmount);
    expect(submitTopUp).not.toHaveBeenCalled();
  });

  it('sends the amount, the file and the language, then shows the balance page', async () => {
    vi.mocked(submitTopUp).mockResolvedValue({ ok: true });

    await send('600');

    const data = vi.mocked(submitTopUp).mock.calls[0]![0];
    expect(data.get('amount')).toBe('600');
    expect(data.get('locale')).toBe('en');
    expect((data.get('file') as File).name).toBe('receipt.png');
    expect(router.push).toHaveBeenCalledWith('/en/wallet');
  });

  it('goes to the waiting request when there already is one', async () => {
    vi.mocked(submitTopUp).mockResolvedValue({ ok: false, error: 'TOPUP_PENDING' });
    await send('600');
    expect(router.push).toHaveBeenCalledWith('/en/wallet');
  });

  it.each([
    ['INVALID_AMOUNT', 'invalidAmount'],
    ['STORAGE_ERROR', 'storage'],
    ['INTERNAL', 'internal'],
    ['NOT_AUTHENTICATED', 'notSignedIn'],
    ['NOT_AVAILABLE', 'closed'],
  ] as const)('explains %s and stays on the page', async (error, label) => {
    vi.mocked(submitTopUp).mockResolvedValue({ ok: false, error });
    await send('600');
    expect(screen.getByTestId('error-upload')).toHaveTextContent(labels[label]);
    expect(router.push).not.toHaveBeenCalled();
  });

  it('says the result is unknown when the request fails', async () => {
    vi.mocked(submitTopUp).mockRejectedValue(new Error('network'));
    await send('600');
    expect(screen.getByTestId('error-upload')).toHaveTextContent(labels.internal);
  });
});
