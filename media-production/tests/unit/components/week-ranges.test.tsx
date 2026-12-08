import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { SlotCalendar } from '@/components/ui/slot-calendar';
import { parseSelection, saveSelection } from '@/components/ui/booking-calendar/saved-selection';
import { fromOptions, toOptions } from '@/lib/booking/range-options';
import { shiftHour } from '@/lib/booking/sessions';
import { generateHourSlots } from '@/lib/slots/generate-day-slots';

const STUDIO_ID = '00000000-0000-0000-0000-000000000001';

vi.mock('@/components/auth/use-auth', () => ({ useAuth: () => ({ isLoaded: true, isSignedIn: false }) }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));
vi.mock('@/lib/booking/create-booking', () => ({ createBooking: vi.fn() }));

// Saturday 7 December 2030. Hours 0-19 start at 08:00 Cairo; 14:00 is reserved.
const day = generateHourSlots({ operatingDayDate: '2030-12-07', studioTimezone: 'Africa/Cairo' }).map(
  (slot, i) => (i === 6 ? { ...slot, status: 'reserved' as const } : slot),
);
const h = (i: number) => day[0] && shiftHour(day[0].startUtc, i);
const open = new Set(day.filter((s) => s.status === 'available').map((s) => s.startUtc));
const dayHours = day.map((s) => s.startUtc);
const labels = new Proxy({} as Record<string, string>, { get: (_, key) => String(key) }) as never;
const stored = () =>
  parseSelection(window.localStorage.getItem(`booking-selection:${STUDIO_ID}`), Date.now()).hours;

describe('from / to options', () => {
  const none = new Set<string>();

  it('offers only starts with two free hours', () => {
    const starts = fromOptions(dayHours, open, none, 20);
    expect(starts).toContain(h(4));
    expect(starts).not.toContain(h(5)); // 14:00 is taken
    expect(starts).not.toContain(h(6));
    expect(starts).not.toContain(h(19)); // closing hour
  });

  it('stops the end times at a reserved hour, another session, or the order limit', () => {
    expect(toOptions(h(2), open, none, 20)).toEqual([h(4), h(5), h(6)]);
    expect(toOptions(h(7), open, new Set([h(10)]), 20)).toEqual([h(9), h(10)]);
    expect(toOptions(h(7), open, none, 3)).toEqual([h(9), h(10)]);
    expect(fromOptions(dayHours, open, none, 1)).toEqual([]);
  });
});

describe('weekly from / to calendar', () => {
  beforeEach(() => saveSelection(STUDIO_ID, { hours: [], resume: false }));
  afterEach(cleanup);

  function setup() {
    const user = userEvent.setup();
    const view = render(
      <SlotCalendar slots={day} locale="en" studioId={STUDIO_ID} signInUrl="/en/sign-in" labels={labels} />,
    );
    const field = (name: RegExp) => screen.getByRole('button', { name });
    const choose = async (name: RegExp, utc: string) => {
      await user.click(field(name));
      await user.click(view.container.querySelector<HTMLElement>(`[role="option"][data-value="${utc}"]`)!);
    };
    return { user, view, field, choose };
  }

  it('shows seven days, with closed days marked', () => {
    const { view } = setup();
    expect(view.container.querySelectorAll('section[data-day]')).toHaveLength(7);
    const friday = view.container.querySelector<HTMLElement>('section[data-day="2030-12-13"]')!;
    expect(within(friday).getByText('Closed')).toBeTruthy();
    expect(within(friday).queryByRole('button')).toBeNull();
  });

  it('keeps "to" disabled until "from" is chosen, then starts at two hours', async () => {
    const { field, choose } = setup();
    expect((field(/7 December to: To/) as HTMLButtonElement).disabled).toBe(true);
    await choose(/7 December from/, h(1));
    expect(stored()).toEqual([h(1), h(2)]);
    expect(field(/7 December from: 9:00 AM/)).toBeTruthy();
    expect(field(/7 December to: 11:00 AM/)).toBeTruthy();
  });

  it('lets the customer extend the end and keeps it when the start changes', async () => {
    const { choose } = setup();
    await choose(/7 December from/, h(1));
    await choose(/7 December to/, h(5));
    expect(stored()).toEqual([h(1), h(2), h(3), h(4)]);
    await choose(/7 December from/, h(2));
    expect(stored()).toEqual([h(2), h(3), h(4)]);
  });

  it('adds a second period on the same day and clears one', async () => {
    const { user, choose } = setup();
    await choose(/7 December from/, h(0));
    await user.click(screen.getByRole('button', { name: '+ Add period' }));
    await choose(/7 December from \(2\)/, h(8));
    expect(stored()).toEqual([h(0), h(1), h(8), h(9)]);
    await user.click(screen.getByRole('button', { name: /Clear Saturday 7 December \(1\)/ }));
    expect(stored()).toEqual([h(8), h(9)]);
  });

  it('works from the keyboard', async () => {
    const { user, field } = setup();
    await user.click(field(/7 December from/));
    await user.keyboard('{ArrowDown}{Enter}');
    expect(stored()).toEqual([h(1), h(2)]);
    await user.click(field(/7 December to/));
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('listbox')).toBeNull();
  });
});
