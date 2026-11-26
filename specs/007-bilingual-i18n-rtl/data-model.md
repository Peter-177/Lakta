# Data Model: Bilingual Arabic (RTL) & English (LTR) Experience

**Branch**: `007-bilingual-i18n-rtl` | **Phase**: 1 | **Date**: 2026-11-25

This feature introduces no DB migrations. The only DB field is `bookings.customer_locale`
(added in feature `006`). This feature ensures that field is correctly set at booking creation.

---

## Software Entities (no DB tables)

### Language Preference

**Mechanism**: `NEXT_LOCALE` cookie, 1-year max-age, same-site Lax.

| Property | Value |
|---|---|
| Cookie name | `NEXT_LOCALE` |
| Allowed values | `'ar'`, `'en'` |
| Default (no cookie, no URL prefix) | `'ar'` |
| Written by | Language switcher component only (FR-003) |
| Read by | next-intl middleware for routing |

**Priority order** (FR-003):
1. URL path prefix (`/ar/…` or `/en/…`)
2. `NEXT_LOCALE` cookie
3. Default: `'ar'`

Language-specific links (from emails, shared URLs) set the URL prefix but do NOT overwrite
the cookie. Only using the language switcher writes the cookie.

---

### Translation Content

**Location**: `messages/ar.json` and `messages/en.json` at repo root.

**Namespace structure**:

| Namespace | Contents |
|---|---|
| `common` | Navigation, language names, buttons, common labels, errors |
| `booking` | Calendar labels, slot status, operating day display, session details |
| `checkout` | InstaPay instructions, deposit, countdown, proof upload |
| `admin` | Verification queue, decision labels, rejection reason prompt, audit display |
| `cancellation` | Policy terms, deadline display, refund/forfeiture notice |
| `notifications` | Email subject lines and fallback for missing customer email |
| `errors` | Form validation messages, booking action errors (from `002`–`005` error unions) |
| `a11y` | Screen reader labels, landmark names, live region announcements |

**Key invariant**: every key in `messages/ar.json` MUST exist in `messages/en.json` and vice
versa. Enforced by `pnpm run i18n:check` in CI (Decision 8).

---

### Studio Localized Content

Static content that the studio provides translated — not part of message catalogs (it may
change without a code deploy). Stored in `src/content/studio/`:

| File | Arabic | English |
|---|---|---|
| `payment-instructions.{ar,en}.md` | Arabic InstaPay steps | English InstaPay steps |
| `preparation-guidelines.{ar,en}.md` | Arabic session prep | English session prep |
| `studio-directions.{ar,en}.md` | Arabic directions + map link | English directions + map link |
| `cancellation-policy.{ar,en}.md` | Arabic policy prose | English policy prose |

Rendered at build time in confirmation emails and on the checkout and booking-detail pages.
Studio provides approved translations before release (spec assumption).

---

### `formatCairoTime` Utility

**Location**: `src/lib/i18n/format-cairo-time.ts` — a pure function, testable without a DOM.

```typescript
export interface FormatCairoTimeOptions {
  locale: 'ar' | 'en';
  format: 'date-time' | 'date-only' | 'time-only' | 'relative-day' | 'countdown';
  /**
   * For 'relative-day': the UTC ISO reference time to compare against.
   * Defaults to now() if not supplied.
   */
  relativeToUtc?: string;
}

export function formatCairoTime(utcIso: string, options: FormatCairoTimeOptions): string;
```

**Outputs for `'date-time'` format**:
- English: `"Saturday, 5 December 2026 at 2:00 PM (Cairo Time)"`
- Arabic: `"السبت، ٥ ديسمبر ٢٠٢٦ الساعة ٢:٠٠ م (توقيت القاهرة)"`

The Cairo Time / توقيت القاهرة label comes from the `common.cairoTimeLabel` translation key,
not from `Intl.DateTimeFormat` timezone name output.

---

### LTR Field Wrapper

**Location**: `src/components/ui/ltr-field.tsx` — a simple wrapper component.

Applied to: email input, phone input, InstaPay destination input, booking reference display,
transfer reference input, copyable payment details.

```typescript
export interface LtrFieldProps {
  as?: 'input' | 'span' | 'div';
  children: React.ReactNode;
  className?: string;
}
// Renders with dir="ltr" and unicode-bidi: isolate
```

---

### Decorative Glow Component

**Location**: `src/components/ui/background-glows.tsx`

This component wraps all ambient glows and violet gradients. It explicitly opts out of CSS
writing-direction inheritance:

```tsx
// dir="ltr" on the wrapper prevents logical property inversion
// position: fixed coordinates are always from physical edges (not mirrored)
<div dir="ltr" aria-hidden="true" className="fixed inset-0 pointer-events-none">
  {/* glow elements with physical left/top/right coordinates */}
</div>
```

---

## next-intl Configuration Files

| File | Purpose |
|---|---|
| `i18n.ts` | Locale list `['ar', 'en']`, `defaultLocale: 'ar'`, message loader |
| `middleware.ts` | next-intl middleware, cookie read/write, path rewriting |
| `src/app/[locale]/layout.tsx` | Sets `<html dir lang>` from locale param |
| `messages/ar.json` | Arabic message catalog |
| `messages/en.json` | English message catalog |
| `src/content/studio/*.{ar,en}.md` | Studio-provided localized static content |

---

## Validation Rules (this feature)

| Rule | Where enforced |
|---|---|
| `dir="rtl"` / `dir="ltr"` on `<html>` | Root layout `[locale]/layout.tsx` |
| Logical Tailwind utilities in layout components | Code convention (Principle VII) |
| Physical coordinates on decorative elements | `<BackgroundGlows>` component |
| `dir="ltr"` on identifier inputs and display | `<LtrField>` component |
| Arabic-Indic → Western digit normalization before submit | Form `onSubmit` handlers |
| Cairo timezone for all displayed times | `formatCairoTime` utility (luxon) |
| Arabic-Indic numerals for dates/times/amounts in AR | luxon with `locale: 'ar-EG'` |
| Western digits for identifiers in both languages | Explicit string rendering, not `Intl` |
| Missing translation keys fail CI | `pnpm run i18n:check` script |
| `customer_locale` set at booking creation | `createBooking` Server Action (from `002`) |
