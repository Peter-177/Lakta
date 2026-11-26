# Research: Bilingual Arabic (RTL) & English (LTR) Experience

**Branch**: `007-bilingual-i18n-rtl` | **Phase**: 0 | **Date**: 2026-11-25

This feature adds no new DB tables, no new Server Actions, and no new API routes. All changes
are in the Next.js App Router setup, Tailwind CSS tokens, React components, and message catalogs.

**`customer_locale` on `bookings`**: Already defined in `006-email-notifications-resend` migration.
This feature ensures the locale is correctly set at booking creation time.

---

## Decision 1 — next-intl Routing Strategy (FR-003, FR-009)

**Decision**: next-intl path prefix routing:
- `/ar/...` — Arabic routes (default)
- `/en/...` — English routes
- `/` → 302 to `/ar/` (middleware redirect, no locale match)

Locale is determined by:
1. URL path prefix (`/ar/` or `/en/`).
2. `NEXT_LOCALE` cookie (set when user explicitly switches language).
3. Default: `'ar'` (FR-001).

**Why path-prefix over cookie-only?**: URL-based locale is SEO-friendly, shareable (US2 Edge
Case: "language-specific links"), and works without JS. The cookie remembers the explicit choice
across returns (FR-003).

**Language-specific links**: A link such as `/en/bookings/abc` forces English for that visit
but does NOT overwrite the saved cookie. Only using the language switcher writes the cookie
(FR-003 explicit).

**next-intl config**: `i18n.ts` at repo root; `routing.ts` defining `['ar', 'en']` with
`defaultLocale: 'ar'`. Middleware rewrites for all app routes.

---

## Decision 2 — RTL Layout Architecture (FR-011–FR-012, FR-013, Constitution Principle VII)

**Decision**: Tailwind CSS logical property utilities everywhere layout is involved:

| Physical | Logical (use this) |
|---|---|
| `pl-4` / `pr-4` | `ps-4` / `pe-4` |
| `ml-auto` / `mr-auto` | `ms-auto` / `me-auto` |
| `text-left` | `text-start` |
| `border-l` | `border-s` |

Tailwind v4 `@theme` block defines all spacing tokens. No `tailwind.config.js` for tokens.
Logical utilities are generated automatically by Tailwind v4 (no plugin needed).

**Decorative glows** (FR-012): Ambient glows use `position: fixed` or `position: absolute`
with physical coordinates (`left:`, `top:`, `right:`), NOT logical properties. They are wrapped
in a `<BackgroundGlows>` component that explicitly opts out of direction inheritance with
`dir="ltr"` or uses CSS `position` values that are not affected by writing direction.

**Content icons** (FR-004): Chevrons, back/forward arrows use `rtl:rotate-180` Tailwind variant
(Tailwind v4 provides `rtl:` and `ltr:` variants natively).

**Navigation order**: `flex` containers use `flex-row` (which reverses automatically with
`dir="rtl"`). No `flex-row-reverse` needed.

**What does NOT mirror** (FR-012): logo, brand marks, photographs, QR codes, non-directional
icons, decorative glows, violet gradients. Each is wrapped in an element with `dir="ltr"` or
uses physical CSS properties explicitly.

---

## Decision 3 — Timestamp Display: luxon with `Africa/Cairo` (FR-015–FR-017, US3, Constitution Principle III)

**Decision**: All time display in React components uses luxon:

```typescript
import { DateTime } from 'luxon';

// Server component or utility function
function formatCairoTime(utcIso: string, locale: 'ar' | 'en'): string {
  const dt = DateTime.fromISO(utcIso, { zone: 'UTC' }).setZone('Africa/Cairo');
  return dt.toLocaleString({
    weekday: 'long', month: 'long', day: 'numeric',
    hour: 'numeric', minute: '2-digit', hour12: true,
    timeZoneName: 'short',
  }, { locale: locale === 'ar' ? 'ar-EG' : 'en-EG' });
}
```

**Why luxon over `Intl.DateTimeFormat` directly?**: The spec says "luxon" in Constitution
Principle III for arithmetic; `Intl.DateTimeFormat` underlies luxon's output. Using luxon is
consistent with `001`–`006` and handles DST correctly for `Africa/Cairo`.

**Arabic numerals** (FR-018): When `locale = 'ar'`, luxon/Intl automatically uses Arabic-Indic
digits for dates and times. Phone numbers, booking references, and payment identifiers are always
rendered as a string (not via `Intl`) and retain Western digits.

