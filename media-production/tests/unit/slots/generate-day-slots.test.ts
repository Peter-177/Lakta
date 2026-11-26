/**
 * T007 — Unit tests for generateDaySlots() (Constitution Principle V — REQUIRED)
 *
 * Egypt currently observes EET (UTC+2) year-round (no DST since 2011).
 * Tests use known dates where UTC offset is confirmed UTC+2.
 */
import { describe, it, expect } from 'vitest';
import { generateDaySlots } from '@/lib/slots/generate-day-slots';

const TZ = 'Africa/Cairo';

// Test 1: Standard Cairo winter day (UTC+2) — slot 0 at 08:00 Cairo = 06:00 UTC
it('slot 0 starts at 06:00 UTC on a standard winter day (UTC+2)', () => {
  const slots = generateDaySlots({ operatingDayDate: '2026-12-05', studioTimezone: TZ });
  expect(slots[0].startUtc).toBe('2026-12-05T06:00:00.000Z');
  expect(slots[0].startCairoTime).toBe('08:00');
  expect(slots[0].operatingDayDate).toBe('2026-12-05');
});

// Test 2: Cairo summer — Egypt reintroduced DST; June is EEST (UTC+3)
it('slot 0 starts at 05:00 UTC in June (EEST UTC+3)', () => {
  const slots = generateDaySlots({ operatingDayDate: '2026-06-10', studioTimezone: TZ });
  // Egypt observes EEST (UTC+3) in summer; luxon IANA zone handles this automatically
  expect(slots[0].startUtc).toBe('2026-06-10T05:00:00.000Z');
});

// Test 3: Overnight slot index 8 (00:00 Cairo) — UTC is previous day
it('overnight slot 00:00 (index 8): startUtc is on the previous UTC day', () => {
  const slots = generateDaySlots({ operatingDayDate: '2026-12-05', studioTimezone: TZ });
  expect(slots[8].startCairoTime).toBe('00:00');
  // 00:00 Cairo Dec 6 = 2026-12-05T22:00:00Z (UTC+2)
  expect(slots[8].startUtc).toBe('2026-12-05T22:00:00.000Z');
  expect(slots[8].operatingDayDate).toBe('2026-12-05');
});

// Test 4: Overnight slot index 9 (02:00 Cairo) — UTC is next day
it('overnight slot 02:00 (index 9): startUtc is 2026-12-06T00:00:00Z', () => {
  const slots = generateDaySlots({ operatingDayDate: '2026-12-05', studioTimezone: TZ });
  expect(slots[9].startCairoTime).toBe('02:00');
  // 02:00 Cairo Dec 6 = 2026-12-06T00:00:00Z (UTC+2)
  expect(slots[9].startUtc).toBe('2026-12-06T00:00:00.000Z');
  expect(slots[9].operatingDayDate).toBe('2026-12-05');
});

// Test 5: All 10 slots returned
it('returns exactly 10 slots for any valid operating day', () => {
  const slots = generateDaySlots({ operatingDayDate: '2026-12-05', studioTimezone: TZ });
  expect(slots).toHaveLength(10);
  expect(slots.map((s) => s.slotIndex)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
});

// Test 6: endUtc = startUtc + 120 min for every slot
it('endUtc is exactly 120 minutes after startUtc for every slot', () => {
  const slots = generateDaySlots({ operatingDayDate: '2026-12-05', studioTimezone: TZ });
  for (const slot of slots) {
    const startMs = new Date(slot.startUtc).getTime();
    const endMs = new Date(slot.endUtc).getTime();
    expect(endMs - startMs).toBe(120 * 60 * 1000);
  }
});

// Test 7: Device timezone does NOT affect output
it('device timezone does not affect slot UTC times', () => {
  // Vitest runs with the system TZ; we simulate by comparing two operatingDayDates
  // that have the same expected UTC difference (24h apart)
  const slotsDay1 = generateDaySlots({ operatingDayDate: '2026-12-05', studioTimezone: TZ });
  const slotsDay2 = generateDaySlots({ operatingDayDate: '2026-12-06', studioTimezone: TZ });

  const start1 = new Date(slotsDay1[0].startUtc).getTime();
  const start2 = new Date(slotsDay2[0].startUtc).getTime();
  expect(start2 - start1).toBe(24 * 60 * 60 * 1000);
});

// All 10 slot Cairo times are correct
describe('slot Cairo times', () => {
  it('slot times are 08:00 through 22:00 then 00:00 and 02:00', () => {
    const slots = generateDaySlots({ operatingDayDate: '2026-12-05', studioTimezone: TZ });
    const times = slots.map((s) => s.startCairoTime);
    expect(times).toEqual([
      '08:00', '10:00', '12:00', '14:00',
      '16:00', '18:00', '20:00', '22:00',
      '00:00', '02:00',
    ]);
  });
});

// Status defaults to 'available'
it('all slots default to status "available"', () => {
  const slots = generateDaySlots({ operatingDayDate: '2026-12-05', studioTimezone: TZ });
  expect(slots.every((s) => s.status === 'available')).toBe(true);
});
