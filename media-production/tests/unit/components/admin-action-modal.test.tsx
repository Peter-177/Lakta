import { describe, it, expect, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AdminActionModal } from '@/components/ui/admin-action-modal/AdminActionModal';

// react-zoom-pan-pinch requires a real browser canvas; stub it in jsdom
vi.mock('react-zoom-pan-pinch', () => ({
  TransformWrapper: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  TransformComponent: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

const bookingDetails = {
  bookingRef: 'BK-001',
  customerName: 'Test Customer',
  slotUtc: '2026-12-01T10:00:00Z',
  depositAmount: '200 EGP',
};

const labels = {
  confirmTitle: 'Confirm Booking',
  rejectTitle: 'Reject Booking',
  confirmButton: 'Confirm',
  rejectButton: 'Reject',
  cancelButton: 'Cancel',
  rejectReasonLabel: 'Reason',
  rejectReasonPlaceholder: 'Enter reason...',
  reasonRequired: 'Reason is required',
  proofViewerLabel: 'Payment Proof',
};

function makeProps(overrides = {}) {
  return {
    isOpen: true,
    onClose: vi.fn(),
    bookingDetails,
    signedProofUrl: 'https://example.com/proof.jpg',
    onConfirm: vi.fn().mockResolvedValue(undefined),
    onReject: vi.fn().mockResolvedValue(undefined),
    isConfirming: false,
    isRejecting: false,
    locale: 'en' as const,
    labels,
    ...overrides,
  };
}

describe('AdminActionModal', () => {
  it('renders when isOpen is true', () => {
    render(<AdminActionModal {...makeProps()} />);
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.getByText('BK-001 — Test Customer')).toBeInTheDocument();
  });

  it('does not render when isOpen is false', () => {
    render(<AdminActionModal {...makeProps({ isOpen: false })} />);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('calls onConfirm when confirm button is clicked', async () => {
    const user = userEvent.setup();
    const props = makeProps();
    render(<AdminActionModal {...props} />);
    await user.click(screen.getByTestId('confirm-button'));
    expect(props.onConfirm).toHaveBeenCalledOnce();
  });

  it('calls onReject with reason when reason is provided', async () => {
    const user = userEvent.setup();
    const props = makeProps();
    render(<AdminActionModal {...props} />);
    await user.type(screen.getByRole('textbox'), 'payment not matching');
    await user.click(screen.getByTestId('reject-button'));
    await waitFor(() => {
      expect(props.onReject).toHaveBeenCalledWith('payment not matching');
    });
  });

  it('shows validation error and blocks onReject when reason is empty', async () => {
    const user = userEvent.setup();
    const props = makeProps();
    render(<AdminActionModal {...props} />);
    await user.click(screen.getByTestId('reject-button'));
    expect(screen.getByText('Reason is required')).toBeInTheDocument();
    expect(props.onReject).not.toHaveBeenCalled();
  });

  it('calls onClose when cancel button is clicked', async () => {
    const user = userEvent.setup();
    const props = makeProps();
    render(<AdminActionModal {...props} />);
    await user.click(screen.getByTestId('cancel-button'));
    expect(props.onClose).toHaveBeenCalledOnce();
  });

  it('disables buttons while isConfirming', () => {
    render(<AdminActionModal {...makeProps({ isConfirming: true })} />);
    expect(screen.getByTestId('confirm-button')).toBeDisabled();
    expect(screen.getByTestId('reject-button')).toBeDisabled();
  });

  it('disables buttons while isRejecting', () => {
    render(<AdminActionModal {...makeProps({ isRejecting: true })} />);
    expect(screen.getByTestId('confirm-button')).toBeDisabled();
    expect(screen.getByTestId('reject-button')).toBeDisabled();
  });

  it('shows proof image for image URLs', () => {
    const { container } = render(<AdminActionModal {...makeProps()} />);
    expect(container.querySelector('img')).toBeInTheDocument();
  });

  it('shows iframe for PDF proof URLs', () => {
    const { container } = render(
      <AdminActionModal {...makeProps({ signedProofUrl: 'https://example.com/proof.pdf' })} />
    );
    expect(container.querySelector('iframe')).toBeInTheDocument();
  });
});
