# Quickstart Validation Guide: Bilingual Arabic (RTL) & English (LTR) Experience

**Branch**: `007-bilingual-i18n-rtl` | **Phase**: 1 | **Date**: 2026-11-25

No DB migration needed for this feature (customer_locale was added in 006). Run all prior migrations.

---

## Prerequisites

```bash
pnpm install
supabase start
pnpm run db:migrate    # all migrations through 006
pnpm run db:seed
pnpm run build         # must exit 0
pnpm run i18n:check    # fails if any key is missing in ar.json or en.json
pnpm run dev
```

---

## Scenario 1 — Arabic Default and Root HTML Attributes (US1 scenario 1–2, FR-001–FR-002, FR-010)

```bash
pnpm run test -- --testPathPattern=rtl-html-attributes
```

1. Load `http://localhost:3000/` with no cookie.
   Expected: 302 redirect to `/ar/`.
2. Load `/ar/` and inspect the DOM.
   Expected: `<html dir="rtl" lang="ar">`.
3. Load `/en/` and inspect.
   Expected: `<html dir="ltr" lang="en">`.

**Screen reader accessibility** (FR-010): Automated accessibility check (`axe-core`) confirms
no missing `lang` attribute and no direction mismatch between `lang` and `dir`.

---

## Scenario 2 — Slot Times in Cairo Zone (US3, FR-015–FR-016, SC-003)

```bash
pnpm run test -- --testPathPattern=cairo-time-display
```

1. Create a slot with `slot_start_utc = '2026-12-05T12:00:00Z'` (2 PM Cairo, UTC+2).
2. Render the booking page in English with device timezone mocked to `'America/New_York'`.
   Expected: displays `"Saturday, 5 December 2026 at 2:00 PM (Cairo Time)"`.
3. Render in Arabic.
   Expected: displays `"السبت، ٥ ديسمبر ٢٠٢٦ الساعة ٢:٠٠ م (توقيت القاهرة)"`.
4. Change device timezone to `'Asia/Dubai'` (UTC+4).
   Expected: same Cairo display (UTC+2), unchanged.

**Overnight slot** (US3 scenario 2):
```bash
pnpm run test -- --testPathPattern=overnight-slot-cairo
```
Slot `slot_start_utc = '2026-12-04T22:00:00Z'` → Cairo: Saturday Dec 5 at 00:00 (midnight).
Operating day = Saturday Dec 5 in Cairo.

**During daylight saving** (US3 scenario 3):
```bash
pnpm run test -- --testPathPattern=cairo-dst
```
Confirm that Cairo UTC offset is correctly applied for dates when Egypt was on DST (historical).
luxon's IANA zone `Africa/Cairo` handles this automatically.

---

## Scenario 3 — Language Switch Preserves State (US2, FR-004, SC-004)

1. Open `/ar/` and select a slot date.
2. Navigate to `/en/` via the language switcher.
   Expected: selected date still highlighted.
3. Enter a name in the checkout form, then switch language.
   Expected: entered name still present.
4. Start a proof upload, switch language.
   Expected: selected file still shown; upload not restarted.
5. Switch language again (EN → AR).
   Expected: same preservation.

Verify 0 page errors (console) and 0 lost form values across all switches.

```bash
pnpm run test -- --testPathPattern=language-switch-state
```

---

## Scenario 4 — Language Switcher Persistence (US2 scenario 5, FR-003)

1. Visit `/ar/` with no cookie.
2. Click "English" in the navigation.
   Expected: navigates to `/en/`; `NEXT_LOCALE=en` cookie set.
3. Close and reopen the browser (simulate by clearing session storage only, keeping cookies).
4. Load `/`.
   Expected: redirects to `/en/` (cookie remembered).
5. Visit `/ar/some-page` directly (language-specific link).
   Expected: page renders in Arabic; `NEXT_LOCALE` cookie NOT overwritten.

---

