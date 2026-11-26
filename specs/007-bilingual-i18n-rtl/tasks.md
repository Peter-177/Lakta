# Tasks: 007 — Bilingual Arabic (RTL) & English (LTR) Experience

**Branch**: `007-bilingual-i18n-rtl` | **Wave**: 1 (no DB deps; run in parallel with 008)
**Spec**: `specs/007-bilingual-i18n-rtl/spec.md`
**Key contracts**: `specs/007-bilingual-i18n-rtl/contracts/i18n.ts`

---

## Wave Note

Feature 007 runs in Wave 1 alongside 008. It MUST be completed before any page from features 001–006 is built, because those pages must live under the `[locale]` route segment and use `useTranslations` / `getTranslations`.

---

## Phase 1 — next-intl Routing Setup

- [X] T701 [P1] [infra] Install next-intl and configure locale routing
      Files:
        `package.json` — add: `next-intl` (already included in T001; ensure it's present)
        `i18n.ts` — next-intl locale configuration
        `middleware.ts` — next-intl routing middleware (replaces Clerk-only middleware from T003)
      Implementation for `i18n.ts`:
        ```typescript
        import { getRequestConfig } from 'next-intl/server';

        export default getRequestConfig(async ({ locale }) => ({
          messages: (await import(`./messages/${locale}.json`)).default,
          getMessageFallback: ({ key }) => key, // show key as readable fallback, never blank (FR-009)
        }));
        ```
      Implementation for `middleware.ts`:
        ```typescript
        import { clerkMiddleware } from '@clerk/nextjs/server';
        import createMiddleware from 'next-intl/middleware';

        const intlMiddleware = createMiddleware({
          locales: ['ar', 'en'],
          defaultLocale: 'ar',
          localePrefix: 'always', // /ar/... and /en/...
          localeDetection: true,  // reads NEXT_LOCALE cookie
        });

        export default clerkMiddleware((auth, request) => {
          return intlMiddleware(request);
        });

        export const config = {
          matcher: ['/((?!_next|api|.*\\..*).*)'],
        };
        ```
        - `NEXT_LOCALE` cookie: 1-year max-age, same-site Lax — written by language switcher only
        - Visiting `/ar/...` directly does NOT overwrite NEXT_LOCALE cookie
      Depends: T001, T003
      Acceptance:
        - `GET /` redirects to `/ar/` (default locale)
        - `GET /en/` renders English
        - `GET /ar/` renders Arabic
        - After setting `NEXT_LOCALE=en` cookie: `GET /` redirects to `/en/`
        - Missing translation key falls back to the key string (never blank label, never crashes)
      Tests: `pnpm build`; manual check with and without cookie

- [X] T702 [P1] [infra] Create `[locale]` root layout setting `<html dir lang>`
      Files:
        `src/app/[locale]/layout.tsx`
      Implementation:
        ```tsx
        import { NextIntlClientProvider } from 'next-intl';
        import { getMessages } from 'next-intl/server';
        import { notFound } from 'next/navigation';

        const locales = ['ar', 'en'];

        export default async function LocaleLayout({
          children,
          params,
        }: {
          children: React.ReactNode;
          params: { locale: string };
        }) {
          const { locale } = params;
          if (!locales.includes(locale)) notFound();

          const messages = await getMessages();
          const dir = locale === 'ar' ? 'rtl' : 'ltr';

          return (
            <html lang={locale} dir={dir}>
              <body>
                <NextIntlClientProvider messages={messages}>
                  {children}
                </NextIntlClientProvider>
              </body>
            </html>
          );
        }
        ```
        - Load Arabic font (e.g., Noto Sans Arabic) via `next/font/google` for `locale='ar'`
        - Load Latin font (e.g., Geist or Inter) for `locale='en'`
      Depends: T701
      Acceptance:
        - `/ar/...` pages: `<html dir="rtl" lang="ar">`
        - `/en/...` pages: `<html dir="ltr" lang="en">`
        - axe-core: no missing `lang` attribute, no direction mismatch
        - SC-002: at 320px, 768px, 1280px viewports in both locales: no unintended horizontal scroll, clip, or overlap
      Tests: Write and pass `tests/e2e/rtl-layout.test.ts` — HTML attributes, glow position, and viewport layout at 320/768/1280px (SC-002)

---

## Phase 2 — Translation Catalogs

- [X] T703 [P1] [infra] Create Arabic and English message catalog skeletons
      Files:
        `messages/ar.json` — Arabic translations (all 8 namespaces)
        `messages/en.json` — English translations (all 8 namespaces)
      Namespaces (from contracts/i18n.ts):
        - `common`: nav, buttons, labels, cairo-time-label
        - `booking`: slot status, booking reference, deposit
        - `checkout`: instapay, countdown, proof upload labels
        - `admin`: queue, decision labels, rejection reason
        - `cancellation`: policy, deadline, refund/forfeiture notices
        - `notifications`: email subject lines
        - `errors`: form validation, booking action errors
        - `a11y`: screen reader labels, live region announcements
      Key convention: flat namespace prefixed keys, e.g. `{ "common.nav.home": "الرئيسية" }`
      Arabic `booking.deposit` value: `"٢٠٠ ج.م"` (Arabic-Indic numerals)
      English `booking.deposit` value: `"200 EGP"`
      Phone, email, booking reference: Western digits in BOTH locales
      Depends: T701
      Acceptance:
        - Both files parseable as JSON
        - `pnpm run i18n:check` exits 0 (no missing keys)
        - Arabic deposit shows Arabic-Indic numerals; English shows Western
      Tests: `pnpm run i18n:check`

- [X] T704 [P1] [infra] Create CI i18n key parity check script
      Files:
        `scripts/i18n-check.ts`
        `package.json` — add script: `"i18n:check": "ts-node scripts/i18n-check.ts"`
      Implementation:
        ```typescript
        // Load both message files; compare keys recursively
        // Print each missing key with which file is missing it
        // process.exit(1) if any keys are missing in either file
        ```
        - Both files must have identical sets of keys
        - Values don't need to match, only key presence
      Depends: T703
      Acceptance:
        - `pnpm run i18n:check` exits 0 when all keys match
        - `pnpm run i18n:check` exits 1 and prints missing key name when a key is missing
      Tests: `pnpm run i18n:check` (manual + CI integration)

---

## Phase 3 — US3: Cairo Time Display (Constitution Principle III + V)

- [X] T705 [P1] [US3] Implement `formatCairoTime` pure function
      Files:
        `src/lib/i18n/format-cairo-time.ts`
      Implementation:
        ```typescript
        import { DateTime } from 'luxon';
        import type { Locale, CairoTimeFormat, FormatCairoTimeOptions } from '@/types/i18n';

        export function formatCairoTime(utcIso: string, options: FormatCairoTimeOptions): string {
          const dt = DateTime.fromISO(utcIso, { zone: 'utc' }).setZone('Africa/Cairo');
          // locale: 'ar-EG' → Arabic-Indic digits for numbers in Arabic output
          const intlLocale = options.locale === 'ar' ? 'ar-EG' : 'en-US'; // en-US guarantees 12-hour AM/PM (FR-016)

          switch (options.format) {
            case 'date-time':
              return dt.setLocale(intlLocale).toLocaleString(DateTime.DATETIME_HUGE)
                + ' (' + getCairoTimeLabel(options.locale) + ')';
            case 'date-only':
              return dt.setLocale(intlLocale).toLocaleString(DateTime.DATE_HUGE);
            case 'time-only':
              return dt.setLocale(intlLocale).toLocaleString(DateTime.TIME_SIMPLE)
                + ' (' + getCairoTimeLabel(options.locale) + ')';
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

        function getCairoTimeLabel(locale: Locale): string {
          return locale === 'ar' ? 'توقيت القاهرة' : 'Cairo Time';
        }
        ```
        - ALWAYS uses `'Africa/Cairo'` IANA zone — never hardcoded `+2` or `+3`
        - Arabic output: `'ar-EG'` locale → Arabic-Indic digits (٢:٠٠ م)
        - English output: `'en-GB'` locale → Western digits
        - Device timezone does NOT affect output — `setZone('Africa/Cairo')` overrides
      Depends: T001 (luxon installed)
      Acceptance:
        - `'2026-12-05T12:00:00Z'` + `locale:'en'` + `format:'date-time'` → contains "2:00 PM (Cairo Time)"
        - Same input + `locale:'ar'` → contains Arabic text with Arabic-Indic digits + "(توقيت القاهرة)"
        - Device timezone `America/New_York` does NOT change output
        - Overnight slot: `'2026-12-04T22:00:00Z'` → Cairo midnight Dec 5 (not Dec 4)
      Tests: `tests/unit/i18n/format-cairo-time.test.ts`

- [X] T706 [P1] [US3] Write unit tests for `formatCairoTime` (Constitution Principle V — REQUIRED)
      Files:
        `tests/unit/i18n/format-cairo-time.test.ts`
      Test cases (all required — Constitution Principles III + V):
        1. UTC 12:00 → Cairo 2 PM (UTC+2 winter): `en` output = "2:00 PM (Cairo Time)"
        2. UTC 12:00 → Cairo 3 PM (UTC+3 summer/DST): output shifts by 1h
        3. Overnight slot: `2026-12-04T22:00:00Z` → Cairo `2026-12-05T00:00:00+02:00` (midnight Dec 5)
        4. Arabic output: `'ar'` locale → Arabic-Indic digits (not Western)
        5. English output: `'en'` locale → Western digits
        6. Device timezone = `America/New_York`: output unchanged (Cairo time, not NY time)
        7. `format:'date-only'`: no time component in output
        8. `format:'time-only'`: no date component; "(Cairo Time)" appended
        9. `format:'relative-day'` = same Cairo day → "Today" / "اليوم"
        10. `format:'relative-day'` = next Cairo day → "Tomorrow" / "غداً"
        11. `format:'countdown'` with 2h 30m remaining → human-readable duration
        12. `format:'countdown'` with past time → "Expired" / "انتهى"
      Depends: T705
      Acceptance:
        - `pnpm test tests/unit/i18n/format-cairo-time.test.ts` exits 0
        - All 12 cases pass

---

## Phase 4 — US4: LTR Identifier Fields + Digit Normalization

- [X] T707 [P1] [US4] Implement `normalizeDigits` utility
      Files:
        `src/lib/i18n/normalize-digits.ts`
      Implementation:
        ```typescript
        // Replaces Arabic-Indic digits (U+0660–U+0669) with Western (0–9)
        // Safe to call on strings that already contain only Western digits
        export function normalizeDigits(input: string): string {
          return input.replace(/[٠-٩]/g, (d) =>
            String(d.charCodeAt(0) - 0x0660)
          );
        }
        ```
        - Call in form `onSubmit` handlers before sending to Server Actions
        - Applied to: phone number fields, any numeric input field
        - NOT applied to: booking reference display (already Western), email inputs
      Depends: T001
      Acceptance:
        - `normalizeDigits('٠١٢٣٤٥٦٧٨٩')` returns `'0123456789'`
        - `normalizeDigits('01012345678')` returns `'01012345678'` (unchanged)
        - Mixed string: `normalizeDigits('٠١abc')` returns `'01abc'`
      Tests: Write and pass `tests/unit/i18n/normalize-digits.test.ts` covering all 3 acceptance cases above.

- [X] T708 [P1] [US4] Implement `LtrField` component
      Files:
        `src/components/ui/ltr-field.tsx`
      Implementation:
        ```tsx
        interface LtrFieldProps {
          as?: 'input' | 'span' | 'div';
          children: React.ReactNode;
          className?: string;
          [key: string]: unknown; // pass-through props for input
        }

        export function LtrField({ as: Tag = 'div', children, className, ...props }: LtrFieldProps) {
          return (
            <Tag
              dir="ltr"
              className={cn('unicode-isolate', className)}
              style={{ unicodeBidi: 'isolate' }}
              {...props}
            >
              {children}
            </Tag>
          );
        }
        ```
        Applied to: email input, phone input, InstaPay destination input, booking reference display, transfer reference input
        NOT applied to: name input (Arabic names should be RTL)
      Depends: T702
      Acceptance:
        - In Arabic context: email input cursor moves left-to-right
        - `@` and `.` in email appear in correct position
        - Phone number `+201012345678` starts with `+` on the left
        - Booking reference `LK-AB3CD5` reads left-to-right within RTL page
      Tests: Write and pass `tests/e2e/ltr-identifiers.test.ts` covering all 4 acceptance cases above.

---

## Phase 5 — US1: BackgroundGlows Component

- [X] T709 [P1] [US1] Implement `BackgroundGlows` decorative component
      Files:
        `src/components/ui/background-glows.tsx`
      Implementation:
        ```tsx
        // dir="ltr" on this wrapper prevents CSS logical property mirroring.
        // This is the ONLY element in the app allowed to use physical (non-logical) coordinates.
        // All content, layout, and spacing elements MUST use Tailwind logical utilities (ps-*, pe-*, ms-*, me-*).
        export function BackgroundGlows() {
          return (
            <div
              dir="ltr"
              aria-hidden="true"
              className="fixed inset-0 pointer-events-none overflow-hidden"
            >
              {/* Upper-right violet glow — always upper-right regardless of locale */}
              <div className="absolute top-0 right-0 w-96 h-96 bg-violet-500/10 rounded-full blur-3xl" />
              {/* Lower-left rose glow */}
              <div className="absolute bottom-0 left-0 w-72 h-72 bg-rose-500/10 rounded-full blur-3xl" />
            </div>
          );
        }
        ```
        - `aria-hidden="true"` — decorative, no screen reader announcement
        - `dir="ltr"` on wrapper — only exception to Constitution Principle VII
        - Uses physical `right/left` Tailwind utilities (intentional; this is inside a fixed `dir="ltr"` container)
      Depends: T702, (008 CSS tokens for color values)
      Acceptance:
        - In Arabic (`/ar/`): upper-right glow stays in upper-right (not mirrored to upper-left)
        - In English (`/en/`): same visual position
        - `BackgroundGlows` container has `dir="ltr"` attribute in DOM
        - `aria-hidden="true"` present
      Tests: `tests/e2e/rtl-layout.test.ts` — check glow container dir attribute

---

## Phase 6 — US2: Language Switcher

- [X] T710 [P1] [US2] Implement language switcher component
      Files:
        `src/components/ui/language-switcher.tsx`
      Implementation:
        ```tsx
        'use client';
        import { useRouter, usePathname } from 'next/navigation';
        import { useLocale } from 'next-intl';

        export function LanguageSwitcher() {
          const router = useRouter();
          const pathname = usePathname();
          const locale = useLocale();

          function switchLocale(newLocale: 'ar' | 'en') {
            // Replace locale prefix in current path
            const newPath = pathname.replace(/^\/(ar|en)/, `/${newLocale}`);
            // Write NEXT_LOCALE cookie (1-year, same-site Lax)
            document.cookie = `NEXT_LOCALE=${newLocale}; max-age=${60*60*24*365}; path=/; samesite=lax`;
            // Navigate (preserves current path, state, form values)
            router.replace(newPath);
          }

          return (
            <button onClick={() => switchLocale(locale === 'ar' ? 'en' : 'ar')}>
              {locale === 'ar' ? 'English' : 'العربية'}
            </button>
          );
        }
        ```
        - Writes `NEXT_LOCALE` cookie client-side (this is the ONLY place the cookie is written)
        - Direct navigation to `/ar/...` does NOT write cookie (middleware reads URL prefix, not cookie)
        - `router.replace` preserves scroll position and query params
      Depends: T701, T702
      Acceptance:
        - After clicking switcher: navigates to same page in other locale
        - Cookie `NEXT_LOCALE` set with 1-year max-age
        - Visiting `/` again: redirects to the previously chosen locale
        - Form values preserved across language switch (component state via URL, not page reload)
      Tests: Write and pass `tests/e2e/language-switch.test.ts` covering all 4 acceptance cases above.

---

## Phase 7 — Studio Localized Content

- [X] T711 [P2] [infra] Create placeholder studio content files
      Files:
        `src/content/studio/payment-instructions.ar.md` — Arabic InstaPay steps (placeholder)
        `src/content/studio/payment-instructions.en.md` — English InstaPay steps (placeholder)
        `src/content/studio/preparation-guidelines.ar.md`
        `src/content/studio/preparation-guidelines.en.md`
        `src/content/studio/studio-directions.ar.md`
        `src/content/studio/studio-directions.en.md`
        `src/content/studio/cancellation-policy.ar.md`
        `src/content/studio/cancellation-policy.en.md`
      Content: placeholder text indicating studio supplies final content
      Depends: T702
      Acceptance:
        - 8 files created; `pnpm build` exits 0
      Tests: `pnpm build`

---

## Phase 8 — FR-005: Customer Locale at Booking Creation

- [ ] T712 [P1] [FR-005] Wire `customer_locale` into booking creation
      Files:
        `src/app/[locale]/actions/create-booking.ts` (or equivalent booking Server Action from feature 002)
      Note: **Constitution Principle I applies.** This modifies booking logic and MUST be human-authored.
            AI tools may review and suggest; a human developer must author the final implementation.
      Implementation:
        - Read the active locale from next-intl server context (`await getLocale()`) inside the
          `createBooking` Server Action.
        - Pass the resolved locale as `customer_locale` when inserting the booking record.
        - Do not modify any other booking logic, rules, or state transitions.
      Depends: T701, T702
      Acceptance:
        - A booking created on `/ar/` stores `customer_locale = 'ar'` in the database.
        - A booking created on `/en/` stores `customer_locale = 'en'` in the database.
        - Changing language after a booking is created does not alter its stored `customer_locale`.
      Tests: Integration test or manual verification via Supabase table after booking in each locale.

---

## Phase 9 — FR-008: User-Authored Content Bidi Handling

- [ ] T713 [P1] [FR-008] Apply `dir="auto"` to user-authored text display fields
      Files:
        Any component in features 002–005 that displays: customer name, rejection reason,
        cancellation reason, or any other admin/customer-entered free-text value.
      Implementation:
        - Add `dir="auto"` to the wrapper element of each user-authored text display (not `<LtrField>` —
          that is for identifiers only). `dir="auto"` lets the browser detect direction from the first
          strong character, which is correct for Arabic names on English pages and vice versa.
        - Add `className="isolate"` (Tailwind) or `style={{ unicodeBidi: 'isolate' }}` to prevent the
          surrounding page direction from leaking into the displayed value.
        - Do NOT apply automatic translation or character replacement.
      Depends: T702
      Acceptance:
        - An Arabic name ("أحمد علي") displays right-to-left on the English-locale admin page.
        - An English name ("John Smith") displays left-to-right on the Arabic-locale page.
        - A rejection reason typed in Arabic stays fully readable on the Arabic admin decision screen.
        - A rejection reason typed in English stays fully readable on the Arabic admin decision screen.
      Tests: Extend `tests/e2e/rtl-layout.test.ts` with user-authored content direction cases.

---

## Done Criteria for Feature 007

- [X] `pnpm test tests/unit/i18n/format-cairo-time.test.ts` exits 0 (all 12 cases) — Constitution Principle V
- [X] `pnpm test tests/unit/i18n/normalize-digits.test.ts` exits 0
- [X] `pnpm run i18n:check` exits 0 (all keys present in both catalogs)
- [X] `pnpm build` exits 0
- [X] `/ar/` renders `<html dir="rtl" lang="ar">`
- [X] `/en/` renders `<html dir="ltr" lang="en">`
- [X] `formatCairoTime` uses `Africa/Cairo` IANA zone (never hardcoded `+2`/`+3`)
- [X] Device timezone does NOT affect time display
- [X] BackgroundGlows container has `dir="ltr"` (glow stays in same position in AR and EN)
- [X] All content, layout, spacing elements use Tailwind logical utilities (`ps-*`, `pe-*`, `ms-*`, `me-*`) — no `pl-`, `pr-` etc.
- [X] Language switcher writes `NEXT_LOCALE` cookie; state preserved across switch
- [ ] Booking created on `/ar/` stores `customer_locale = 'ar'`; on `/en/` stores `'en'` (T712 — BLOCKED: Constitution Principle I requires human authorship — implement when writing createBooking Server Action in Feature 002)
- [ ] User-authored text fields (name, rejection reason, cancellation reason) display with correct direction in both locales (T713 — DEFERRED: apply when Features 002–005 components are built)
- [ ] 0 horizontal scroll, clip, or overlap at 320px, 768px, 1280px in both locales (SC-002 — verify with Playwright e2e when e2e suite is set up)
