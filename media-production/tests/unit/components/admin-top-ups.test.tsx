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
      'approve', 'reject', 'received-label', 'received-hint', 'reference-label', 'continue', 'back',
      'confirm-title', 'confirm-amount', 'confirm-customer', 'confirm-reference', 'differs', 'irreversible',
      'confirm', 'reason-label', 'reject-confirm', 'working', 'refresh', 'declared', 'error-amount',
      'error-reference-required', 'error-reference-used', 'error-decided', 'error-not-found',
      'error-reason', 'error-not-authorized', 'error-unknown',
    ].map((key) => [key, t(key)]),
  ) as TopUpActionLabels;

  const open = () =>
    render(<TopUpActions topUpId="t1" customerName="Mona Adel" declaredAmountEgp={600} locale="en" labels={labels} />);
  const click = (user: ReturnType<typeof userEvent.setup>, name: string) =>
    user.click(screen.getByRole('button', { name }));

  async function fill(amount: string, reference: string) {
    const user = userEvent.setup();
    open();
    await click(user, labels.approve);
    if (amount) await user.type(screen.getByLabelText(labels['received-label']), amount);
    if (reference) await user.type(screen.getByLabelText(labels['reference-label']), reference);
    await click(user, labels.continue);
    return user;
  }

  // The admin must look at their own InstaPay account, not copy the customer's number.
  it('never fills the received amount from what the customer wrote', async () => {
    const user = userEvent.setup();
    open();
    await click(user, labels.approve);
    expect(screen.getByLabelText(labels['received-label'])).toHaveValue('');
    expect(screen.getByText(/600 EGP/)).toBeInTheDocument();
  });

  it.each([
    ['', 'TRX-1', 'error-amount'],
    ['0', 'TRX-1', 'error-amount'],
    ['10.5', 'TRX-1', 'error-amount'],
    ['600', '', 'error-reference-required'],
    ['600', '   ', 'error-reference-required'],
  ] as const)('does not reach the confirmation with amount %j and reference %j', async (amount, reference, error) => {
    await fill(amount, reference);
    expect(screen.getByRole('alert')).toHaveTextContent(labels[error]);
    expect(screen.queryByRole('button', { name: labels.confirm })).not.toBeInTheDocument();
    expect(approveTopUp).not.toHaveBeenCalled();
  });

  it('shows what will be added, to whom, and that it cannot be undone, before adding', async () => {
    await fill('600', 'TRX-1');

    const box = screen.getByRole('group', { name: labels['confirm-title'] });
    expect(box).toHaveTextContent('600 EGP');
    expect(box).toHaveTextContent('Mona Adel');
    expect(box).toHaveTextContent('TRX-1');
    expect(box).toHaveTextContent(labels.irreversible);
    expect(box).not.toHaveTextContent(labels.differs);
    expect(approveTopUp).not.toHaveBeenCalled();
  });

  it('warns when the amount is not what the customer wrote', async () => {
    await fill('400', 'TRX-1');
    expect(screen.getByRole('group', { name: labels['confirm-title'] })).toHaveTextContent(
      new RegExp(`${labels.differs}.*600 EGP`),
    );
  });

  it('adds the confirmed values once, then reloads the queue', async () => {
    vi.mocked(approveTopUp).mockResolvedValue({ ok: true, balanceEgp: 400 });
    const user = await fill('٤٠٠', ' TRX-9 ');

    await click(user, labels.confirm);

    expect(approveTopUp).toHaveBeenCalledExactlyOnceWith({ topUpId: 't1', receivedAmount: '400', reference: 'TRX-9' });
    expect(router.refresh).toHaveBeenCalled();
    expect(screen.getByRole('button', { name: labels.working })).toBeDisabled();
  });

  it('goes back from the confirmation without adding', async () => {
    const user = await fill('600', 'TRX-1');
    await click(user, labels.back);
    expect(screen.getByLabelText(labels['received-label'])).toHaveValue('600');
    expect(approveTopUp).not.toHaveBeenCalled();
  });

  it('returns to the form when the reference was used before', async () => {
    vi.mocked(approveTopUp).mockResolvedValue({ ok: false, error: 'REFERENCE_USED' });
    const user = await fill('600', 'TRX-1');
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
    const user = await fill('600', 'TRX-1');
    await click(user, labels.confirm);

    expect(screen.getByRole('alert')).toHaveTextContent(labels[label]);
    await click(user, labels.refresh);
    expect(router.refresh).toHaveBeenCalled();
  });

  it('says the result is unknown when the request fails', async () => {
    vi.mocked(approveTopUp).mockRejectedValue(new Error('network'));
    const user = await fill('600', 'TRX-1');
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