## Scenario 5 — Directional Mirroring vs Fixed Decoration (US1 scenario 4, FR-011–FR-012, SC-006)

**Manual visual check** (automated screenshot diff recommended):

1. Load a booking card in `/en/`.
   - Forward chevron points RIGHT.
   - Back arrow points LEFT.
   - Decorative glow: upper-right position.
   - Studio logo: original orientation.

2. Load the same card in `/ar/`.
   - Forward chevron points LEFT (RTL mirror: `rtl:rotate-180`).
   - Back arrow points RIGHT.
   - Decorative glow: upper-RIGHT position (unchanged — same screen position).
   - Studio logo: unchanged.

```bash
pnpm run test -- --testPathPattern=direction-mirroring
```
Automated test: check that `BackgroundGlows` container has `dir="ltr"` attribute; check that
chevron icon has `rtl:rotate-180` class.

---

## Scenario 6 — LTR Identifier Fields in Arabic Context (US4, FR-014, SC-005)

```bash
pnpm run test -- --testPathPattern=ltr-identifier-fields
```

In `/ar/`:
1. Type an email address in the email input.
   Expected: cursor moves left to right; `@` and `.` are in the correct place.
2. Type `+201012345678` in the phone input.
   Expected: `+` stays at the left; digits follow in order.
3. View a displayed booking reference `LK-AB3CD5`.
   Expected: characters are in that exact order, left to right, within the RTL page.
4. Copy the booking reference.
   Expected: clipboard contains `LK-AB3CD5` (not reversed).

---

## Scenario 7 — Arabic-Indic Numeral Normalization (US4 scenario 2, FR-019)

```bash
pnpm run test -- --testPathPattern=arabic-indic-digits
```

1. Enter `٠١٠١٢٣٤٥٦٧٨` in the phone field (Arabic-Indic: 01012345678).
2. Submit the form.
   Expected: validated and stored as `01012345678` (Western digits); form accepts the input.

3. Enter `٢٠٠` in a numeric amount field.
   Expected: treated the same as `200`.

---

## Scenario 8 — Deposit Amount Numeral Format (FR-018)

```bash
pnpm run test -- --testPathPattern=deposit-numeral-format
```

| Locale | Expected display |
|---|---|
| `'ar'` | `٢٠٠ ج.م` |
| `'en'` | `200 EGP` |

Phone numbers, booking references, InstaPay handles: Western digits in both locales.

---

## Scenario 9 — Missing Translation Catch (FR-009, SC-001)

```bash
pnpm run i18n:check
# Expected: exits 0 (all keys present in both catalogs)
```

**Simulate a missing key**: remove one key from `messages/en.json` temporarily.
```bash
pnpm run i18n:check
# Expected: exits 1 with the missing key name printed
```

**Runtime fallback**: with `onMissingTranslation: 'fallback'` in production config, a missing
English key displays the Arabic text, not a blank label or key string.

---

## Scenario 10 — Layout Responsiveness (FR-020, SC-002)

```bash
pnpm run test -- --testPathPattern=rtl-layout-responsive
```

At 320px, 375px, 768px, 1024px, 1280px viewport widths, in both Arabic and English:
- 0 horizontal scroll beyond the viewport width
- 0 clipped text
- 0 overlapping elements

Also check: text with longer Arabic strings does not overflow card boundaries.

---

## Done When

- [ ] Scenarios 1–10 pass
- [ ] `pnpm run test` exits 0 for all 007-related test files
- [ ] `pnpm run build` exits 0
- [ ] `pnpm run i18n:check` exits 0 (SC-001)
- [ ] 100% displayed times are Cairo time regardless of device timezone (SC-003)
- [ ] 0 state lost on language switch (SC-004)
- [ ] 0 identifiers reversed in Arabic (SC-005)
- [ ] All decorative glows stay fixed; all directional arrows mirror (SC-006)
- [ ] 0 horizontal scroll at any tested viewport width in either language (SC-002)
