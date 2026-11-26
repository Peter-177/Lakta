export type Locale = 'ar' | 'en';
export type LocaleDirection = 'rtl' | 'ltr';

export const LOCALE_DIRECTION: Record<Locale, LocaleDirection> = {
  ar: 'rtl',
  en: 'ltr',
};

export const LOCALE_LABEL: Record<Locale, string> = {
  ar: 'العربية',
  en: 'English',
};

export const DEFAULT_LOCALE: Locale = 'ar';

export type CairoTimeFormat =
  | 'date-time'
  | 'date-only'
  | 'time-only'
  | 'relative-day'
  | 'countdown';

export interface FormatCairoTimeOptions {
  locale: Locale;
  format: CairoTimeFormat;
  /** For 'relative-day': the UTC ISO reference time to compare against. Defaults to now(). */
  relativeToUtc?: string;
}
