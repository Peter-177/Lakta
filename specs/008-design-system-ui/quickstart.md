# Quickstart Validation Guide: Visual Design System & UI Components

**Branch**: `008-design-system-ui` | **Phase**: 1 | **Date**: 2026-11-25

This guide describes how to verify that the design system and six core components are working
correctly end-to-end. It is not an implementation guide — implementation details are in
`tasks.md` (created by `/speckit-tasks`).

---

## Prerequisites

- Node.js 20+ and pnpm installed
- Supabase project configured (`.env.local` with Supabase URL and anon key)
- Clerk account configured (`.env.local` with Clerk publishable and secret keys)
- Project builds without TypeScript errors

```bash
pnpm install
pnpm run build   # must exit 0 — no TS errors, no Tailwind compile errors
```

---

## Scenario 1 — Color Tokens Load Without Build Errors (SC-003)

**Purpose**: Verify Tailwind v4 CSS-first `@theme` compiles cleanly under Turbopack.

```bash
pnpm run dev
# Expected: server starts, no "Unknown at rule @theme" or CSS parse errors in terminal
```

Open the browser dev tools Console and Network tabs. Confirm:
- No CSS errors in the console
- `globals.css` is served and contains `--color-canvas-base: #0A0D14`

---

## Scenario 2 — Color Balance on Reference Screens (SC-001, FR-003)

**Purpose**: Verify dark neutrals ≥ 60%, brand accents ≤ 30%, action red ≤ 10%.

1. Open each agreed reference screen (phone/tablet/desktop — see data-model.md Entity 4).
2. Use a color-picker browser extension or screenshot + eyedropper to spot-check surface areas.
3. Verify: no primary action button is absent from a screen with a forward action.
4. Verify: no error, warning, status, or destructive action uses `#E11D48` (CTA red).

---

## Scenario 3 — Contrast Check (SC-003, FR-008, FR-009)

**Purpose**: Verify WCAG 2.1 AA contrast across all text and control states.

