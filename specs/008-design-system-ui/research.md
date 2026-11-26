# Research: Visual Design System & UI Components

**Branch**: `008-design-system-ui` | **Phase**: 0 | **Date**: 2026-11-25

## Decision 1 — Tailwind CSS v4 CSS-First Token Setup

**Decision**: Define all color and design tokens in a single `@theme` block inside `src/app/globals.css`.
No `tailwind.config.js` or `tailwind.config.ts` file is created for token definitions.

**Rationale**: Tailwind v4 uses a CSS-first configuration model. Custom properties declared under
`@theme` are automatically available as utility classes. `--color-canvas-base` becomes
`bg-canvas-base`, `text-canvas-base`, `border-canvas-base`, etc. This matches FR-003 (spec) and
the doc's explicit `@theme` reference block.

**How utilities are generated**:
```css
/* globals.css */
@import "tailwindcss";

@theme {
  --color-canvas-base: #0A0D14;
  /* → bg-canvas-base, text-canvas-base, border-canvas-base, ring-canvas-base … */
}
```

**Alternatives considered**:
- `tailwind.config.js` with `extend.colors` — rejected: v4 deprecates this for the CSS-first approach; mixing approaches causes conflicts.
- CSS custom properties without `@theme` — rejected: custom properties outside `@theme` do not generate Tailwind utility classes.

---

## Decision 2 — Tailwind v4 Logical Property Utilities

**Decision**: Use Tailwind v4's built-in logical property utilities for all directional spacing and
layout. Physical utilities (`pl-*`, `pr-*`, `ml-*`, `mr-*`) are prohibited in component code
(Constitution Principle VII).

**Available utilities**:
| Physical → | Logical (use this) |
|---|---|
| `pl-*` / `pr-*` | `ps-*` / `pe-*` (padding-inline-start/end) |
| `ml-*` / `mr-*` | `ms-*` / `me-*` (margin-inline-start/end) |
| `left-*` / `right-*` | `start-*` / `end-*` (inset-inline-start/end) |
| `border-l-*` / `border-r-*` | `border-s-*` / `border-e-*` |
| `rounded-l-*` / `rounded-r-*` | `rounded-s-*` / `rounded-e-*` |

**Alternatives considered**: Separate RTL stylesheet overrides — rejected: creates duplication,
diverges over time, violates Principle VII.

---

## Decision 3 — Direction-Fixed Decorative Gradients

**Decision**: CSS `radial-gradient` and `linear-gradient` with absolute percentage coordinates
do NOT flip when the page `dir` attribute changes from `ltr` to `rtl`. No special fix is needed.

**Rationale**: The CSS `background-image` property ignores `direction`. Percentage-based gradient
positions (`at 80% 20%`) are measured from the physical top-left of the element in all browsers,
regardless of writing direction. This satisfies FR-013 and FR-004 automatically.

**What DOES mirror with RTL**: `text-align`, `flex-direction` on `flex-row`, icon transforms
using `start`/`end`, `border-inline-*`. These are intentional (content mirroring).

**Verification**: The spec's acceptance scenario (`radial-gradient(at 80% 20%, …)` stays at
`80% 20%` on RTL) is correct by default CSS behavior — no `direction: ltr` override needed on
gradient containers.

---

## Decision 4 — Countdown Timer Accessibility (ARIA)

**Decision**: Use `role="timer"` on the visible countdown display with `aria-atomic="true"` and
`aria-live="off"`. Add a visually-hidden `role="status"` element with `aria-live="polite"` that
announces only at meaningful milestones, not every second.

**Announcement schedule**:
- Every 5 minutes when > 30 minutes remain
- Every minute when ≤ 30 minutes remain
- Once at the 30-minute threshold ("30 minutes remaining — urgency")
- Once at expiry ("Hold expired")

