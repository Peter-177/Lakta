/**
 * i18n contracts for 007-bilingual-i18n-rtl
 *
 * These types describe the shape of message catalogs, the locale API, and the
 * time formatting utility. They are consumed by components and Server Components.
 * No runtime Resend, Supabase or Clerk calls; purely presentational.
 */

// ---------------------------------------------------------------------------
// Core locale types
// ---------------------------------------------------------------------------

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

// ---------------------------------------------------------------------------
// formatCairoTime — the single point of UTC→Cairo conversion for the UI
// Source: src/lib/i18n/format-cairo-time.ts
// (Constitution Principle III: Cairo conversion at render time only)
// ---------------------------------------------------------------------------

export type CairoTimeFormat =
  | 'date-time'    // "Saturday, 5 Dec 2026 at 2:00 PM (Cairo Time)"
  | 'date-only'    // "Saturday, 5 December 2026"
  | 'time-only'    // "2:00 PM (Cairo Time)"
  | 'relative-day' // "Today", "Tomorrow" (falls back to date-only if neither)
  | 'countdown';   // "2 hours 30 minutes" (remaining; uses luxon Duration)

export interface FormatCairoTimeOptions {
  locale: Locale;
  format: CairoTimeFormat;
  /**
   * For 'relative-day': the UTC ISO reference time to compare against.
   * Defaults to now() if not supplied.
   */
  relativeToUtc?: string;
}

/**
 * Pure function. Takes a UTC ISO string; always returns Cairo-time display.
 * Arabic output uses Arabic-Indic digits for date/time components.
 * The "Cairo Time" / "توقيت القاهرة" label is appended where shown above.
 */
export declare function formatCairoTime(utcIso: string, options: FormatCairoTimeOptions): string;

// ---------------------------------------------------------------------------
// normalizeDigits — converts Arabic-Indic digits to Western before submission
// Source: src/lib/i18n/normalize-digits.ts
// ---------------------------------------------------------------------------

/**
 * Replaces U+0660–U+0669 with their ASCII equivalents.
 * Safe to call on strings that already contain only Western digits.
 */
export declare function normalizeDigits(input: string): string;

// ---------------------------------------------------------------------------
// Message catalog namespace shape
// All keys must be present in both messages/ar.json and messages/en.json.
// CI script (pnpm run i18n:check) fails if any key is missing in either file.
// ---------------------------------------------------------------------------

export interface CommonMessages {
  'nav.language-switcher-label': string;    // "Switch to English" / "التبديل إلى العربية"
  'nav.home': string;
  'nav.bookings': string;
  'nav.admin': string;
  'button.confirm': string;
  'button.cancel': string;
  'button.back': string;
  'button.next': string;
  'button.close': string;
  'loading': string;
  'error.generic': string;
  'cairo-time-label': string; // "Cairo Time" / "توقيت القاهرة"
}

export interface BookingMessages {
  'slot.available': string;
  'slot.reserved': string;
  'slot.operating-day': string;
  'slot.session-time': string;
  'status.awaiting-payment': string;
  'status.proof-uploaded': string;
  'status.confirmed': string;
  'status.expired': string;
  'status.cancelled-refundable': string;
  'status.cancelled-forfeited': string;
  'booking.reference': string;
  'booking.deposit': string;        // "200 EGP" / "٢٠٠ ج.م"
}

export interface CheckoutMessages {
  'instapay.instructions-heading': string;
  'instapay.deposit-amount': string;
  'instapay.upload-cta': string;
  'countdown.label': string;
  'countdown.expired': string;
  'proof.upload-title': string;
  'proof.accepted-formats': string;
  'proof.max-size': string;
  'proof.error.invalid-type': string;
  'proof.error.too-large': string;
  'proof.error.empty': string;
}

export interface AdminMessages {
  'queue.title': string;
  'queue.empty': string;
  'queue.pending-review': string;
  'decision.confirm': string;
  'decision.reject': string;
  'decision.reject-reason-label': string;
  'decision.reject-reason-placeholder': string;
  'decision.conflict': string;
  'refund.pending-title': string;
  'refund.mark-complete': string;
  'refund.reference-label': string;
}

export interface CancellationMessages {
  'policy.free-window-heading': string;
  'policy.deadline-label': string;
  'policy.no-free-window': string;
  'policy.refundable-notice': string;
  'policy.forfeited-warning': string;
  'policy.instapay-destination-label': string;
  'confirm.refundable-title': string;
  'confirm.forfeited-title': string;
  'confirm.outcome-changed-warning': string;
  'result.refundable': string;
  'result.forfeited': string;
}

export interface ErrorMessages {
  'booking.not-found': string;
  'booking.not-confirmed': string;
  'booking.session-started': string;
  'booking.conflict': string;
  'auth.not-authenticated': string;
  'auth.not-authorized': string;
  'instapay.destination-required': string;
  'instapay.invalid-format': string;
  'admin.reason-required': string;
  'refund.already-completed': string;
}

export interface NotificationsMessages {
  'email.booking-confirmed-subject': string;
  'email.booking-cancelled-refundable-subject': string;
  'email.booking-cancelled-forfeited-subject': string;
  'email.no-customer-email-fallback': string;
}

export interface A11yMessages {
  'landmark.main': string;
  'landmark.nav': string;
  'language-switcher.label': string;
  'live.booking-status-changed': string;
  'live.language-changed': string;
}
