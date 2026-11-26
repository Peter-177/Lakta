type BookingStatus =
  | 'awaiting_payment'
  | 'proof_uploaded'
  | 'confirmed'
  | 'expired'
  | 'cancelled_refundable'
  | 'cancelled_forfeited';

interface StatusBadgeProps {
  status: BookingStatus;
  label: string;
  size?: 'sm' | 'md';
}

const STATUS_STYLES: Record<BookingStatus, string> = {
  awaiting_payment:    'bg-info/15 text-info border-info/30',
  proof_uploaded:      'bg-warning/15 text-warning border-warning/30',
  confirmed:           'bg-success/15 text-success border-success/30',
  expired:             'bg-neutral-600/15 text-neutral-400 border-neutral-600/30',
  cancelled_refundable:'bg-info/15 text-info border-info/30',
  cancelled_forfeited: 'bg-error/15 text-error border-error/30',
};

export function StatusBadge({ status, label, size = 'md' }: StatusBadgeProps) {
  const sizeClasses = size === 'sm' ? 'px-2 py-0.5 text-xs' : 'px-3 py-1 text-sm';

  return (
    <span
      className={`inline-flex items-center rounded-full border font-medium ${sizeClasses} ${STATUS_STYLES[status]}`}
    >
      {label}
    </span>
  );
}
