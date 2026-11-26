// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { operatingDayOf } from '@/lib/admin/operating-calendar';
import { generateHourSlots } from '@/lib/slots/generate-day-slots';

describe('operatingDayOf', () => {
  // One winter and one summer day, so both Cairo UTC offsets are covered.
  it.each(['2026-12-05', '2026-07-04'])('puts every session of %s on that operating day', (day) => {
    const slots = generateHourSlots({ operatingDayDate: day, studioTimezone: 'Africa/Cairo' });
    expect(slots.map((slot) => operatingDayOf(slot.startUtc))).toEqual(slots.map(() => day));
  });
});
