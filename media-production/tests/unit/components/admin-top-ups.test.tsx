// AI-authored (Claude Code), feature 009.
/** T055 and T057: the admin's review screen. Nothing is added without a deliberate confirmation. */
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import AdminTopUpsPage from '@/app/[locale]/admin/top-ups/page';
import { TopUpActions, type TopUpActionLabels } from '@/components/admin/top-up-actions';
import { approveTopUp, getTopUpQueue, rejectTopUp, type TopUpRequestForReview } from '@/lib/admin/top-ups';
import { translate } from '../../helpers/messages';

const admin = vi.hoisted(() => ({ ok: true }));
const router = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn() }));

vi.mock('@/lib/admin/top-ups', () => ({ getTopUpQueue: vi.fn(), approveTopUp: vi.fn(), rejectTopUp: vi.fn() }));
// The list of customers with money has its own tests (admin-wallet.test.tsx).
vi.mock('@/lib/admin/customer-wallet', () => ({
  getCustomerBalances: async () => ({ ok: true, customers: [] }),
}));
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

const request = (over: Partial<TopUpRequestForReview> = {}): TopUpRequestForReview => ({
  id: 't1', customerId: 'user_a', customerName: 'Mona Adel', customerEmail: 'mona@example.com',
  declaredAmountEgp: 600, createdAtUtc: '2030-12-05T10:00:00.000Z',
  receiptUrl: '/api/admin/top-ups/t1/receipt?expires=1&signature=abc', ...over,
});

const html = async (locale: 'ar' | 'en' = 'en') =>
  renderToStaticMarkup(await AdminTopUpsPage({ params: Promise.resolve({ locale }) }));

beforeEach(() => {
  vi.clearAllMocks();
  admin.ok = true;
  vi.mocked(getTopUpQueue).mockResolvedValue({ ok: true, requests: [request()] });
});

describe('admin top-ups page', () => {
  it('sends anyone else home without reading the queue', async () => {
    admin.ok = false;
    await expect(html()).rejects.toThrow('REDIRECT /en');
    expect(getTopUpQueue).not.toHaveBeenCalled();
  });

  it('shows each request with the customer, their stated amount and the receipt', async () => {
    vi.mocked(getTopUpQueue).mockResolvedValue({
      ok: true,
      requests: [request(), request({ id: 't2', customerName: null, declaredAmountEgp: 250 })],
    });
    const page = await html();

    expect(page).toContain('Mona Adel');
    expect(page).toContain('mona@example.com');
    expect(page).toContain('600 EGP');
    expect(page).toContain('250 EGP');
    expect(page).toContain(translate('en', 'topUpAdmin')('no-name'));
    expect(page).toContain('src="/api/admin/top-ups/t1/receipt?expires=1&amp;signature=abc"');
    expect(page.indexOf('600 EGP')).toBeLessThan(page.indexOf('250 EGP'));
    // The tab of this page, in the admin navigation (T057).
    expect(page).toMatch(/href="\/en\/admin\/top-ups"[^>]*aria-current="page"|aria-current="page"[^>]*href="\/en\/admin\/top-ups"/);
  });

  it('is written in Arabic with Arabic digits', async () => {
    const page = await html('ar');
    expect(page).toContain('٦٠٠ ج.م');
    expect(page).toContain(translate('ar', 'topUpAdmin')('title'));
  });

  it('says when nothing waits', async () => {
    vi.mocked(getTopUpQueue).mockResolvedValue({ ok: true, requests: [] });
    expect(await html()).toContain(translate('en', 'topUpAdmin')('empty'));
  });

  it('never shows a failed read as an empty queue', async () => {
    vi.mocked(getTopUpQueue).mockResolvedValue({ ok: false, error: 'INTERNAL' });
    const page = await html();
    expect(page).toContain(translate('en', 'topUpAdmin')('load-error'));
    expect(page).not.toContain(translate('en', 'topUpAdmin')('empty'));
  });
});

