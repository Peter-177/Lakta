# Feature Specification: Visual Design System, 60/30/10 Palette & UI Library

**Feature Branch**: `008-design-system-ui`

**Created**: 2026-11-24

**Status**: Draft

**Input**: User description: "Colors extracted from studio logo, strict 60/30/10 split: neutral dark backgrounds (60%, navy/deep-surface/soft-white/lavender), brand identity violet/purple/magenta (30%, accents/glow/gradients), CTA red (10%, primary action buttons only — not used for error/warning states, which need a separate color). Decorative gradients/glows stay direction-fixed in both RTL and LTR; only content-direction elements (icons, card order) mirror."

---

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Client Experiences Cohesive Cinematic Studio Branding (Priority: P1)

A visitor arrives at the Lakta Media Production website. The visual hierarchy immediately immerses the visitor in a modern, luxury photography studio atmosphere. Neutral dark surfaces (60%) dominate the canvas (deep studio navy `#0A0D14` and rich surface `#121622`), offset by crisp soft-white typography (`#F4F5F7`) and delicate lavender subtitles (`#C4C7D4`). Atmospheric violet/purple/magenta glows and borders (30%) evoke cinematic stage lighting and mirror the studio logo. The primary conversion actions ("Reserve Studio Slot", "Upload Receipt") stand out unmistakably in vibrant CTA Red (10%).

**Why this priority**: Brand credibility, visual prestige, and unambiguous conversion pathways directly impact booking conversion rates for high-end creative studios.

**Independent Test**: Can be tested by running design audit tools and visual regression tests across all breakpoints, verifying color token distribution and WCAG 2.1 AA contrast ratios.

**Acceptance Scenarios**:

1. **Given** the customer views any booking page, **When** inspecting color token distribution, **Then** dark neutral surfaces occupy ~60% of surface area, brand violet/magenta glows occupy ~30%, and CTA red occupies ~10% exclusively for primary interactive buttons.
2. **Given** high-contrast text requirements, **When** soft-white text is rendered on deep-surface backgrounds, **Then** the contrast ratio exceeds 7:1 (exceeding WCAG AAA).

---

### User Story 2 - Distinct Semantic Error & Warning Distinction (Priority: P1)

A customer enters an invalid phone number or submits an expired receipt. The system renders an error message banner. Instead of using the primary CTA Red, the design system employs an independent Semantic Coral/Crimson (`#F43F5E`) or Alert Amber (`#F59E0B`) with distinct warning icons. The customer immediately recognizes the alert as an error without confusing it with a clickable CTA action.

**Why this priority**: Reserving CTA Red strictly for positive forward actions prevents cognitive friction and panic-clicking on destructive or warning states.

**Independent Test**: Can be tested by triggering validation errors and verifying that error badges, input borders, and alert banners use the dedicated semantic error tokens and never use `--color-cta-red`.

**Acceptance Scenarios**:

1. **Given** a form validation error or rejection alert, **When** rendered, **Then** the border, text, and background tint use semantic error tokens (`#F43F5E` / Coral), completely separate from the primary button CTA Red (`#E11D48`).
2. **Given** a pending confirmation state, **When** rendered, **Then** an amber warning token (`#F59E0B`) is utilized for the "Awaiting Review" badge.

---

### User Story 3 - Direction-Fixed Atmospheric Lighting Across RTL and LTR (Priority: P2)

A customer toggles between Arabic and English modes. While text and card layouts dynamically flip between RTL and LTR, the ambient radial purple lighting glow in the top-right corner of the hero section remains strictly anchored to the top-right. The lighting reflects physical studio fixtures and does not jarringly bounce from right to left upon language toggle.

**Why this priority**: Maintains physical lighting realism and aesthetic cohesion in creative media portfolios regardless of text direction.

**Independent Test**: Can be tested by capturing screenshots of the background canvas in both LTR and RTL, verifying that gradient coordinates and radial glow positions are identical.

**Acceptance Scenarios**:

1. **Given** an ambient background glow at `radial-gradient(at 80% 20%, rgba(147, 51, 234, 0.25) 0px, transparent 50%)`, **When** the page direction changes from LTR to RTL, **Then** the radial gradient coordinates remain at `80% 20%`.

---

### Edge Cases

- **Accidental CTA Red Usage in Admin Delete/Reject Buttons**: How are destructive admin actions styled? Destructive actions (e.g. "Reject Proof", "Cancel Booking") use a distinct outlined or muted semantic destructive style (e.g., subtle rose border with text `#F43F5E`), ensuring the vibrant primary solid CTA Red is reserved exclusively for forward progress ("Confirm", "Save", "Book").
- **Dark Mode vs Light Mode**: Lakta Media Production is an intentionally dark-mode-first aesthetic (mimicking darkrooms, viewfinder displays, and cinema monitors). A separate light mode is not supported in v1 to preserve photographic contrast.
- **Mobile Touch Targets**: All interactive slot cards and CTA buttons must satisfy a minimum touch target size of 44x44 pixels.

