// AI-authored (Claude Code), feature 009.
/** T060: the booking page offers the balance only while the wallet is open. */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { BookingPageView } from '@/components/booking/booking-page-view';
import ar from '../../../messages/ar.json';
import en from '../../../messages/en.json';

const calendar = vi.hoisted(() => ({ props: null as Record<string, unknown> | null }));

vi.mock('next-intl/server', async () => (await import('../../helpers/messages')).nextIntlServerMock);
vi.mock('@/lib/slots/get-availability', () => ({
  getAvailability: async () => ({ ok: true, slots: [] }),
}));
vi.mock('@/components/ui/slot-calendar', () => ({
  SlotCalendar: (props: Record<string, unknown>) => {
    calendar.props = props;
    return null;
  },
}));
vi.mock('next/image', () => ({ default: () => null }));

const show = async (locale: 'ar' | 'en') =>
  render(await BookingPageView({ locale, studioId: '00000000-0000-0000-0000-000000000001' }));

describe('the booking page and the wallet', () => {
  afterEach(() => {
    cleanup();
    calendar.props = null;
    vi.unstubAllEnvs();
  });

  it.each([
    ['ar', ar],
    ['en', en],
  ] as const)('passes the %s payment texts while the wallet is open', async (locale, messages) => {
    vi.stubEnv('WALLET_ENABLED', 'true');
    await show(locale);
    expect(calendar.props!.balanceLabels).toEqual(messages.wallet.pay);
  });

  it('passes nothing while the wallet is closed', async () => {
    vi.stubEnv('WALLET_ENABLED', '');
    await show('en');
    expect(calendar.props).not.toBeNull();
    expect(calendar.props!.balanceLabels).toBeUndefined();
  });
});