Use the [axe DevTools browser extension](https://www.deque.com/axe/) or the Lighthouse
accessibility audit.

1. Navigate to each reference screen.
2. Run axe audit: DevTools → axe → Scan.
3. Expected: 0 color-contrast violations.

Key pairs to check manually (see research.md Decision 7 for pre-computed ratios):
- Muted text (`#8E94A8`) on raised surface (`#1A2030`) — marginal at 4.6:1; confirm in browser.
- Error treatment text on status-error-bg — must use `#F4F5F7`, not `#F43F5E` as the text color.
- Brand accent colors on dark surfaces — must NOT appear as normal-size body text.

---

## Scenario 4 — SlotPicker States (SC-005, FR-014)

```
Navigate to: /booking (or the slot selection step)
```

Verify each state is visually and verbally distinct:

| State | Action | Expected |
|---|---|---|
| Available | View slot | Selectable; active/hover style visible |
| Selected | Click available slot | CTA red accent treatment; deselectable |
| Pending | View pending slot | Non-interactive; "Pending" label/icon present |
| Reserved | View reserved slot | Non-interactive; "Reserved" label/icon present |
| Loading | Refresh slots | Skeleton visible |

Keyboard test: Tab to a slot, press Space/Enter to select. Focus ring visible at all times.
Screen reader test (NVDA/VoiceOver): slot status announced when focused.

---

## Scenario 5 — CountdownTimer (SC-005, FR-015)

```
Navigate to: /booking/[id]/payment (active hold)
```

1. Confirm the countdown is visible during checkout and updates every second.
2. Set system clock forward (or mock `Date.now` in dev) to trigger the ≤ 30 min urgency state.
   - Expected: urgency treatment appears; not color-only (text or icon change also present).
3. Let the hold expire.
   - Expected: expired state shown; screen reader announces "Hold expired" once (check NVDA
     Speech Viewer or VoiceOver log — only one announcement, not every second).

---

## Scenario 6 — ProofUploader (SC-005, FR-016)

```
Navigate to: /booking/[id]/upload
```

**Browse flow**:
1. Click "Choose file" — file dialog opens.
2. Select a valid JPEG/PNG under the size limit.
3. Preview appears. Submit.
4. Progress indicator visible. On success: success state shown.

**Drag-and-drop flow**:
1. Drag a file over the drop zone — dragover state visible.
2. Drop the file — preview shown.

**Error flows**:
- Select a file exceeding the size limit → invalid state + error message, no upload attempted.
- Select an unsupported file type → invalid state + error message.
- Simulate upload failure (disconnect network or mock error) → error state + retry button.

**Accessibility**: Confirm that success and error states are announced by screen reader.

---

## Scenario 7 — StatusBadge (SC-005, FR-017)

```
Navigate to: /bookings (booking list)
```

Verify each booking status renders its correct treatment:

| Status | Expected treatment | Color |
|---|---|---|
| Awaiting payment | Information | blue tint |
| Proof uploaded | Warning | amber tint |
| Confirmed | Success | green tint |
| Expired | Neutral | muted |
| Cancelled refundable | Information | blue tint |
| Cancelled forfeited | Error | red-outlined tint |

Color-blind check: cover the screen colors (or use a color-blindness simulator extension).
Each status must still be distinguishable by its text label and/or icon alone.

---

## Scenario 8 — InstaPayCard (SC-005, FR-018)

```
Navigate to: /booking/[id]/payment
```

1. Copy "Handle" value → clipboard contains the handle; success feedback shown.
2. Copy "Phone" value → clipboard contains the phone; success feedback shown.
3. Deny clipboard permission in browser → copy-error state shown with accessible announcement.
4. QR code renders clearly on a high-contrast background. Test by printing or scanning with a phone.
5. If QR image URL is broken: fallback renders; payment details remain readable and copyable.

---

## Scenario 9 — AdminActionModal (SC-005, FR-019)

```
Navigate to: /admin/bookings → open a proof_uploaded booking
```

1. Modal opens with receipt image loaded.
2. Pan the receipt image (click-drag) — image pans within the modal.
3. Zoom in (scroll wheel or pinch) — image zooms; does not overflow the modal.
4. Keyboard: Tab through modal — focus stays within modal (focus trap active).
5. Press Confirm → confirming state; both buttons disabled; action completes.
6. Press Escape or X → modal closes; focus returns to the trigger button.
7. Reject flow: click Reject → reason input appears → submit → rejecting state → closes.
8. Verify that Confirm uses the CTA red (primary) treatment and Reject uses outlined destructive
   treatment (error red border, transparent fill) per FR-006.

---

## Scenario 10 — Direction Mirroring (SC-007, FR-013, US4)

```
Toggle language: Arabic → English and back
```

1. Layout, text alignment, and directional icons mirror correctly.
2. Take screenshots in both directions and overlay them.
   - Decorative glows and gradients MUST remain at the same absolute positions.
   - Card order and icons MUST mirror.
3. Check that all spacing uses logical CSS properties (no `pl-*`/`pr-*` visible in computed
   styles for any component in this feature).

---

## Scenario 11 — Responsive and Reduced Motion (SC-006, FR-012)

```
DevTools → Responsive mode → set width to 320px
```

1. All six components render without horizontal scrolling or clipped controls.
2. Set text zoom to 200% (browser zoom or `font-size: 200%` on `html`) — content remains usable.

```
DevTools → Rendering → Emulate CSS media feature: prefers-reduced-motion=reduce
```

3. Countdown timer: seconds still update (functional), but no spinning/pulsing animation.
4. ProofUploader: progress bar updates without transition animation.
5. Modal open/close: no fade/slide animation.

---

## Scenario 12 — Touch Targets (SC-004, FR-011)

```
DevTools → Toggle device toolbar → iPhone 12 (375×812)
```

For each interactive element (slot cards, buttons, copy actions, language toggle, modal close):
1. Inspect computed height and width in DevTools.
2. Expected: both ≥ 44px.

---

## Done When

- [ ] All 12 scenarios pass on the minimum 18 reference screens
- [ ] Axe audit shows 0 color-contrast violations
- [ ] TypeScript build exits 0 (no type errors in component contracts)
- [ ] Decorative gradients verified static across direction change (Scenario 10, step 2)
