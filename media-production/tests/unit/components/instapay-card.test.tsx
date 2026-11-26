import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { InstaPayCard } from '@/components/ui/instapay-card/InstaPayCard';

const labels = {
  instructionsHeading: 'Payment Instructions',
  depositAmountLabel: 'Deposit Amount',
  uploadCta: 'Upload Proof',
};

describe('InstaPayCard', () => {
  it('renders the account number', () => {
    render(
      <InstaPayCard
        accountNumber="+201012345678"
        depositAmount="200 EGP"
        locale="en"
        labels={labels}
        onUploadClick={() => {}}
      />
    );
    expect(screen.getByText('+201012345678')).toBeInTheDocument();
  });

  it('wraps account number in dir="ltr" element', () => {
    const { container } = render(
      <InstaPayCard
        accountNumber="+201012345678"
        depositAmount="200 EGP"
        locale="en"
        labels={labels}
        onUploadClick={() => {}}
      />
    );
    const ltrEl = container.querySelector('[dir="ltr"]');
    expect(ltrEl).toBeInTheDocument();
    expect(ltrEl?.textContent).toContain('+201012345678');
  });

  it('renders deposit amount', () => {
    render(
      <InstaPayCard
        accountNumber="+201012345678"
        depositAmount="200 EGP"
        locale="en"
        labels={labels}
        onUploadClick={() => {}}
      />
    );
    expect(screen.getByText('200 EGP')).toBeInTheDocument();
  });

  it('calls onUploadClick when upload button is clicked', async () => {
    const user = userEvent.setup();
    const onUploadClick = vi.fn();
    render(
      <InstaPayCard
        accountNumber="+201012345678"
        depositAmount="200 EGP"
        locale="en"
        labels={labels}
        onUploadClick={onUploadClick}
      />
    );
    await user.click(screen.getByText('Upload Proof'));
    expect(onUploadClick).toHaveBeenCalledOnce();
  });

  it('renders heading label', () => {
    render(
      <InstaPayCard
        accountNumber="+201012345678"
        depositAmount="200 EGP"
        locale="en"
        labels={labels}
        onUploadClick={() => {}}
      />
    );
    expect(screen.getByText('Payment Instructions')).toBeInTheDocument();
  });
});
