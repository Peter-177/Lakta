/**
 * T012 — DST unit tests for generateDaySlots() (US3: Overnight Slot Time Calculation)
 *
 * Egypt observes:
 *  - EET  (UTC+2) in winter
 *  - EEST (UTC+3) in summer (DST reintroduced ~2023)
 * luxon's Africa/Cairo IANA zone handles DST automatically — no hardcoded offsets.
 */
import { describe, it, expect } from 'vitest';
import { generateDaySlots } from '@/lib/slots/generate-day-slots';

const TZ = 'Africa/Cairo';

describe('generateDaySlots — DST boundary tests', () => {
  // Test 1: Winter EET (UTC+2) — slot 0 at 08:00 Cairo = 06:00 UTC
  it('winter (EET UTC+2): slot 0 is 06:00 UTC', () => {
    const slots = generateDaySlots({ operatingDayDate: '2026-12-05', studioTimezone: TZ });
    expect(slots[0].startUtc).toBe('2026-12-05T06:00:00.000Z');
  });

  // Test 2: Summer EEST (UTC+3) — slot 0 at 08:00 Cairo = 05:00 UTC
  it('summer (EEST UTC+3): slot 0 is 05:00 UTC', () => {
    const slots = generateDaySlots({ operatingDayDate: '2026-07-01', studioTimezone: TZ });
    expect(slots[0].startUtc).toBe('2026-07-01T05:00:00.000Z');
  });

  // Test 3: Overnight slot 00:00 → attributed to operatingDayDate
  it('00:00 slot (index 8): operatingDayDate unchanged, startUtc on previous UTC day', () => {
    const slots = generateDaySlots({ operatingDayDate: '2026-12-05', studioTimezone: TZ });
    expect(slots[8].startCairoTime).toBe('00:00');
    expect(slots[8].operatingDayDate).toBe('2026-12-05');
    // Cairo Dec 6 00:00 = UTC Dec 5 22:00 (UTC+2 winter)
    expect(slots[8].startUtc).toBe('2026-12-05T22:00:00.000Z');
  });

  // Test 4: Overnight slot 02:00
  it('02:00 slot (index 9): startUtc is 2026-12-06T00:00:00Z (UTC+2)', () => {
    const slots = generateDaySlots({ operatingDayDate: '2026-12-05', studioTimezone: TZ });
    expect(slots[9].startCairoTime).toBe('02:00');
    expect(slots[9].operatingDayDate).toBe('2026-12-05');
    // Cairo Dec 6 02:00 = UTC Dec 6 00:00 (UTC+2 winter)
    expect(slots[9].startUtc).toBe('2026-12-06T00:00:00.000Z');
  });

  // Test 5: luxon IANA zone handles DST — no hardcoded offsets in source
  it('UTC offset difference between winter and summer slots is exactly 1 hour', () => {
    const winterSlots = generateDaySlots({ operatingDayDate: '2026-12-05', studioTimezone: TZ });
    const summerSlots = generateDaySlots({ operatingDayDate: '2026-07-01', studioTimezone: TZ });

    const winterStart = new Date(winterSlots[0].startUtc).getTime();
    const summerStart = new Date(summerSlots[0].startUtc).getTime();

    // Both are 08:00 Cairo; winter = UTC+2 (06:00 UTC), summer = UTC+3 (05:00 UTC)
    // The difference in UTC for the same local time reflects the DST offset
    const baseDiff =
      DateTime.fromISO('2026-12-05T06:00:00Z').toMillis() -
      DateTime.fromISO('2026-07-01T05:00:00Z').toMillis();

    expect(winterStart - summerStart).toBe(baseDiff);
  });
});

// Explicit import needed for the helper assertion above
import { DateTime } from 'luxon';
