import { describe, it, expect, vi, afterEach } from 'vitest';
import { formatCairoTime } from '@/lib/i18n/format-cairo-time';

describe('formatCairoTime', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  // Test 1: UTC 12:00 → Cairo 2 PM (UTC+2 winter, Dec)
  it('formats date-time in English with Cairo 2 PM in winter (UTC+2)', () => {
    const result = formatCairoTime('2026-12-05T12:00:00Z', {
      locale: 'en',
      format: 'date-time',
    });
    expect(result).toContain('2:00 PM');
    expect(result).toContain('Cairo Time');
  });

  // Test 2: UTC 12:00 → Cairo 3 PM during DST (UTC+3 summer)
  it('formats date-time in English with Cairo 3 PM in summer DST (UTC+3)', () => {
    // Cairo observes EET+3 during summer DST (roughly April–October)
    const result = formatCairoTime('2026-07-05T12:00:00Z', {
      locale: 'en',
      format: 'date-time',
    });
    expect(result).toContain('3:00 PM');
    expect(result).toContain('Cairo Time');
  });

  // The time zone is named once, as Cairo. The long Intl name reads as another zone.
  it.each([
    ['en', 'Eastern European', 'Cairo Time'],
    ['ar', 'أوروبا', 'توقيت القاهرة'],
  ] as const)('date-time in %s names only the Cairo time zone', (locale, longName, label) => {
    for (const instant of ['2026-12-05T12:00:00Z', '2026-07-05T12:00:00Z']) {
      const result = formatCairoTime(instant, { locale, format: 'date-time' });
      expect(result).not.toContain(longName);
      expect(result.split(label)).toHaveLength(2);
    }
  });

  // Test 3: Overnight slot crosses Cairo midnight
  it('overnight slot: 2026-12-04T22:00:00Z is midnight Dec 5 in Cairo', () => {
    const result = formatCairoTime('2026-12-04T22:00:00Z', {
      locale: 'en',
      format: 'date-only',
    });
    expect(result).toContain('December 5');
    expect(result).not.toContain('December 4');
  });

  // Test 4: Arabic output uses Arabic-Indic digits
  it('Arabic output uses Arabic-Indic digits for time', () => {
    const result = formatCairoTime('2026-12-05T12:00:00Z', {
      locale: 'ar',
      format: 'time-only',
    });
    // Arabic-Indic digits are in the range ٠-٩ (U+0660–U+0669)
    expect(result).toMatch(/[٠-٩]/);
    expect(result).toContain('توقيت القاهرة');
  });

  // Test 5: English output uses Western digits
  it('English output uses Western digits', () => {
    const result = formatCairoTime('2026-12-05T12:00:00Z', {
      locale: 'en',
      format: 'time-only',
    });
    expect(result).toMatch(/\d/);
    expect(result).not.toMatch(/[٠-٩]/);
  });

  // Test 6: Device timezone does not affect output
  it('device timezone does not affect output — Africa/Cairo always used', () => {
    const tz = process.env.TZ;
    process.env.TZ = 'America/New_York';
    const result = formatCairoTime('2026-12-05T12:00:00Z', {
      locale: 'en',
      format: 'date-time',
    });
    process.env.TZ = tz;
    expect(result).toContain('2:00 PM');
    expect(result).toContain('Cairo Time');
  });

  // Test 7: format:'date-only' has no time component
  it('date-only format has no AM/PM or time indicator', () => {
    const result = formatCairoTime('2026-12-05T12:00:00Z', {
      locale: 'en',
      format: 'date-only',
    });
    expect(result).not.toContain('PM');
    expect(result).not.toContain('AM');
    expect(result).not.toContain('Cairo Time');
  });

  // Test 8: format:'time-only' has no date component and appends "(Cairo Time)"
  it('time-only format appends (Cairo Time)', () => {
    const result = formatCairoTime('2026-12-05T12:00:00Z', {
      locale: 'en',
      format: 'time-only',
    });
    expect(result).not.toContain('December');
    expect(result).toContain('Cairo Time');
  });

  // Test 9: format:'relative-day' same Cairo day → "Today"
  it('relative-day returns Today when same Cairo day as reference', () => {
    const result = formatCairoTime('2026-12-05T12:00:00Z', {
      locale: 'en',
      format: 'relative-day',
      relativeToUtc: '2026-12-05T10:00:00Z', // same Cairo day
    });
    expect(result).toBe('Today');
  });

  // Arabic Today
  it('relative-day returns اليوم for Arabic', () => {
    const result = formatCairoTime('2026-12-05T12:00:00Z', {
      locale: 'ar',
      format: 'relative-day',
      relativeToUtc: '2026-12-05T10:00:00Z',
    });
    expect(result).toBe('اليوم');
  });

  // Test 10: format:'relative-day' next Cairo day → "Tomorrow"
  it('relative-day returns Tomorrow when next Cairo day', () => {
    const result = formatCairoTime('2026-12-06T12:00:00Z', {
      locale: 'en',
      format: 'relative-day',
      relativeToUtc: '2026-12-05T10:00:00Z', // day before
    });
    expect(result).toBe('Tomorrow');
  });

  // Test 11: format:'countdown' with future time → human-readable duration
  it('countdown with future time returns human-readable duration', () => {
    const future = new Date(Date.now() + 150 * 60 * 1000).toISOString(); // 2.5 hours
    const result = formatCairoTime(future, { locale: 'en', format: 'countdown' });
    expect(result).not.toBe('Expired');
    expect(result.length).toBeGreaterThan(0);
  });

  // Test 12: format:'countdown' with past time → "Expired"
  it('countdown with past time returns Expired', () => {
    const past = '2020-01-01T00:00:00Z';
    expect(formatCairoTime(past, { locale: 'en', format: 'countdown' })).toBe('Expired');
    expect(formatCairoTime(past, { locale: 'ar', format: 'countdown' })).toBe('انتهى');
  });
});
