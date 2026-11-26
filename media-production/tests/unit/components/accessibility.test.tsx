/**
 * T812 — axe-core accessibility audit: 0 critical/serious violations on any component.
 */
import { describe, it, expect } from 'vitest';
import { render } from '@testing-library/react';
import { axe, toHaveNoViolations } from 'jest-axe';
import { vi } from 'vitest';

expect.extend(toHaveNoViolations);

vi.mock('react-zoom-pan-pinch', () => ({
  TransformWrapper: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  TransformComponent: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

// Lazy imports so mocks are set up first
import { StatusBadge } from '@/components/ui/status-badge/StatusBadge';
import { InstaPayCard } from '@/components/ui/instapay-card/InstaPayCard';
import { AdminActionModal } from '@/components/ui/admin-action-modal/AdminActionModal';
import { SlotPicker } from '@/components/ui/slot-picker/SlotPicker';
import { CountdownTimer } from '@/components/ui/countdown-timer/CountdownTimer';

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
