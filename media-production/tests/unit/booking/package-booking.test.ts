// AI-authored (Claude Code), packages (2026-12-18).
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createBooking } from '@/lib/booking/create-booking';
import { fromOptions, toOptions } from '@/lib/booking/range-options';
import * as rpcModule from '@/lib/booking/rpc';
import { PACKAGES, findHoursPackage, quantityLabel } from '@/lib/packages';

vi.mock('@/lib/auth/session', () => ({
  currentUser: async () => ({
    id: 'user_a',
    firstName: 'Mona',
    lastName: null,
    emailAddresses: [{ emailAddress: 'mona@example.com' }],
    primaryEmailAddress: { emailAddress: 'mona@example.com' },
    primaryPhoneNumber: null,
    publicMetadata: {},
  }),
}));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/lib/booking/rpc', () => ({ callBookingFunction: vi.fn() }));

const STUDIO = '00000000-0000-0000-0000-000000000001';
const hours = (n: number) =>
  Array.from({ length: n }, (_, i) => new Date(Date.UTC(2030, 0, 5, 6 + i)).toISOString());

beforeEach(() => {
  vi.mocked(rpcModule.callBookingFunction).mockReset();
  vi.mocked(rpcModule.callBookingFunction).mockResolvedValue({
    ok: true, booking_id: 'b1', expires_at: '2030-01-05T18:00:00Z',
  } as never);
});

describe('booking a package', () => {
  it('asks the database to book the package by its name only, never with a price', async () => {
    const result = await createBooking({ studioId: STUDIO, hourStartsUtc: hours(5), phoneNumber: '01012345678', packageCode: 'hours-vip-5' });

    expect(result.ok).toBe(true);
    const [name, args] = vi.mocked(rpcModule.callBookingFunction).mock.calls[0]!;
    expect(name).toBe('booking_create_package');
    expect(args).toMatchObject({ p_package_code: 'hours-vip-5', p_hour_starts: hours(5) });
    expect(JSON.stringify(args)).not.toMatch(/price|1000/);
  });

  it('lets a package hold up to 30 hours, and a normal order 20', async () => {
    await createBooking({ studioId: STUDIO, hourStartsUtc: hours(30), phoneNumber: '01012345678', packageCode: 'hours-normal-30' });
    expect(rpcModule.callBookingFunction).toHaveBeenCalledTimes(1);

    expect(await createBooking({ studioId: STUDIO, hourStartsUtc: hours(30), phoneNumber: '01012345678' })).toEqual({
      ok: false, error: 'TOO_MANY_HOURS',
    });
  });

  it.each(['reels-viral-2', 'hours-normal-7', ''])('refuses %j before reaching the database', async (code) => {
    expect(await createBooking({ studioId: STUDIO, hourStartsUtc: hours(2), phoneNumber: '01012345678', packageCode: code })).toEqual({
      ok: false, error: 'PACKAGE_NOT_FOUND',
    });
    expect(rpcModule.callBookingFunction).not.toHaveBeenCalled();
  });

  it('books normally without a package', async () => {
    await createBooking({ studioId: STUDIO, hourStartsUtc: hours(2), phoneNumber: '01012345678' });
    const [name, args] = vi.mocked(rpcModule.callBookingFunction).mock.calls[0]!;
    expect(name).toBe('booking_create');
    expect(args).not.toHaveProperty('p_package_code');
  });
});

describe('the package list', () => {
  it('has codes that name kind, tier and size, and positive prices', () => {
    for (const p of PACKAGES) {
      expect(p.code).toBe(`${p.kind}-${p.tier}-${p.quantity}`);
      expect(p.priceEgp).toBeGreaterThan(0);
    }
    expect(findHoursPackage('hours-vip-10')?.priceEgp).toBe(1800);
    expect(findHoursPackage('reels-regular-1')).toBeNull();
  });

  it('writes the size in good Arabic and English', () => {
    const label = (kind: 'hours' | 'reels', quantity: number, locale: 'ar' | 'en') => quantityLabel({ kind, quantity }, locale);
    expect(['ar', 'en'].map((l) => label('hours', 1, l as 'ar'))).toEqual(['ساعة واحدة', '1 hour']);
    expect(label('hours', 5, 'ar')).toBe('٥ ساعات');
    expect(label('hours', 20, 'ar')).toBe('٢٠ ساعة');
    expect(label('reels', 2, 'en')).toBe('2 reels');
  });
});

describe('calendar choices for a package', () => {
  const day = hours(6);
  const open = new Set(day);

  it('offers one-hour sessions when the minimum is one hour', () => {
    expect(fromOptions(day, open, new Set(), 1, 1)).toEqual(day);
    expect(toOptions(day[0]!, open, new Set(), 1, 1)).toEqual([day[1]]);
    expect(fromOptions(day, open, new Set(), 1)).toEqual([]);
  });
});
