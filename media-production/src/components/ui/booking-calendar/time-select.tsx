'use client';

import { useId, useRef, useState } from 'react';

export interface TimeOption {
  value: string;
  label: string;
  /** Small second line, such as "after midnight". */
  hint?: string;
}

/** A time field that opens a list of times, with keyboard support. */
export function TimeSelect({
  value,
  valueLabel,
  options,
  placeholder,
  label,
  onChange,
  disabled = false,
}: {
  value: string | null;
  valueLabel: string | null;
  options: TimeOption[];
  placeholder: string;
  /** Names the field for screen readers. */
  label: string;
  onChange: (value: string) => void;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const listId = useId();
  const unavailable = disabled || options.length === 0;

  function show() {
    setActive(Math.max(options.findIndex((o) => o.value === value), 0));
    setOpen(true);
  }

  function close() {
    setOpen(false);
    buttonRef.current?.focus();
  }

  function choose(option: TimeOption) {
    close();
    onChange(option.value);
  }

  function onListKey(event: React.KeyboardEvent) {
    const last = options.length - 1;
    const moves: Record<string, number> = {
      ArrowDown: Math.min(active + 1, last),
      ArrowUp: Math.max(active - 1, 0),
      Home: 0,
      End: last,
    };
    if (event.key in moves) setActive(moves[event.key]!);
    else if (event.key === 'Enter' || event.key === ' ') choose(options[active]!);
    else if (event.key === 'Escape') close();
    else return;
    event.preventDefault();
    event.stopPropagation();
  }

  return (
    <div
      className="relative min-w-0 flex-1"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
    >
      <button
        ref={buttonRef}
        type="button"
        disabled={unavailable}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`${label}: ${valueLabel ?? placeholder}`}
        onClick={() => (open ? setOpen(false) : show())}
        className={`h-11 w-full whitespace-nowrap rounded-lg border px-2 text-sm transition-colors enabled:hover:border-accent-violet disabled:cursor-not-allowed disabled:border-dashed disabled:border-border-default disabled:bg-transparent disabled:text-text-disabled ${
          open || valueLabel ? 'border-accent-violet' : 'border-border-strong'
        } ${valueLabel ? 'bg-accent-violet/8 font-semibold text-text-primary' : 'bg-bg-elevated text-text-secondary'}`}
      >
        {valueLabel ?? placeholder}
      </button>

      {open && (
        <ul
          id={listId}
          role="listbox"
          aria-label={label}
          aria-activedescendant={`${listId}-${active}`}
          tabIndex={-1}
          ref={(node) => {
            if (!node) return;
            // The list can be wider than its field, so nudge it back inside the screen.
            node.style.translate = '';
            const box = node.getBoundingClientRect();
            const width = document.documentElement.clientWidth;
            if (width > 0 && box.left < 8) node.style.translate = `${8 - box.left}px`;
            else if (width > 0 && box.right > width - 8) node.style.translate = `${width - 8 - box.right}px`;
            if (!node.contains(document.activeElement)) node.focus({ preventScroll: true });
            // Keeps the highlighted time in view without scrolling the page.
            const item = node.children[active] as HTMLElement | undefined;
            if (!item) return;
            if (item.offsetTop < node.scrollTop) node.scrollTop = item.offsetTop;
            else if (item.offsetTop + item.offsetHeight > node.scrollTop + node.clientHeight) {
              node.scrollTop = item.offsetTop + item.offsetHeight - node.clientHeight;
            }
          }}
          onKeyDown={onListKey}
          className="absolute start-0 top-full z-40 mt-1 max-h-60 w-max min-w-full overflow-y-auto rounded-lg border border-border-strong bg-bg-overlay py-1 shadow-lg focus:outline-none"
        >
          {options.map((option, index) => (
            <li
              key={option.value}
              id={`${listId}-${index}`}
              role="option"
              data-value={option.value}
              aria-selected={option.value === value}
              onMouseEnter={() => setActive(index)}
              onClick={() => choose(option)}
              className={`cursor-pointer whitespace-nowrap px-4 py-2.5 text-sm text-text-primary ${
                index === active ? 'bg-neutral-800' : option.value === value ? 'bg-neutral-900' : ''
              }`}
            >
              {option.label}
              {option.hint && <span className="ms-2 text-xs text-text-muted">{option.hint}</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
