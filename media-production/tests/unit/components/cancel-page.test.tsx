import { describe, it, expect, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import CancelBookingPage from '@/app/[locale]/booking/[bookingId]/cancel/page';

vi.mock('@/lib/booking/get-cancellation-preview', () => ({
  getCancellationPreview: async () => ({
    ok: true,
    preview: {
      outcome: 'refundable',
      freeCancellationDeadlineUtc: '2030-12-06T08:00:00.000Z',
      depositEgp: 500,
      slotStartUtc: '2030-12-07T08:00:00.000Z',
      sessions: [{ startUtc: '2030-12-07T08:00:00.000Z', endUtc: '2030-12-07T10:00:00.000Z' }],
    },
  }),
}));
vi.mock('@clerk/nextjs/server', () => ({ currentUser: async () => ({ id: 'customer_1' }) }));
vi.mock('next/navigation', () => ({
  redirect: vi.fn(),
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));
vi.mock('@/lib/booking/cancel-booking', () => ({ cancelBooking: vi.fn() }));

const html = async (locale: 'ar' | 'en') =>
  renderToStaticMarkup(await CancelBookingPage({ params: Promise.resolve({ locale, bookingId: 'b1' }) }));

describe('Cancel booking page', () => {
  it('writes the Arabic deposit with Arabic digits and names only the Cairo time zone', async () => {
    const page = await html('ar');
    expect(page).toContain('العربون: ٥٠٠ ج.م');
    expect(page).not.toContain('500');
    expect(page).not.toContain('أوروبا');
    expect(page).toContain('توقيت القاهرة');
  });

  it('keeps "@instapay" left to right inside the Arabic hint', async () => {
    expect(await html('ar')).toContain('<bdi dir="ltr">@instapay</bdi>');
  });

  // 005 FR-008: the handle has no "@", so the form must not ask for one.
  it.each(['ar', 'en'] as const)('does not show an InstaPay example the server refuses (%s)', async (locale) => {
    const placeholder = (await html(locale)).match(/placeholder="([^"]*01x[^"]*)"/)?.[1];
    expect(placeholder).toBeDefined();
    expect(placeholder).not.toContain('@');
  });
});
