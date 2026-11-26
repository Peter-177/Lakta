import { DateTime } from 'luxon';

export type Locale = 'ar' | 'en';

const intl = (locale: Locale) => (locale === 'ar' ? 'ar-EG' : 'en-US');

/** Formats a calendar date (YYYY-MM-DD). */
export function formatDay(date: string, locale: Locale, format: string): string {
  return DateTime.fromISO(date).setLocale(intl(locale)).toFormat(format);
}

export function formatClock(utcIso: string, locale: Locale): string {
  return DateTime.fromISO(utcIso, { zone: 'utc' })
    .setZone('Africa/Cairo')
    .setLocale(intl(locale))
    .toLocaleString(DateTime.TIME_SIMPLE);
}

export function Chevron({ direction }: { direction: 'previous' | 'next' }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      // Points toward the start or end of the line in both writing directions.
      className={`h-4 w-4 ${direction === 'next' ? 'rtl:rotate-180' : 'rotate-180 rtl:rotate-0'}`}
    >
      <path d="M7.5 4.5 13 10l-5.5 5.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export const roundButton =
  'flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-text-primary transition-colors hover:bg-accent-violet/15 focus-visible:outline-2 focus-visible:outline-accent-violet disabled:cursor-not-allowed disabled:opacity-25 disabled:hover:bg-transparent';
