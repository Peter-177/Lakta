import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { StatusBadge } from '@/components/ui/status-badge/StatusBadge';

const STATUSES = [
  'awaiting_payment',
  'proof_uploaded',
  'confirmed',
  'expired',
  'cancelled_refundable',
  'cancelled_forfeited',
] as const;

describe('StatusBadge', () => {
  it.each(STATUSES)('renders label for status "%s"', (status) => {
    render(<StatusBadge status={status} label={status} />);
    expect(screen.getByText(status)).toBeInTheDocument();
  });

  it('renders with sm size classes', () => {
    const { container } = render(
      <StatusBadge status="confirmed" label="Confirmed" size="sm" />
    );
    const badge = container.firstChild as HTMLElement;
    expect(badge.className).toContain('text-xs');
  });

  it('renders with md size (default)', () => {
    const { container } = render(
      <StatusBadge status="confirmed" label="Confirmed" />
    );
    const badge = container.firstChild as HTMLElement;
    expect(badge.className).toContain('text-sm');
  });

  it('renders as a span element', () => {
    const { container } = render(
      <StatusBadge status="awaiting_payment" label="Awaiting" />
    );
    expect(container.querySelector('span')).toBeInTheDocument();
  });
});
