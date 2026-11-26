'use client';

export interface TimeSlot {
  id: string;
  startUtc: string;
  endUtc: string;
  status?: 'available' | 'reserved' | 'past' | 'closed';
  available?: boolean;
}

interface SlotPickerProps {
  slots: TimeSlot[];
  selectedSlotId: string | null;
  onSelect: (slotId: string) => void;
  locale: 'ar' | 'en';
  labels: {
    available: string;
    reserved: string;
    past: string;
    operatingDay: string;
    sessionTime: string;
  };
  formatTime: (utcIso: string) => string;
  formatDate: (utcIso: string) => string;
}

export function SlotPicker({
  slots,
  selectedSlotId,
  onSelect,
  labels,
  formatTime,
  formatDate,
}: SlotPickerProps) {
  if (slots.length === 0) {
    return null;
  }

  const firstSlot = slots[0];
  const dateLabel = firstSlot ? formatDate(firstSlot.startUtc) : '';

  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-text-secondary">
        {labels.operatingDay}: <span className="text-text-primary font-medium">{dateLabel}</span>
      </p>
      <div
        className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4"
        role="listbox"
        aria-label={labels.sessionTime}
      >
        {slots.map((slot) => {
          const isSelected = slot.id === selectedSlotId;
          const isAvailable = slot.status ? slot.status === 'available' : Boolean(slot.available);
          const isPast = slot.status === 'past';
          const isDisabled = !isAvailable;

          const statusLabel = isAvailable
            ? labels.available
            : isPast
              ? labels.past
              : labels.reserved;

          return (
            <button
              key={slot.id}
              role="option"
              aria-selected={isSelected}
              aria-disabled={isDisabled}
              disabled={isDisabled}
              onClick={() => !isDisabled && onSelect(slot.id)}
              className={[
                'rounded-lg border px-3 py-2 text-sm transition-colors',
                isSelected
                  ? 'border-accent-violet bg-accent-violet/20 text-text-primary'
                  : isPast
                    ? 'cursor-not-allowed border-border-default bg-neutral-900/60 text-text-muted opacity-40'
                    : isDisabled
                      ? 'cursor-not-allowed border-border-default bg-neutral-800/40 text-text-muted opacity-50'
                      : 'border-border-default bg-bg-elevated text-text-secondary hover:border-accent-violet/60 hover:text-text-primary',
              ].join(' ')}
            >
              <span className="block font-medium">{formatTime(slot.startUtc)}</span>
              <span className="block text-xs mt-0.5">{statusLabel}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