---

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The design system MUST strictly adhere to the 60/30/10 visual balance rule:
  - **60% Dominant Canvas**: Neutral Dark backgrounds (`#0A0D14` studio navy, `#121622` surface card, `#F4F5F7` soft white text, `#C4C7D4` lavender subtitle text).
  - **30% Brand Atmosphere**: Studio identity violet/purple/magenta (`#7C3AED` violet, `#9333EA` electric purple, `#C026D3` magenta for accents, card borders, and ambient lighting).
  - **10% Primary Action (CTA)**: Dedicated CTA Red (`#E11D48` / `#EF4444` reserved exclusively for primary conversion buttons).
- **FR-002**: CTA Red MUST NOT be used for error, warning, or destructive states; dedicated semantic color tokens MUST be used:
  - Error: Semantic Coral (`#F43F5E`)
  - Warning: Semantic Amber (`#F59E0B`)
  - Success: Semantic Emerald (`#10B981`)
  - Info: Semantic Sky Blue (`#0EA5E9`)
- **FR-003**: The design system MUST be configured via Tailwind CSS v4 CSS-first `@theme` block in `src/app/globals.css` (no `tailwind.config.js`).
- **FR-004**: Decorative lighting, atmospheric glow overlays, and radial backdrops MUST remain direction-fixed across both Arabic (RTL) and English (LTR).
- **FR-005**: The UI component library MUST include the following core components:
  - `SlotPicker`: Interactive 2-hour slot selector with distinct visual states (Available, Selected, Pending, Reserved).
  - `CountdownTimer`: Persistent real-time 12-hour circular/badge countdown widget.
  - `ProofUploader`: Drag-and-drop receipt uploader with image preview, progress indicator, and validation feedback.
  - `StatusBadge`: Localized badge rendering booking state with appropriate semantic colors.
  - `InstaPayCard`: Distinct copyable card displaying studio InstaPay handle, phone number, and QR code asset.
  - `AdminActionModal`: High-contrast modal for receipt inspection and confirm/reject workflows.

---

### Color Token Reference (Tailwind v4 CSS-First)

```css
/* src/app/globals.css */
@import "tailwindcss";

@theme {
  /* 60% Dominant: Dark Neutrals */
  --color-canvas-base: #0A0D14;
  --color-canvas-surface: #121622;
  --color-canvas-surface-elevated: #1A2030;
  --color-text-primary: #F4F5F7;
  --color-text-secondary: #C4C7D4;
  --color-text-muted: #8E94A8;
  --color-border-subtle: #1F2738;

  /* 30% Brand Identity: Violet / Purple / Magenta */
  --color-brand-violet: #7C3AED;
  --color-brand-purple: #9333EA;
  --color-brand-magenta: #C026D3;
  --color-brand-glow: rgba(147, 51, 234, 0.20);
  --color-brand-border: rgba(124, 58, 237, 0.40);

  /* 10% Dedicated Primary Action: CTA Red */
  --color-cta-red: #E11D48;
  --color-cta-red-hover: #BE123C;
  --color-cta-red-active: #9F1239;
  --color-cta-red-glow: rgba(225, 29, 72, 0.35);

  /* Dedicated Semantic Status Palette (Non-CTA) */
  --color-status-error: #F43F5E;
  --color-status-error-bg: rgba(244, 63, 94, 0.12);
  --color-status-warning: #F59E0B;
  --color-status-warning-bg: rgba(245, 158, 11, 0.12);
  --color-status-success: #10B981;
  --color-status-success-bg: rgba(16, 185, 129, 0.12);
  --color-status-info: #0EA5E9;
  --color-status-info-bg: rgba(14, 165, 233, 0.12);
}
```

---

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: 100% of primary action buttons render with `--color-cta-red`; 0% of warning, error, or informational badges use CTA Red.
- **SC-002**: 100% of interactive text elements pass WCAG 2.1 AA minimum contrast (4.5:1 for body, 3:1 for large text).
- **SC-003**: 0% CSS compile issues in Turbopack using Tailwind CSS v4 CSS-first architecture.
- **SC-004**: Touch target sizes for all mobile buttons, slot cards, and inputs measure at least 44x44px.

---

## Assumptions

- The studio brand identity is centered on a cinematic dark photography studio feel; dark mode is the permanent default.
- The studio logo provided the baseline hexadecimal values for violet, purple, magenta, and the red accent button.
