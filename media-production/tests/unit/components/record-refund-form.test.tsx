import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { RecordRefundForm } from '@/components/admin/record-refund-form';
import { markRefundComplete } from '@/lib/admin/mark-refund-complete';

const refresh = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }));
vi.mock('@/lib/admin/mark-refund-complete', () => ({ markRefundComplete: vi.fn() }));

const open = async () => {
  const user = userEvent.setup();
  render(<RecordRefundForm refundId="r1" customerName="Mona" amountLabel="500 EGP" locale="en" />);
  await user.click(screen.getByRole('button', { name: 'Record refund: Mona (500 EGP)' }));
  return user;
};
const reference = () => screen.getByLabelText('InstaPay transfer reference');
const submit = () => screen.getByRole('button', { name: 'Confirm record' });

describe('RecordRefundForm', () => {
  beforeEach(() => vi.clearAllMocks());

  it('warns first and records nothing until the admin confirms', async () => {
    await open();
    expect(screen.getByText(/does not send money/i)).toBeInTheDocument();
    expect(screen.getByText(/cannot be undone/i)).toBeInTheDocument();
    expect(screen.getByText(/500 EGP/)).toBeInTheDocument();
    expect(markRefundComplete).not.toHaveBeenCalled();
  });

  it('can be closed without recording', async () => {
    const user = await open();
    await user.click(screen.getByRole('button', { name: 'Back' }));
    expect(screen.queryByLabelText('InstaPay transfer reference')).not.toBeInTheDocument();
    expect(markRefundComplete).not.toHaveBeenCalled();
  });

  it('refuses a blank reference', async () => {
    const user = await open();
    await user.type(reference(), '   ');
    await user.click(submit());
    expect(screen.getByRole('alert')).toHaveTextContent('Enter the transfer reference');
    expect(markRefundComplete).not.toHaveBeenCalled();
    // Reloading cannot help here, and the message goes once the admin types.
    expect(screen.queryByRole('button', { name: 'Refresh' })).not.toBeInTheDocument();
    await user.type(reference(), 'T');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('records the trimmed reference once and reloads the list', async () => {
    vi.mocked(markRefundComplete).mockResolvedValue({ ok: true });
    const user = await open();
    await user.type(reference(), '  TRX-99 ');
    await user.click(submit());
    expect(markRefundComplete).toHaveBeenCalledExactlyOnceWith({ refundId: 'r1', adminReference: 'TRX-99' });
    expect(refresh).toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Recording...' })).toBeDisabled();
  });

  it.each([
    ['ALREADY_COMPLETED', 'already recorded'],
    ['NOT_AUTHORIZED', 'not allowed'],
    ['INTERNAL', 'could not tell whether'],
  ] as const)('explains %s', async (error, text) => {
    vi.mocked(markRefundComplete).mockResolvedValue({ ok: false, error });
    const user = await open();
    await user.type(reference(), 'TRX-99');
    await user.click(submit());
    expect(screen.getByRole('alert')).toHaveTextContent(text);
  });

  it('says the result is unknown when the request fails', async () => {
    vi.mocked(markRefundComplete).mockRejectedValue(new Error('network'));
    const user = await open();
    await user.type(reference(), 'TRX-99');
    await user.click(submit());
    expect(screen.getByRole('alert')).toHaveTextContent('could not tell whether');
  });
});