describe('TopUpActions', () => {
  const t = translate('en', 'topUpAdmin');
  const labels = Object.fromEntries(
    [
      'approve', 'reject', 'reference-label', 'continue', 'back',
      'confirm-title', 'confirm-amount', 'confirm-customer', 'confirm-reference', 'check-arrived', 'irreversible',
      'confirm', 'reason-label', 'reject-confirm', 'working', 'refresh', 'declared',
      'error-reference-required', 'error-reference-used', 'error-decided', 'error-not-found',
      'error-reason', 'error-not-authorized', 'error-unknown',
    ].map((key) => [key, t(key)]),
  ) as TopUpActionLabels;

  const open = () =>
    render(<TopUpActions topUpId="t1" customerName="Mona Adel" declaredAmountEgp={600} locale="en" labels={labels} />);
  const click = (user: ReturnType<typeof userEvent.setup>, name: string) =>
    user.click(screen.getByRole('button', { name }));

  async function fill(reference: string) {
    const user = userEvent.setup();
    open();
    await click(user, labels.approve);
    if (reference) await user.type(screen.getByLabelText(labels['reference-label']), reference);
    await click(user, labels.continue);
    return user;
  }

  // The owner's decision of 2026-11-30: the request's own amount is added.
  it('asks for the transfer reference only, and shows the amount that will be added', async () => {
    const user = userEvent.setup();
    open();
    await click(user, labels.approve);

    expect(screen.getAllByRole('textbox')).toEqual([screen.getByLabelText(labels['reference-label'])]);
    expect(screen.getByText(/600 EGP/)).toBeInTheDocument();
  });

  it.each(['', '   '])('does not reach the confirmation with reference %j', async (reference) => {
    await fill(reference);
    expect(screen.getByRole('alert')).toHaveTextContent(labels['error-reference-required']);
    expect(screen.queryByRole('button', { name: labels.confirm })).not.toBeInTheDocument();
    expect(approveTopUp).not.toHaveBeenCalled();
  });

  // The admin no longer types what arrived, so the screen has to send them to look.
  it('shows what will be added, to whom, and tells the admin to check it arrived', async () => {
    await fill('TRX-1');

    const box = screen.getByRole('group', { name: labels['confirm-title'] });
    expect(box).toHaveTextContent('600 EGP');
    expect(box).toHaveTextContent('Mona Adel');
    expect(box).toHaveTextContent('TRX-1');
    expect(box).toHaveTextContent(
      'Check that exactly this amount arrived in your InstaPay account. If a different amount arrived, do not add it: reject the request.',
    );
    expect(box).toHaveTextContent(labels.irreversible);
    expect(approveTopUp).not.toHaveBeenCalled();
  });

  it('adds once, sending no amount, then reloads the queue', async () => {
    vi.mocked(approveTopUp).mockResolvedValue({ ok: true, balanceEgp: 600 });
    const user = await fill(' TRX-9 ');

    await click(user, labels.confirm);

    expect(approveTopUp).toHaveBeenCalledExactlyOnceWith({ topUpId: 't1', reference: 'TRX-9' });
    expect(router.refresh).toHaveBeenCalled();
    expect(screen.getByRole('button', { name: labels.working })).toBeDisabled();
  });

  it('goes back from the confirmation without adding', async () => {
    const user = await fill('TRX-1');
    await click(user, labels.back);
    expect(screen.getByLabelText(labels['reference-label'])).toHaveValue('TRX-1');
    expect(approveTopUp).not.toHaveBeenCalled();
  });

  it('returns to the form when the reference was used before', async () => {
    vi.mocked(approveTopUp).mockResolvedValue({ ok: false, error: 'REFERENCE_USED' });
    const user = await fill('TRX-1');
    await click(user, labels.confirm);

    expect(screen.getByRole('alert')).toHaveTextContent(labels['error-reference-used']);
    expect(screen.getByLabelText(labels['reference-label'])).toBeInTheDocument();
  });

  it.each([
    ['ALREADY_DECIDED', 'error-decided'],
    ['NOT_FOUND', 'error-not-found'],
    ['NOT_AUTHORIZED', 'error-not-authorized'],
    ['INTERNAL', 'error-unknown'],
  ] as const)('explains %s and offers a refresh', async (error, label) => {
    vi.mocked(approveTopUp).mockResolvedValue({ ok: false, error });
    const user = await fill('TRX-1');
    await click(user, labels.confirm);

    expect(screen.getByRole('alert')).toHaveTextContent(labels[label]);
    await click(user, labels.refresh);
    expect(router.refresh).toHaveBeenCalled();
  });

  it('says the result is unknown when the request fails', async () => {
    vi.mocked(approveTopUp).mockRejectedValue(new Error('network'));
    const user = await fill('TRX-1');
    await click(user, labels.confirm);
    expect(screen.getByRole('alert')).toHaveTextContent(labels['error-unknown']);
  });

  it('needs a reason to reject, then sends it', async () => {
    vi.mocked(rejectTopUp).mockResolvedValue({ ok: true });
    const user = userEvent.setup();
    open();
    await click(user, labels.reject);

    await click(user, labels['reject-confirm']);
    expect(screen.getByRole('alert')).toHaveTextContent(labels['error-reason']);
    expect(rejectTopUp).not.toHaveBeenCalled();

    await user.type(screen.getByLabelText(labels['reason-label']), '  No transfer ');
    await click(user, labels['reject-confirm']);
    expect(rejectTopUp).toHaveBeenCalledExactlyOnceWith({ topUpId: 't1', reason: 'No transfer' });
    expect(router.refresh).toHaveBeenCalled();
  });
});
