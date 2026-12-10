import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { SlotCalendar } from '@/components/ui/slot-calendar';
import { SELECTION_TTL_MS, parseSelection, saveSelection } from '@/components/ui/booking-calendar/saved-selection';
import { createBooking } from '@/lib/booking/create-booking';
import { generateHourSlots } from '@/lib/slots/generate-day-slots';

const STUDIO_ID = '00000000-0000-0000-0000-000000000001';
const KEY = `booking-selection:${STUDIO_ID}`;
const person = vi.hoisted(() => ({ isLoaded: true, isSignedIn: false }));
const router = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn() }));

vi.mock('@/components/auth/use-auth', () => ({ useAuth: () => person }));
vi.mock('next/navigation', () => ({ useRouter: () => router }));
vi.mock('@/lib/booking/create-booking', () => ({ createBooking: vi.fn() }));

const slots = generateHourSlots({ operatingDayDate: '2030-12-07', studioTimezone: 'Africa/Cairo' });
const hours = (from: number, count: number) => slots.slice(from, from + count).map((s) => s.startUtc);
const labels = new Proxy({} as Record<string, string>, { get: (_, key) => String(key) }) as never;

const open = (available = slots) =>
  render(<SlotCalendar slots={available} locale="en" studioId={STUDIO_ID} signInUrl="/en/sign-in" labels={labels} />);
const dialog = () => screen.queryByRole('dialog');
const stored = () => parseSelection(window.localStorage.getItem(KEY), Date.now());

describe('keeping the chosen times across sign-in', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    Object.assign(person, { isLoaded: true, isSignedIn: false });
    saveSelection(STUDIO_ID, { hours: [], resume: false });
  });
  afterEach(cleanup);

  it('saves the times before sign-in and reopens the booking on return', async () => {
    const user = userEvent.setup();
    const first = open();
    await user.click(screen.getByRole('button', { name: 'Saturday 7 December from: From' }));
    await user.click(first.container.querySelector<HTMLElement>(`[role="option"][data-value="${hours(2, 1)[0]}"]`)!);
    await user.click(screen.getByRole('button', { name: 'Continue' }));
    await user.click(screen.getByRole('button', { name: 'Sign in to continue' }));

    expect(stored()).toEqual({ hours: hours(2, 2), resume: true });
    expect(router.push).toHaveBeenCalledWith(expect.stringMatching(/^\/en\/sign-in\?redirect_url=/));
    first.unmount();

    person.isSignedIn = true;
    open();
    expect(dialog()!.parentElement!.className).not.toContain('hidden');
    expect(within(dialog()!).getAllByRole('listitem')).toHaveLength(1);
    expect(within(dialog()!).getByText(/10:00 AM – 12:00 PM · 2 hours/)).toBeTruthy();
    expect(within(dialog()!).getByText('100 EGP')).toBeTruthy();
    expect(screen.getByRole('textbox')).toBeTruthy(); // the signed-in booking form
  });

  it('never stores the phone number', async () => {
    person.isSignedIn = true;
    saveSelection(STUDIO_ID, { hours: hours(2, 2), resume: true });
    const user = userEvent.setup();
    open();
    await user.type(screen.getByRole('textbox'), '01012345678');
    expect(window.localStorage.getItem(KEY)).not.toContain('01012345678');
  });

  it('drops a whole session when one of its hours was taken, and says so', () => {
    saveSelection(STUDIO_ID, { hours: [...hours(1, 4), ...hours(8, 2)], resume: true });
    open(slots.map((s, i) => (i === 3 ? { ...s, status: 'reserved' as const } : s)));

    expect(screen.getByText(/1 of your chosen sessions is no longer available/)).toBeTruthy();
    expect(within(dialog()!).getAllByRole('listitem')).toHaveLength(1);
    expect(within(dialog()!).getByText('100 EGP')).toBeTruthy();
  });

  it('stays closed after the customer closes it', async () => {
    saveSelection(STUDIO_ID, { hours: hours(2, 2), resume: true });
    const user = userEvent.setup();
    open();
    await user.click(screen.getByRole('button', { name: 'Close' }));
    expect(dialog()?.parentElement?.className).toContain('hidden');
    expect(stored()).toEqual({ hours: hours(2, 2), resume: false });
  });

  it('forgets the times once the booking is created', async () => {
    person.isSignedIn = true;
    saveSelection(STUDIO_ID, { hours: hours(2, 3), resume: true });
    vi.mocked(createBooking).mockResolvedValue({
      ok: true, bookingId: 'abc', referenceCode: 'LK-1', expiresAtUtc: '2030-12-01T00:00:00.000Z',
    });
    const user = userEvent.setup();
    open();
    await user.type(screen.getByRole('textbox'), '01012345678');
    await user.click(screen.getByRole('button', { name: 'phoneSubmit' }));

    await waitFor(() => expect(window.localStorage.getItem(KEY)).toBeNull());
    expect(createBooking).toHaveBeenCalledWith(expect.objectContaining({ hourStartsUtc: hours(2, 3) }));
    expect(router.push).toHaveBeenCalledWith('/en/booking/abc/checkout');
  });

  it('keeps the times when the booking is refused', async () => {
    person.isSignedIn = true;
    saveSelection(STUDIO_ID, { hours: hours(2, 2), resume: true });
    vi.mocked(createBooking).mockResolvedValue({ ok: false, error: 'MISSING_PHONE' });
    const user = userEvent.setup();
    open();
    await user.click(screen.getByRole('button', { name: 'phoneSubmit' }));
    await screen.findByText('Enter a valid phone number.');
    expect(stored().hours).toEqual(hours(2, 2));
  });

  it('does not ask to sign in while the sign-in state is still loading', () => {
    person.isLoaded = false;
    saveSelection(STUDIO_ID, { hours: hours(2, 2), resume: true });
    open();
    expect(screen.queryByRole('button', { name: 'Sign in to continue' })).toBeNull();
  });
});

describe('parseSelection', () => {
  const raw = (value: object) => JSON.stringify(value);
  const empty = { hours: [], resume: false };

  it('expires after one hour', () => {
    const saved = raw({ hours: ['2030-12-07T06:00:00.000Z'], resume: true, savedAt: 1000 });
    expect(parseSelection(saved, 1000 + SELECTION_TTL_MS).hours).toHaveLength(1);
    expect(parseSelection(saved, 1001 + SELECTION_TTL_MS)).toEqual(empty);
  });

  it('ignores damaged or unexpected data', () => {
    for (const bad of [null, 'not json', raw({ hours: 'x', savedAt: 1 }), raw({ hours: ['nope'], savedAt: 1 })]) {
      expect(parseSelection(bad, 2)).toEqual(empty);
    }
  });
});