**`'ص'`/`'م'`**: luxon with `locale: 'ar-EG'` and `hour12: true` outputs AM/PM in Arabic
(`'ص'` = صباحاً, `'م'` = مساءً) — matches FR-016.

**Timezone label**: luxon's `timeZoneName: 'short'` for `Africa/Cairo` outputs `'GMT+2'` or
`'EET'`. To show "Cairo Time" / "توقيت القاهرة" explicitly, append a next-intl translation key
rather than relying on the Intl timezone name string.

---

## Decision 4 — `dir="ltr"` on Identifier Inputs (FR-014, US4)

**Decision**: The following input types always render with `dir="ltr"`:
- `type="email"`
- Phone number input (also `type="tel"`)
- InstaPay destination input
- Booking reference display
- Transfer reference input (admin)

Implementation: a `<LtrInput>` wrapper component or Tailwind `dir="ltr"` on the input element.
This applies in both Arabic and English contexts (no-op in English; prevents bidi reordering
in Arabic).

**Display values** (FR-014): When a reference code or phone is shown as text (not an input),
wrap it in `<span dir="ltr">`. This prevents the Unicode bidi algorithm from reordering the
characters when the surrounding text is RTL.

---

## Decision 5 — Numeral Normalization for Form Inputs (FR-019, US4 scenario 2)

**Decision**: Before server submission or validation, normalize Arabic-Indic digits to Western
digits:

```typescript
const ARABIC_INDIC_RANGE = /[٠-٩]/g;
function normalizeDigits(input: string): string {
  return input.replace(ARABIC_INDIC_RANGE, (c) =>
    String(c.charCodeAt(0) - 0x0660));
}
```

Applied in: phone number validation, InstaPay destination validation, any numeric form field.
The normalized value is stored in the DB; display uses the locale's numeral system.

---

## Decision 6 — Language Switcher and Persistence (FR-002–FR-003, US2)

**Decision**: The language switcher in the global nav renders as a `<nav>` button:
- Label: `'العربية'` when viewing English; `'English'` when viewing Arabic.
- On click: sets `NEXT_LOCALE` cookie (1-year max-age) and navigates to the equivalent page
  in the new locale using next-intl's `useRouter().replace(pathname, { locale })`.

**Preserving state** (FR-004): Language switching navigates to the same page path in the new
locale. React state (selected slot, entered form values) persists because it is not stored in
the URL and the navigation is a soft route change. The booking record itself is in the DB and
unaffected.

**Switch during upload** (FR-004 edge case): The file input ref and upload state are React
state; a locale navigation preserves them (soft navigation does not unmount the component tree
across locale segments in next-intl with `localePrefix: 'as-needed'` or similar).

**Cookie fallback**: If the browser blocks cookies, the switcher still works for the current
visit via the URL prefix, and the site defaults to Arabic on the next visit (FR-003).

---

## Decision 7 — Font Loading Strategy (FR-013)

**Decision**:
- Arabic: **Noto Naskh Arabic** or **Cairo** (Google Fonts) — both cover Arabic Unicode,
  including "ص"/"م" characters. Load via Next.js `next/font/google` with `subsets: ['arabic']`.
- English: **Geist** (Vercel, local) or **Inter** (Google Fonts) — per final design decision.
- CSS fallback stack for Arabic: `'Noto Naskh Arabic', 'Cairo', system-ui, sans-serif`.
- Font family applied via CSS variable on `<html>`, switched per locale direction.

**Tailwind v4 integration**: `@theme { --font-arabic: ...; --font-latin: ...; }`. Body class
switches variable: `body { font-family: var(--font-arabic); }` (AR) or
`body { font-family: var(--font-latin); }` (EN).

**Final typeface name**: Not locked here. Spec assumption: "final choice belongs to design or
planning". The infrastructure supports any Google Font.

---

## Decision 8 — Missing Translation Detection (FR-009)

**Decision**: next-intl throws in development if a translation key is missing (default next-intl
behavior with `onMissingTranslation: 'error'`). A CI check runs `pnpm run i18n:check` before
merge. This script compares the key sets of `messages/ar.json` and `messages/en.json` and fails
if any key exists in one but not the other.

**Fallback at runtime** (FR-009): `onMissingTranslation: 'fallback'` in production shows the
other language's text rather than a blank label or key (defense in depth; CI should catch all
missing keys before release).
