// AI-authored (Claude Code), feature 009.
/** T047: the top-up form. The screen around it is tested in wallet-page.test.tsx. */
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import TopUpPage from '@/app/[locale]/wallet/top-up/page';
import { TopUpForm } from '@/components/wallet/top-up-form';
import { submitTopUp } from '@/lib/wallet/submit-top-up';
import { translate } from '../../helpers/messages';

const router = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn() }));

vi.mock('@/lib/wallet/submit-top-up', () => ({ submitTopUp: vi.fn() }));
vi.mock('next/navigation', () => ({
  useRouter: () => router,
  notFound: () => {
    throw new Error('NOT_FOUND');
  },
  redirect: (to: string) => {
    throw new Error(`REDIRECT ${to}`);
  },
}));

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv('WALLET_ENABLED', 'true');
});

describe('the old top-up address', () => {
  it.each(['en', 'ar'] as const)('leads to the balance page, where the form now is (%s)', async (locale) => {
    await expect(TopUpPage({ params: Promise.resolve({ locale }) })).rejects.toThrow(
      new RegExp(`^REDIRECT /${locale}/wallet$`),
    );
  });

  it('does not exist while the wallet is closed', async () => {
    vi.stubEnv('WALLET_ENABLED', '');
    await expect(TopUpPage({ params: Promise.resolve({ locale: 'en' }) })).rejects.toThrow('NOT_FOUND');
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
