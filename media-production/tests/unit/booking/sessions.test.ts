// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { canStartAt, depositForHours, hoursOf, mergeHours, shiftHour } from '@/lib/booking/sessions';
import { generateHourSlots } from '@/lib/slots/generate-day-slots';

const BASE = '2026-12-05T06:00:00.000Z';
const h = (offset: number) => shiftHour(BASE, offset);
const open = new Set(Array.from({ length: 40 }, (_, i) => h(i)));

describe('canStartAt', () => {
  const none = new Set<string>();

  it('needs every hour of the duration to be free', () => {
    const free = new Set([h(0), h(1), h(2), h(4)]);
    expect(canStartAt(h(0), 3, free, none)).toBe(true);
    expect(canStartAt(h(1), 3, free, none)).toBe(false);
    expect(canStartAt(h(4), 2, free, none)).toBe(false);
  });

  it('does not offer a time that overlaps a chosen session, but allows one right beside it', () => {
    const chosen = new Set(hoursOf({ startUtc: h(2), endUtc: h(4) }));
    expect(canStartAt(h(1), 2, open, chosen)).toBe(false);
    expect(canStartAt(h(3), 2, open, chosen)).toBe(false);
    expect(canStartAt(h(0), 2, open, chosen)).toBe(true);
    expect(canStartAt(h(4), 2, open, chosen)).toBe(true);
  });
});

describe('sessions and deposit', () => {
  it('joins neighbouring hours and keeps gaps separate', () => {
    expect(mergeHours([h(6), h(1), h(0), h(5)])).toEqual([
      { startUtc: h(0), endUtc: h(2) },
      { startUtc: h(5), endUtc: h(7) },
    ]);
  });

  it('charges 200 EGP for every two hours', () => {
    expect([2, 3, 6].map(depositForHours)).toEqual([200, 300, 600]);
  });
});

describe('generateHourSlots', () => {
  const day = (operatingDayDate: string) => generateHourSlots({ operatingDayDate, studioTimezone: 'Africa/Cairo' });

  it('runs hourly from 08:00 to 04:00 Cairo', () => {
    const slots = day('2026-12-05');
    expect(slots).toHaveLength(20);
    expect(slots[0]!.startUtc).toBe('2026-12-05T06:00:00.000Z');
    expect(slots.at(-1)!.endUtc).toBe('2026-12-06T02:00:00.000Z');
  });

  // Egypt moves its clocks on Thursday nights in late April and late October.
  it.each(['2027-04-29', '2027-10-28'])('stays unique and back-to-back on the clock change of %s', (date) => {
    const slots = day(date);
    expect([19, 21]).toContain(slots.length);
    slots.slice(1).forEach((slot, i) => expect(slot.startUtc).toBe(slots[i]!.endUtc));
  });
});
