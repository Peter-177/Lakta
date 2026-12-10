export type Locale = 'ar' | 'en';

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
