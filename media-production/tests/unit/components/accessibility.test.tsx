/**
 * T812 — axe-core accessibility audit: 0 critical/serious violations on any component.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderToStaticMarkup } from 'react-dom/server';
import { axe, toHaveNoViolations } from 'jest-axe';
import { vi } from 'vitest';

expect.extend(toHaveNoViolations);

vi.mock('react-zoom-pan-pinch', () => ({
  TransformWrapper: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  TransformComponent: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

// The wallet screens read through these.
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
  redirect: vi.fn(),
  notFound: vi.fn(),
}));
vi.mock('next-intl/server', async () => (await import('../../helpers/messages')).nextIntlServerMock);
vi.mock('@clerk/nextjs/server', () => ({
  currentUser: async () => ({ id: 'user_a', publicMetadata: { role: 'admin' } }),
}));
vi.mock('@/lib/auth/require-admin', () => ({ requireAdmin: async () => ({ ok: true, userId: 'admin_1' }) }));
vi.mock('@/lib/db/queries', () => ({
  findStudio: async () => ({
    id: 's', name: 'Studio', instapay_destination: '01000000000',
    instapay_account_holder: 'Studio Owner', instapay_mobile: null,
  }),
}));
vi.mock('@/lib/wallet/get-my-wallet', () => ({
  getMyWallet: async () => ({
    ok: true,
    balanceEgp: 100,
    latestTopUp: null,
    history: [
      { id: 'e2', type: 'pay_back', amountEgp: -500, balanceAfterEgp: 100, createdAtUtc: '2030-12-02T10:00:00.000Z', booking: null, reason: 'Asked' },
      { id: 'e1', type: 'booking_payment', amountEgp: -400, balanceAfterEgp: 600, createdAtUtc: '2030-12-01T10:00:00.000Z', booking: { id: 'b1', referenceCode: 'LK-ABC123' }, reason: null },
    ],
  }),
}));
vi.mock('@/lib/wallet/submit-top-up', () => ({ submitTopUp: vi.fn() }));
vi.mock('@/lib/wallet/get-balance-quote', () => ({
  getBalanceQuote: async ({ hourStartsUtc }: { hourStartsUtc: string[] }) => {
    const enough = hourStartsUtc.length === 2;
    return {
      ok: true,
      quote: {
        hourPriceEgp: 200, hours: hourStartsUtc.length, totalEgp: hourStartsUtc.length * 200,
        balanceEgp: 500, balanceAfterEgp: enough ? 100 : null, missingEgp: enough ? 0 : 100,
        freeCancellationDeadlineUtc: '2030-12-06T06:00:00.000Z', keptIfLateEgp: 200,
        returnedIfLateEgp: 200, topUpPending: !enough,
      },
    };
  },
}));
vi.mock('@/lib/wallet/pay-with-balance', () => ({ payWithBalance: vi.fn() }));
vi.mock('@/lib/booking/cancel-booking', () => ({ cancelBooking: vi.fn() }));
vi.mock('@/lib/booking/get-cancellation-preview', () => ({
  getCancellationPreview: async () => ({
    ok: true,
    preview: {
      outcome: 'forfeited', freeCancellationDeadlineUtc: '2030-12-06T08:00:00.000Z', depositEgp: 200,
      slotStartUtc: '2030-12-07T08:00:00.000Z',
      sessions: [{ startUtc: '2030-12-07T08:00:00.000Z', endUtc: '2030-12-07T10:00:00.000Z' }],
      balance: { totalPaidEgp: 400, returnedEgp: 200, keptEgp: 200 },
    },
  }),
}));
vi.mock('@/lib/admin/top-ups', () => ({
  getTopUpQueue: async () => ({
    ok: true,
    requests: [{ id: 't1', customerId: 'user_a', customerName: 'Mona', customerEmail: 'mona@example.com', declaredAmountEgp: 600, createdAtUtc: '2030-12-05T10:00:00.000Z', receiptUrl: '/r' }],
  }),
  approveTopUp: vi.fn(),
  rejectTopUp: vi.fn(),
}));
vi.mock('@/lib/admin/customer-wallet', () => ({
  getCustomerBalances: async () => ({ ok: true, customers: [{ customerId: 'user_a', name: 'Mona', email: 'mona@example.com', balanceEgp: 700 }] }),
  getCustomerWallet: async () => ({
    ok: true,
    wallet: {
      customerId: 'user_a', customerName: 'Mona', customerEmail: 'mona@example.com', balanceEgp: 700,
      history: [{ id: 'e1', type: 'pay_back', amountEgp: -100, balanceAfterEgp: 700, createdAtUtc: '2030-12-03T10:00:00.000Z', booking: null, reason: 'Asked', transferReference: 'OUT-1', recordedBy: { adminId: 'admin_2', isMe: false } }],
    },
  }),
  payBackBalance: vi.fn(),
}));

// Lazy imports so mocks are set up first
import { StatusBadge } from '@/components/ui/status-badge/StatusBadge';
import { InstaPayCard } from '@/components/ui/instapay-card/InstaPayCard';
import { AdminActionModal } from '@/components/ui/admin-action-modal/AdminActionModal';
import { SlotPicker } from '@/components/ui/slot-picker/SlotPicker';
import { CountdownTimer } from '@/components/ui/countdown-timer/CountdownTimer';
import WalletPage from '@/app/[locale]/wallet/page';
import CancelBookingPage from '@/app/[locale]/booking/[bookingId]/cancel/page';
import AdminTopUpsPage from '@/app/[locale]/admin/top-ups/page';
import AdminCustomerWalletPage from '@/app/[locale]/admin/wallets/[customerId]/page';
import { TopUpActions, type TopUpActionLabels } from '@/components/admin/top-up-actions';
import { PayBackForm, type PayBackLabels } from '@/components/admin/pay-back-form';
import { BalancePayment } from '@/components/wallet/balance-payment';
import { translate } from '../../helpers/messages';
import ar from '../../../messages/ar.json';
import en from '../../../messages/en.json';

const instaLabels = {
  instructionsHeading: 'Payment Instructions',
  depositAmountLabel: 'Deposit Amount',
  uploadCta: 'Upload Proof',
};

const modalLabels = {
  confirmTitle: 'Confirm',
  rejectTitle: 'Reject',
  confirmButton: 'Confirm',
  rejectButton: 'Reject',
  cancelButton: 'Cancel',
  rejectReasonLabel: 'Reason',
  rejectReasonPlaceholder: 'Enter reason',
  reasonRequired: 'Reason required',
  proofViewerLabel: 'Proof',
};

const modalBooking = {
  bookingRef: 'BK-001',
  customerName: 'Customer',
  slotUtc: '2026-12-01T10:00:00Z',
  depositAmount: '200 EGP',
};

const slotLabels = {
  available: 'Available',
  reserved: 'Reserved',
  operatingDay: 'Date',
  sessionTime: 'Time',
};

const timerLabels = { expired: 'Expired', minutesLabel: 'min', secondsLabel: 'sec' };

describe('Accessibility (axe-core) — T812', () => {
  it('StatusBadge: no critical/serious violations (confirmed)', async () => {
    const { container } = render(
      <StatusBadge status="confirmed" label="Confirmed" />
    );
    const results = await axe(container);
    const violations = results.violations.filter(
      (v) => v.impact === 'critical' || v.impact === 'serious'
    );
    expect(violations).toHaveLength(0);
  });

  it('StatusBadge: no critical/serious violations (awaiting_payment)', async () => {
    const { container } = render(
      <StatusBadge status="awaiting_payment" label="Awaiting Payment" />
    );
    const results = await axe(container);
    const violations = results.violations.filter(
      (v) => v.impact === 'critical' || v.impact === 'serious'
    );
    expect(violations).toHaveLength(0);
  });

  it('InstaPayCard: no critical/serious violations', async () => {
    const { container } = render(
      <InstaPayCard
        accountNumber="+201012345678"
        depositAmount="200 EGP"
        locale="en"
        labels={instaLabels}
        onUploadClick={() => {}}
      />
    );
    const results = await axe(container);
    const violations = results.violations.filter(
      (v) => v.impact === 'critical' || v.impact === 'serious'
    );
    expect(violations).toHaveLength(0);
  });

  it('AdminActionModal (open): no critical/serious violations', async () => {
    const { container } = render(
      <AdminActionModal
        isOpen={true}
        onClose={() => {}}
        bookingDetails={modalBooking}
        signedProofUrl="https://example.com/proof.jpg"
        onConfirm={async () => {}}
        onReject={async () => {}}
        isConfirming={false}
        isRejecting={false}
        locale="en"
        labels={modalLabels}
      />
    );
    const results = await axe(container);
    const violations = results.violations.filter(
      (v) => v.impact === 'critical' || v.impact === 'serious'
    );
    expect(violations).toHaveLength(0);
  });

  it('SlotPicker: no critical/serious violations', async () => {
    const slots = [
      { id: 's1', startUtc: '2026-12-01T08:00:00Z', endUtc: '2026-12-01T10:00:00Z', available: true },
      { id: 's2', startUtc: '2026-12-01T10:00:00Z', endUtc: '2026-12-01T12:00:00Z', available: false },
    ];
    const { container } = render(
      <SlotPicker
        slots={slots}
        selectedSlotId={null}
        onSelect={() => {}}
        locale="en"
        labels={slotLabels}
        formatTime={(utc) => new Date(utc).toLocaleTimeString()}
        formatDate={(utc) => new Date(utc).toLocaleDateString()}
      />
    );
    const results = await axe(container);
    const violations = results.violations.filter(
      (v) => v.impact === 'critical' || v.impact === 'serious'
    );
    expect(violations).toHaveLength(0);
  });

  it('CountdownTimer: no critical/serious violations (active)', async () => {
    const { container } = render(
      <CountdownTimer
        expiresAtUtc={new Date(Date.now() + 30 * 60 * 1000).toISOString()}
        locale="en"
        labels={timerLabels}
      />
    );
    const results = await axe(container);
    const violations = results.violations.filter(
      (v) => v.impact === 'critical' || v.impact === 'serious'
    );
    expect(violations).toHaveLength(0);
  });

  it('CountdownTimer: no critical/serious violations (expired)', async () => {
    const { container } = render(
      <CountdownTimer
        expiresAtUtc="2020-01-01T00:00:00Z"
        locale="en"
        labels={timerLabels}
      />
    );
    const results = await axe(container);
    const violations = results.violations.filter(
      (v) => v.impact === 'critical' || v.impact === 'serious'
    );
    expect(violations).toHaveLength(0);
  });
});

/**
 * T075: the wallet screens (009). jsdom cannot judge colour contrast or layout; this
 * covers names, labels, roles and structure.
 */
