import { DateTime } from 'luxon';
import type { FormatCairoTimeOptions } from '@/types/i18n';

export function formatCairoTime(utcIso: string, options: FormatCairoTimeOptions): string {
  const dt = DateTime.fromISO(utcIso, { zone: 'utc' }).setZone('Africa/Cairo');
  // en-US guarantees 12-hour AM/PM (FR-016); ar-EG gives Arabic-Indic digits
  const intlLocale = options.locale === 'ar' ? 'ar-EG' : 'en-US';

  switch (options.format) {
    case 'date-time':
      return (
        // No Intl zone name: it reads "Eastern European" and would repeat the Cairo label.
        dt.setLocale(intlLocale).toLocaleString({ ...DateTime.DATETIME_HUGE, timeZoneName: undefined }) +
        ' (' + getCairoTimeLabel(options.locale) + ')'
      );
    case 'date-only':
      return dt.setLocale(intlLocale).toLocaleString(DateTime.DATE_HUGE);
    case 'time-only':
      return (
        dt.setLocale(intlLocale).toLocaleString(DateTime.TIME_SIMPLE) +
        ' (' + getCairoTimeLabel(options.locale) + ')'
      );
    case 'relative-day': {
      const refDt = options.relativeToUtc
        ? DateTime.fromISO(options.relativeToUtc, { zone: 'utc' }).setZone('Africa/Cairo')
        : DateTime.now().setZone('Africa/Cairo');
      if (dt.hasSame(refDt, 'day')) return options.locale === 'ar' ? 'اليوم' : 'Today';
      if (dt.hasSame(refDt.plus({ days: 1 }), 'day')) return options.locale === 'ar' ? 'غداً' : 'Tomorrow';
      return dt.setLocale(intlLocale).toLocaleString(DateTime.DATE_HUGE);
    }
    case 'countdown': {
      const refDt = DateTime.now();
      const diff = DateTime.fromISO(utcIso, { zone: 'utc' }).diff(refDt, ['hours', 'minutes']);
      if (diff.hours <= 0 && diff.minutes <= 0) return options.locale === 'ar' ? 'انتهى' : 'Expired';
      return diff.toHuman({ unitDisplay: 'long', listStyle: 'narrow' });
    }
  }
}

function getCairoTimeLabel(locale: 'ar' | 'en'): string {
  return locale === 'ar' ? 'توقيت القاهرة' : 'Cairo Time';
}
