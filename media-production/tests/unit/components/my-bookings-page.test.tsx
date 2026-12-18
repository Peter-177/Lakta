import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import BookingsPage from '@/app/[locale]/bookings/page';
import { getCustomerBookings, type CustomerBooking } from '@/lib/booking/get-customer-bookings';
import { groupBookings } from '@/lib/booking/group-bookings';

vi.mock('@/lib/booking/get-customer-bookings', () => ({ getCustomerBookings: vi.fn() }));
vi.mock('@/lib/reels/read', () => ({ listMyReelOrders: async () => [] }));
vi.mock('@/lib/auth/session', () => ({ currentUser: async () => ({ id: 'customer_1', publicMetadata: {} }) }));
vi.mock('next-intl/server', () => ({ getTranslations: async () => (key: string) => key }));
vi.mock('next/navigation', () => ({ redirect: vi.fn() }));

const NOW = Date.parse('2030-12-05T00:00:00.000Z');

function booking(id: string, status: string, day: number, over: Partial<CustomerBooking> = {}): CustomerBooking {
  const startUtc = `2030-12-${String(day).padStart(2, '0')}T06:00:00.000Z`;
  const endUtc = `2030-12-${String(day).padStart(2, '0')}T08:00:00.000Z`;
  return {
    id,
    status,
    slotStartUtc: startUtc,
    sessions: [{ startUtc, endUtc }],
    depositAmountEgp: 200,
    paidFromBalanceEgp: null,
    balanceCancellation: null,
    expiresAtUtc: null,
    lastRejectionReason: null,
    createdAt: startUtc,
    ...over,
  };
}

const html = async (list: CustomerBooking[]) => {
  vi.mocked(getCustomerBookings).mockResolvedValue(list);
  return renderToStaticMarkup(await BookingsPage({ params: Promise.resolve({ locale: 'en' }) }));
};

describe('groupBookings', () => {
  it('separates unpaid, upcoming (soonest first) and past or closed bookings', () => {
    const groups = groupBookings(
      [
        booking('late', 'confirmed', 20),
        booking('soon', 'proof_uploaded', 7),
        booking('pay', 'awaiting_payment', 9),
        booking('done', 'confirmed', 1),
        booking('gone', 'expired', 22),
        booking('cut', 'cancelled_refundable', 23),
      ],
      NOW,
    );
    expect(groups.action.map((b) => b.id)).toEqual(['pay']);
    expect(groups.upcoming.map((b) => b.id)).toEqual(['soon', 'late']);
    expect(groups.history.map((b) => b.id)).toEqual(['done', 'gone', 'cut']);
  });

  it('keeps an order upcoming while any of its sessions is still ahead', () => {
    const order = booking('multi', 'confirmed', 1);
    order.sessions.push({ startUtc: '2030-12-10T06:00:00.000Z', endUtc: '2030-12-10T08:00:00.000Z' });
    expect(groupBookings([order], NOW).upcoming).toHaveLength(1);
  });
});

describe('My bookings page', () => {
  beforeEach(() => vi.useRealTimers());

  it('offers to book when there is nothing yet', async () => {
    const page = await html([]);
    expect(page).toContain('Book your first session');
    expect(page).toContain('href="/en/book"');
  });

  it('links each status to the right page', async () => {
    const page = await html([
      booking('a', 'awaiting_payment', 9, { expiresAtUtc: '2030-12-06T10:00:00.000Z', lastRejectionReason: 'Wrong amount' }),
      booking('b', 'proof_uploaded', 10),
      booking('c', 'confirmed', 11),
      booking('d', 'expired', 12),
    ]);
    expect(page).toContain('href="/en/booking/a/checkout"');
    expect(page).toContain('Wrong amount');
    expect(page).toContain('Upload your receipt before Friday 6 December at 12:00 PM');
    expect(page).toContain('href="/en/booking/b/submitted"');
    expect(page).toContain('href="/en/booking/c/checkout"');
    expect(page).not.toContain('/en/booking/d/');
  });

  it('links to cancellation only for a confirmed booking that has not started', async () => {
    const started = booking('old', 'confirmed', 1, {
      slotStartUtc: '2020-12-01T06:00:00.000Z',
      // A later session keeps the order in the upcoming list.
      sessions: [
        { startUtc: '2020-12-01T06:00:00.000Z', endUtc: '2020-12-01T08:00:00.000Z' },
        { startUtc: '2030-12-15T06:00:00.000Z', endUtc: '2030-12-15T08:00:00.000Z' },
      ],
    });
    const page = await html([
      booking('a', 'awaiting_payment', 9),
      booking('b', 'proof_uploaded', 10),
      booking('c', 'confirmed', 11),
      booking('d', 'cancelled_forfeited', 12),
      started,
    ]);
    expect(page).toContain('href="/en/booking/c/cancel"');
    expect(page.match(/\/cancel"/g)).toHaveLength(1);
  });
});