describe('Accessibility (axe-core): wallet screens (009, T075)', () => {
  afterEach(() => {
    cleanup();
    document.body.innerHTML = '';
    vi.unstubAllEnvs();
  });

  /** Critical and serious violations, each with its rule and the elements it names. */
  async function serious(node: Element) {
    const results = await axe(node);
    return results.violations
      .filter((v) => v.impact === 'critical' || v.impact === 'serious')
      .map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`);
  }

  const mount = (markup: string) => {
    const host = document.body.appendChild(document.createElement('div'));
    host.innerHTML = markup;
    return host;
  };

  const params = (locale: string) => Promise.resolve({ locale, bookingId: 'b1', customerId: 'user_a' });
  const PAGES = [
    ['My Balance, with the top-up form and the history', WalletPage, '#wallet-history'],
    ['cancelling a balance booking', CancelBookingPage, '[data-testid="returned"]'],
    ['admin top-ups and customers with a balance', AdminTopUpsPage, '#customer-balances'],
    ['admin customer balance', AdminCustomerWalletPage, '#admin-wallet-history'],
  ] as const;

  describe.each(['en', 'ar'] as const)('%s', (locale) => {
    it.each(PAGES)('%s', async (_, Page, mustShow) => {
      vi.stubEnv('WALLET_ENABLED', 'true');
      const host = mount(renderToStaticMarkup(await Page({ params: params(locale) })));

      // An empty page would pass the audit.
      expect(host.querySelector(mustShow)).not.toBeNull();
      expect(await serious(host)).toEqual([]);
    });

    it.each([
      ['enough balance', 2],
      ['not enough balance', 3],
    ] as const)('the balance box of the booking dialog, %s', async (_, hours) => {
      const { container } = render(
        <BalancePayment
          active
          studioId="00000000-0000-0000-0000-000000000001"
          hourStartsUtc={Array.from({ length: hours }, (__, i) => `2030-12-07T${String(8 + i).padStart(2, '0')}:00:00.000Z`)}
          locale={locale}
          labels={(locale === 'ar' ? ar : en).wallet.pay}
          phone="01012345678"
          disabled={false}
          onBusyChange={() => {}}
          onPaid={() => {}}
          onConflict={() => {}}
          onTopUp={() => {}}
        />,
      );
      // Drawn once the quote arrives.
      await screen.findByText((locale === 'ar' ? ar : en).wallet.pay.balance);
      expect(await serious(container)).toEqual([]);
    });

    it('the admin steps that add money or refuse it', async () => {
      const user = userEvent.setup();
      const t = translate(locale, 'topUpAdmin');
      const labels = new Proxy({} as TopUpActionLabels, { get: (_, key) => t.raw(String(key)) as string });
      const { container } = render(
        <TopUpActions topUpId="t1" customerName="Mona" declaredAmountEgp={600} locale={locale} labels={labels} />,
      );
      expect(await serious(container)).toEqual([]);

      await user.click(screen.getByRole('button', { name: t('approve') }));
      expect(await serious(container)).toEqual([]);

      await user.type(screen.getByLabelText(t('received-label')), '600');
      await user.type(screen.getByLabelText(t('reference-label')), 'TRX-1');
      await user.click(screen.getByRole('button', { name: t('continue') }));
      screen.getByRole('group');
      expect(await serious(container)).toEqual([]);

      await user.click(screen.getByRole('button', { name: t('back') }));
      await user.click(screen.getByRole('button', { name: t('back') }));
      await user.click(screen.getByRole('button', { name: t('reject') }));
      expect(await serious(container)).toEqual([]);
    });

    it('the pay-back confirmation', async () => {
      const user = userEvent.setup();
      const labels = translate(locale, 'walletAdmin').raw('pay-back') as unknown as PayBackLabels;
      const { container } = render(
        <PayBackForm customerId="user_a" customerName="Mona" customerEmail="mona@example.com" balanceEgp={700} locale={locale} labels={labels} />,
      );
      expect(await serious(container)).toEqual([]);

      await user.type(screen.getByLabelText(labels['amount-label']), '500');
      await user.type(screen.getByLabelText(labels['reference-label']), 'OUT-1');
      await user.type(screen.getByLabelText(labels['reason-label']), 'Asked');
      await user.click(screen.getByRole('button', { name: labels.continue }));
      screen.getByRole('group');
      expect(await serious(container)).toEqual([]);
    });
  });
});
