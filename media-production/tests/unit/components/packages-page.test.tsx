// AI-authored (Claude Code), packages (2026-12-18).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';
import PackagesPage from '@/app/[locale]/packages/page';
import { BookingPageView } from '@/components/booking/booking-page-view';
import { findHoursPackage } from '@/lib/packages';

const calendar = vi.hoisted(() => ({ props: null as Record<string, unknown> | null }));

vi.mock('@/lib/auth/session', () => ({ currentUser: async () => null }));
vi.mock('next-intl/server', async () => (await import('../../helpers/messages')).nextIntlServerMock);
vi.mock('@/lib/slots/get-availability', () => ({ getAvailability: async () => ({ ok: true, slots: [] }) }));
vi.mock('@/components/ui/slot-calendar', () => ({
  SlotCalendar: (props: Record<string, unknown>) => {
    calendar.props = props;
    return null;
  },
}));

afterEach(() => {
  cleanup();
  calendar.props = null;
});

const page = async (locale: 'ar' | 'en') =>
  renderToStaticMarkup(await PackagesPage({ params: Promise.resolve({ locale }) }));

describe('packages page', () => {
  it('links every hours package to the calendar, and no reel package yet', async () => {
    const html = await page('en');
    const links = [...html.matchAll(/href="([^"]+)"/g)].map((m) => m[1]);
    expect(links.filter((l) => l!.includes('?package='))).toEqual(
      ['normal', 'vip'].flatMap((tier) => [1, 5, 10, 20, 30].map((n) => `/en/book?package=hours-${tier}-${n}`)),
    );
    expect(html).not.toContain('package=reels');
    expect(html).toContain('Viral reel');
  });

  it('shows the prices of the owner\'s list, in Arabic digits on the Arabic page', async () => {
    const html = await page('ar');
    expect(html).toContain('باكدج VIP');
    expect(html).toContain('٤٬٢٠٠'); // VIP 30 hours
    expect(html).toContain('وفّر ٤٤٪');
  });
});

describe('the booking page with a package', () => {
  const show = (pkg: ReturnType<typeof findHoursPackage>) =>
    BookingPageView({ locale: 'en', studioId: '00000000-0000-0000-0000-000000000001', pkg }).then(render);

  it('names the package and its whole price, and hands it to the calendar', async () => {
    const pkg = findHoursPackage('hours-vip-5');
    await show(pkg);
    expect(screen.getByRole('heading', { level: 1, name: 'Book a package' })).toBeInTheDocument();
    expect(screen.getByText('VIP package · 5 hours')).toBeInTheDocument();
    expect(screen.getByText('Sent in full by InstaPay')).toBeInTheDocument();
    expect(calendar.props!.pkg).toBe(pkg);
  });

  it('stays a normal booking without one', async () => {
    await show(null);
    expect(screen.getByRole('heading', { level: 1, name: 'Book a Studio Session' })).toBeInTheDocument();
    expect(calendar.props!.pkg).toBeNull();
  });
});
