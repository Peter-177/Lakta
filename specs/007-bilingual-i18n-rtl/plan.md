# Implementation Plan: Bilingual Arabic (RTL) & English (LTR) Experience

**Branch**: `007-bilingual-i18n-rtl` | **Date**: 2026-11-25 | **Spec**: `specs/007-bilingual-i18n-rtl/spec.md`

**Builds on**: `001`–`006` (the language rules here apply to all screens defined in those features).

---

## Summary

Wire up next-intl with `/ar/` and `/en/` path prefixes (Arabic default). Set `<html dir lang>`
from the locale param. Apply Tailwind CSS logical property utilities for all layout and spacing.
Wrap decorative glows in a `dir="ltr"` container so they stay direction-fixed. Add
`<LtrField>` for identifier inputs. Implement `formatCairoTime` with luxon. Add Arabic-Indic
digit normalization. Build message catalogs for all 8 namespaces. Add a CI `i18n:check` script.
No DB migration.

---

## Technical Context

**Language/Version**: TypeScript 5.x, Next.js 15 App Router

**Primary Dependencies**:
- next-intl — routing middleware, `useTranslations`, `getTranslations` (server)
- luxon — `Africa/Cairo` UTC→display conversion; already mandated by earlier features
- Tailwind CSS v4 — logical property utilities (`ps-*`, `pe-*`, etc.); `rtl:` variant
- Next.js `next/font/google` — Arabic and Latin typefaces

**New files** (no DB migration):
- `i18n.ts`, `middleware.ts`, `src/app/[locale]/layout.tsx`
- `messages/ar.json`, `messages/en.json`
- `src/lib/i18n/format-cairo-time.ts`, `src/lib/i18n/normalize-digits.ts`
- `src/components/ui/ltr-field.tsx`, `src/components/ui/background-glows.tsx`
- `src/content/studio/*.{ar,en}.md` (studio-provided content; placeholders until studio supplies)
- `scripts/i18n-check.ts` — CI key parity checker

**Testing**: Jest + React Testing Library for component tests. `formatCairoTime` has pure
unit tests (no DOM). Visual layout tests use Playwright with device viewport mocking.

---

## Constitution Check

| Principle | Applies? | Status | Notes |
|---|---|---|---|
| I. Human-Authored Sensitive Logic | Conditional | ⚠️ CONDITIONAL | No booking, payment or cancellation logic modified except FR-005: wiring `customer_locale` into `createBooking` (T712). That change MUST be human-authored per Principle I; AI may review and suggest only. |
| II. Database-Level Data Integrity | No | ✅ N/A | No DB changes. |
| III. UTC Timestamps with Localized Display | Yes | ⚠️ REQUIRED | `formatCairoTime` MUST use `Africa/Cairo` via luxon. Device timezone MUST NOT affect output. Tests must verify this (FR-021). |
| IV. Server-Side Authorization | No | ✅ N/A | No new mutations or privileged data reads. |
| V. Test Coverage for Time and State Logic | Yes | ⚠️ REQUIRED | `formatCairoTime` unit tests: UTC→Cairo for standard, overnight, and DST cases. All must pass before merge (FR-021). |
| VI. Secret Exclusion | No | ✅ N/A | No new secrets. |
| VII. Internationalization | Yes | ✅ REQUIRED | This feature IS Principle VII's implementation. All Tailwind spacing and layout MUST use logical utilities. Decorative elements opt out via `dir="ltr"`. |

**Gate result**: PASS with requirements on Principles III and V.

---

## Project Structure

### Documentation (this feature)

```text
specs/007-bilingual-i18n-rtl/
├── plan.md              # This file
├── research.md          # Phase 0 output (8 decisions)
├── data-model.md        # Phase 1 output
├── quickstart.md        # Phase 1 output (10 scenarios)
├── contracts/
│   └── i18n.ts          # Locale types, FormatCairoTimeOptions, message catalog shapes
└── tasks.md             # Phase 2 output (/speckit-tasks — NOT created here)
```

### Source Code (new for this feature)

```text
i18n.ts                                 # next-intl locale config
middleware.ts                           # next-intl routing middleware
messages/
├── ar.json                             # Arabic message catalog
└── en.json                             # English message catalog
scripts/
└── i18n-check.ts                       # CI: fail if any key missing in either catalog
src/
├── app/[locale]/
│   └── layout.tsx                      # Sets <html dir lang>; loads locale font
├── lib/i18n/
│   ├── format-cairo-time.ts            # Pure: UTC ISO → Cairo display string
│   └── normalize-digits.ts            # Pure: Arabic-Indic → Western digits
├── components/ui/
│   ├── ltr-field.tsx                   # dir="ltr" wrapper for identifier inputs
│   └── background-glows.tsx           # Decorative glows; dir="ltr" container
└── content/studio/
    ├── payment-instructions.ar.md
    ├── payment-instructions.en.md
    ├── preparation-guidelines.ar.md
    ├── preparation-guidelines.en.md
    ├── studio-directions.ar.md
    ├── studio-directions.en.md
    ├── cancellation-policy.ar.md
    └── cancellation-policy.en.md      # Placeholders; studio supplies final content

tests/
├── unit/i18n/
│   ├── format-cairo-time.test.ts      # UTC→Cairo, overnight, DST, AR/EN numerals (Principle V)
│   └── normalize-digits.test.ts       # Arabic-Indic conversion
└── e2e/
    ├── rtl-layout.test.ts             # HTML attributes, chevron rotation, glow position
    ├── language-switch.test.ts        # State preservation across locale nav
    └── ltr-identifiers.test.ts        # Identifier field order in Arabic
```

---

## Complexity Tracking

**Decision 2 (decorative glow `dir="ltr"` opt-out)**: The glow wrapper uses `dir="ltr"` to
prevent logical CSS properties from mirroring the glow's physical position. This is a
conscious and narrow exception to Principle VII's logical-property rule — it applies only to
purely decorative, non-content elements. Any layout, spacing or content element MUST still use
logical utilities.

No other constitution deviations.

---

## Phase 0 Artifacts

- [research.md](./research.md) — 8 decisions; no NEEDS CLARIFICATION remaining.

**Key resolved decisions**:
1. next-intl path-prefix routing (`/ar/`, `/en/`); cookie for persistence
2. Tailwind v4 logical utilities everywhere; `dir="ltr"` on `BackgroundGlows` for decorative elements
3. luxon `Africa/Cairo` for all time display; "Cairo Time" label from translation key
4. `dir="ltr"` on identifier inputs via `<LtrField>` component
5. `normalizeDigits` utility: Arabic-Indic → Western before form submission
6. Language switcher: `useRouter().replace` + `NEXT_LOCALE` cookie
7. next/font/google for Arabic typeface; Geist/Inter for English
8. CI `i18n:check` script; next-intl `onMissingTranslation: 'fallback'` in production

---

## Phase 1 Artifacts

- [data-model.md](./data-model.md) — Cookie-based Language Preference; message catalog namespace map; studio localized content files; `formatCairoTime` utility interface; `LtrField` and `BackgroundGlows` components; validation rules
- [contracts/i18n.ts](./contracts/i18n.ts) — `Locale`, `LocaleDirection`, `CairoTimeFormat`, `FormatCairoTimeOptions`, message catalog namespace interfaces for all 8 namespaces
- [quickstart.md](./quickstart.md) — 10 validation scenarios covering SC-001–SC-007

---

## Next Step

Run `/speckit-tasks` to generate `tasks.md` with the full implementation task breakdown.