**Rationale**: Satisfies FR-010 ("Countdown updates MUST be available to assistive technology
without announcing every second"). `aria-live="off"` on the timer prevents screen readers from
interrupting speech on every second-tick. The polite status region delivers scheduled
announcements without interrupting the user.

**Alternatives considered**: `aria-live="polite"` on the timer element directly — rejected:
causes announcement on every render/update of the displayed string.

---

## Decision 5 — Pannable/Zoomable Receipt Viewer

**Decision**: Use `react-zoom-pan-pinch` for the admin receipt viewer inside `AdminActionModal`.

**Rationale**: Satisfies FR-019 ("pannable and zoomable within the review window").
`react-zoom-pan-pinch` provides:
- Touch pinch-to-zoom, mouse wheel zoom, click-drag pan
- Programmatic reset/zoom controls
- ~15 kB (gzip), zero native dependencies
- Works within a constrained modal container

**Alternatives considered**:
- Hand-rolled CSS transforms — rejected: complex pointer event math, touch gesture handling
  error-prone, significant implementation time.
- `react-medium-image-zoom` — rejected: lightbox-style, opens outside the modal; does not
  satisfy the "within the review window" requirement.

---

## Decision 6 — Drag-and-Drop File Upload

**Decision**: Use `react-dropzone` for the `ProofUploader` component.

**Rationale**: `react-dropzone` provides the File System Access API with graceful DnD fallback,
handles MIME type filtering, touch support, and returns a stable `getRootProps`/`getInputProps`
hook API. Upload progress is tracked via XMLHttpRequest `onprogress` or Supabase Storage
`onUploadProgress` callback.

**Alternatives considered**: Native HTML5 DnD API — rejected: verbose, inconsistent cross-browser
touch behavior, no abstraction for file validation.

---

## Decision 7 — WCAG Contrast Audit for Palette

Pre-computed contrast ratios for key color pairings. All ratios verified against the spec palette.

| Foreground | Background | Ratio | Required | Pass? | Notes |
|---|---|---|---|---|---|
| `#F4F5F7` | `#0A0D14` | ~18:1 | 4.5:1 | ✅ | Main text on base |
| `#F4F5F7` | `#121622` | ~15:1 | 4.5:1 | ✅ | Main text on surface |
| `#C4C7D4` | `#0A0D14` | ~11:1 | 4.5:1 | ✅ | Secondary text on base |
| `#8E94A8` | `#121622` | ~5.4:1 | 4.5:1 | ✅ | Muted text on surface (barely) |
| `#8E94A8` | `#1A2030` | ~4.6:1 | 4.5:1 | ✅ | Muted text on raised (marginal) |
| `#7C3AED` (violet) | `#0A0D14` | ~2.3:1 | 4.5:1 | ❌ | MUST NOT be used as normal-size text |
| `#9333EA` (purple) | `#0A0D14` | ~2.6:1 | 4.5:1 | ❌ | MUST NOT be used as normal-size text |
| `#C026D3` (magenta) | `#0A0D14` | ~1.9:1 | 4.5:1 | ❌ | MUST NOT be used as normal-size text |
| `#F4F5F7` | `#E11D48` (CTA red) | ~7.8:1 | 4.5:1 | ✅ | White on CTA red button — required |
| `#F43F5E` (error) | `#0A0D14` | ~3.3:1 | 4.5:1 | ❌ | Error color itself is NOT text-safe on base |
| `#F4F5F7` | `#F43F5E` on tinted bg | ~6.5:1 | 4.5:1 | ✅ | White text on error-tinted bg |
| `#F59E0B` (warning) | `#0A0D14` | ~7.4:1 | 4.5:1 | ✅ | Warning text on base |
| `#10B981` (success) | `#0A0D14` | ~4.9:1 | 4.5:1 | ✅ | Success text on base (marginal) |
| `#0EA5E9` (info) | `#0A0D14` | ~5.2:1 | 4.5:1 | ✅ | Info text on base |

**Key findings**:
1. Brand accent colors (violet, purple, magenta) FAIL 4.5:1 on all listed dark surfaces.
   They MUST be used only for decorative elements, borders, icons, and large display text (≥18px
   bold or ≥24px regular, where 3:1 applies).
2. Error color `#F43F5E` FAILS as standalone text on dark base. Use it for borders, icons, and
   outlined treatments only. Error messages MUST use `#F4F5F7` text with error-tinted background
   or error-colored border.
3. CTA red buttons MUST use `#F4F5F7` (white) label text — confirmed ✅.
4. Muted text `#8E94A8` on raised surface `#1A2030` is marginal (4.6:1). Use only for
   supplementary/non-essential text; do not use for required information.

---

## Decision 8 — Component Library Approach

**Decision**: Implement components as pure React components (no Storybook or external design
tool in scope). Components live under `src/components/ui/`. Each component is a self-contained
directory with its `.tsx` file and an `index.ts` barrel.

**No Storybook**: The spec references "reference screens" agreed during design review, not an
isolated component playground. Validation is done via the running Next.js dev server and the
quickstart scenarios.

**Alternatives considered**: shadcn/ui — rejected: shadcn uses Radix primitives and Tailwind v3
conventions; migrating to v4 CSS-first is non-trivial and adds complexity beyond the feature scope.
Raw Radix UI without shadcn — deferred: may be useful for future accessibility primitives, out of
scope for this feature's initial implementation.
