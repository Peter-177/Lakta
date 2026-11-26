# Tasks: 008 — Visual Design System & UI Components

**Branch**: `008-design-system-ui` | **Wave**: 1 (no DB deps; run in parallel with 007)
**Spec**: `specs/008-design-system-ui/spec.md`
**Key contracts**: `specs/008-design-system-ui/contracts/components.ts`, `contracts/color-tokens.ts`

---

## Wave Note

Feature 008 runs in Wave 1 alongside 007. CSS tokens and components MUST be ready before any page from features 001–006 is built.

---

## Phase 1 — CSS Token Foundation (Tailwind v4)

- [X] T801 [P1] [infra] Install additional UI dependencies
      Files:
        `package.json` — add: `react-dropzone`, `react-zoom-pan-pinch`
      Depends: T001
      Acceptance:
        - `pnpm install` exits 0
        - Both packages importable in TypeScript
      Tests: `pnpm build`

- [X] T802 [P1] [US1] Write Tailwind v4 `@theme` block with all color and spacing tokens
      Files:
        `src/app/globals.css`
      Implementation (complete — do NOT use `tailwind.config.js` for token definitions):
        ```css
        @import "tailwindcss";

        @theme {
          /* === 60% — Background (deep space) === */
          --color-bg-base: #0A0D14;
          --color-bg-elevated: #111520;
          --color-bg-overlay: #1A1F2E;
          --color-bg-subtle: #0D1017;

          /* === 30% — Neutral (supporting) === */
          --color-neutral-900: #1E2333;
          --color-neutral-800: #2A3045;
          --color-neutral-700: #3D4663;
          --color-neutral-600: #515A7A;
          --color-neutral-500: #6B7698;
          --color-neutral-400: #8A93B0;
          --color-neutral-300: #A8B0C8;
          --color-neutral-200: #C5CBDC;
          --color-neutral-100: #E2E5EF;
          --color-neutral-50:  #F0F2F7;

          /* === 10% — Brand Accent === */
          --color-accent-violet:  #7C3AED;  /* primary CTA */
          --color-accent-purple:  #6D28D9;  /* hover / pressed state */
          --color-accent-magenta: #E11D48;  /* destructive / urgent */
          --color-accent-indigo:  #4F46E5;  /* secondary accent */
          --color-accent-rose:    #F43F5E;  /* warning tint */

          /* === Semantic === */
          --color-success:  #10B981;
          --color-warning:  #F59E0B;
          --color-error:    #EF4444;
          --color-info:     #3B82F6;

          /* === Text === */
          --color-text-primary:   #F0F2F7;  /* passes WCAG AA on bg-base */
          --color-text-secondary: #A8B0C8;
          --color-text-muted:     #6B7698;
          --color-text-disabled:  #3D4663;
          --color-text-inverse:   #0A0D14;

          /* === Border === */
          --color-border-default: #2A3045;
          --color-border-subtle:  #1E2333;
          --color-border-strong:  #3D4663;
          --color-border-accent:  #7C3AED;

          /* === Spacing === */
          --spacing-xs:   0.25rem;
          --spacing-sm:   0.5rem;
          --spacing-md:   1rem;
          --spacing-lg:   1.5rem;
          --spacing-xl:   2rem;
          --spacing-2xl:  3rem;

          /* === Border radius === */
          --radius-sm:  0.25rem;
          --radius-md:  0.5rem;
          --radius-lg:  0.75rem;
          --radius-xl:  1rem;
          --radius-full: 9999px;
        }

        /* Base styles */
        body {
          background-color: var(--color-bg-base);
          color: var(--color-text-primary);
          font-family: var(--font-arabic), var(--font-latin), system-ui, sans-serif;
        }
        ```
        WCAG note: accent colors (violet, purple, magenta) MUST NOT be used as text at < 18px bold or < 24px regular. They are for large headings, icons, and UI chrome only.
      Depends: T001, T801
      Acceptance:
        - `pnpm build` exits 0
        - Tailwind classes `bg-bg-base`, `text-text-primary`, `border-border-default` etc. generated and usable
        - NO `tailwind.config.js` with color token definitions
        - Dark theme applied globally
      Tests: `pnpm build`

- [X] T803 [P1] [US1] Create color token constants for JS contexts
      Files:
        `src/lib/design-system/tokens.ts`
      Implementation:
        ```typescript
        // Mirror of @theme values for use in JS contexts (e.g., recharts, canvas)
        export const COLOR_TOKENS = {
          bgBase:         '#0A0D14',
          bgElevated:     '#111520',
          accentViolet:   '#7C3AED',
          accentMagenta:  '#E11D48',
          textPrimary:    '#F0F2F7',
          textSecondary:  '#A8B0C8',
          success:        '#10B981',
          warning:        '#F59E0B',
          error:          '#EF4444',
        } as const;

        export type ColorToken = keyof typeof COLOR_TOKENS;
        ```
      Depends: T802
      Acceptance:
        - Importable in TypeScript
        - Values match `@theme` block exactly
      Tests: `pnpm build`

---

## Phase 2 — US3: Core UI Components

All components in this phase:
- Use Tailwind CSS v4 CSS-first tokens from `globals.css`
- Use logical CSS property utilities (`ps-*`, `pe-*`, `ms-*`, `me-*`) — NEVER `pl-`, `pr-` etc.
- Accept i18n strings as props (call `useTranslations` in the parent, not inside components)
- Are server-compatible (no `'use client'` unless state/effects required)
- Include unit tests (Constitution Principle V for CountdownTimer and ProofUploader)

### Component: SlotPicker

- [X] T804 [P1] [US3] Implement SlotPicker component
      Files:
        `src/components/ui/slot-picker/SlotPicker.tsx`
        `src/components/ui/slot-picker/index.ts`
      Props (from contracts/components.ts):
        ```typescript
        interface SlotPickerProps {
          slots: SlotWindow[];           // from 001 getAvailability
          selectedSlotUtc: string | null;
          onSelectSlot: (slotUtc: string) => void;
          locale: 'ar' | 'en';
          isLoading?: boolean;
        }
        ```
      Behavior:
        - Grid of 10 slots per operating day
        - Available slots: clickable, highlighted on selection
        - Reserved slots: visually muted, `aria-disabled="true"`, `cursor-not-allowed`
        - Past slots: visually muted, `aria-disabled="true"`
        - Selected slot: ring outline using `--color-accent-violet`
        - Slot labels: use `formatCairoTime` with `format:'time-only'` and provided locale
        - Mobile-first grid: 2 columns on mobile, 5 on desktop
        - Use logical margins/padding only
      Depends: T802, (007 formatCairoTime — import directly)
      Acceptance:
        - Reserved/past slots cannot be selected
        - Selected slot shows violet ring
        - Slot times in Cairo (not UTC)
        - Renders in both Arabic RTL and English LTR without layout issues
      Tests: `tests/unit/components/slot-picker.test.tsx` (snapshot + interaction)

### Component: CountdownTimer

- [X] T805 [P1] [US3] Implement CountdownTimer component
      Files:
        `src/components/ui/countdown-timer/CountdownTimer.tsx`
        `src/components/ui/countdown-timer/index.ts`
      Props:
        ```typescript
        interface CountdownTimerProps {
          expiresAtUtc: string;   // UTC ISO; component computes remaining time server-side
          onExpired?: () => void; // called when countdown reaches 0
          locale: 'ar' | 'en';
          labels: { expired: string; minutesLabel: string; secondsLabel: string };
        }
        ```
      Behavior:
        - Computes remaining time from `expiresAtUtc` using `Date.now()` on each tick
        - Updates every 1 second via `setInterval`
        - When expired: shows "expired" label, calls `onExpired`
        - CSS-only circular progress ring (no JS animation for the ring itself)
        - ARIA: `role="timer"`, `aria-live="off"` (ticking every second is too noisy), schedule announcements at 10 min + 5 min + 1 min remaining
        - NEVER derives remaining time from device timezone — only compares UTC timestamps
      'use client' required (uses `setInterval`)
      Depends: T802
      Acceptance:
        - Correctly shows remaining time from `expiresAtUtc`
        - Device timezone does NOT affect displayed time (arithmetic on UTC timestamps only)
        - `onExpired` called when countdown reaches 0
        - Cleans up `setInterval` on unmount
      Tests: `tests/unit/components/countdown-timer.test.tsx` — REQUIRED (Constitution Principle V)

- [X] T806 [P1] [US3] Write unit tests for CountdownTimer (Constitution Principle V — REQUIRED)
      Files:
        `tests/unit/components/countdown-timer.test.tsx`
      Test cases (all required):
        1. 30 minutes remaining: displays "30:00" or similar
        2. Already expired: shows expired state immediately
        3. Expires during render: transitions to expired state; `onExpired` called
        4. Device timezone UTC-5: displays same time as device UTC+3 (timezone-independent)
        5. Interval cleanup: unmounting cancels setInterval (no memory leak)
        6. ARIA role="timer" present in DOM
      Depends: T805
      Acceptance:
        - `pnpm test tests/unit/components/countdown-timer.test.tsx` exits 0
        - All 6 cases pass

### Component: ProofUploader

- [X] T807 [P1] [US3] Implement ProofUploader component
      Files:
        `src/components/ui/proof-uploader/ProofUploader.tsx`
        `src/components/ui/proof-uploader/index.ts`
      Props:
        ```typescript
        interface ProofUploaderProps {
          onFileSelected: (file: File) => void;
          onUpload: (file: File) => Promise<void>;
          isUploading: boolean;
          uploadError: string | null;
          uploadSuccess: boolean;
          locale: 'ar' | 'en';
          labels: {
            dragDropTitle: string;
            acceptedFormats: string;
            maxSize: string;
            invalidType: string;
            tooLarge: string;
            empty: string;
          };
        }
        ```
      State machine (must match):
        ```
        idle → (file dropped/selected) → selected → (upload called) → uploading → success
                                                                                 → error → (retry) → uploading
        ```
        - Use `react-dropzone` for drag-and-drop
        - Client-side type validation (by extension for UX only); server validates via magic bytes
        - File size ≤ 10 MB check client-side for fast feedback
        - Accepted: image/jpeg, image/png, image/webp, application/pdf
        - Shows file name + size in selected state
        - Upload button in selected/error states
      'use client' required
      Depends: T802, T801
      Acceptance:
        - File drop accepted for JPEG/PNG/WEBP/PDF
        - File drop rejected with error label for other types
        - File > 10 MB rejected client-side with tooLarge label
        - Upload button calls `onUpload`; shows spinner in uploading state
        - Error state shows error message + retry capability
        - Success state shows checkmark
      Tests: `tests/unit/components/proof-uploader.test.tsx` — REQUIRED (Constitution Principle V)

- [X] T808 [P1] [US3] Write unit tests for ProofUploader (Constitution Principle V — REQUIRED)
      Files:
        `tests/unit/components/proof-uploader.test.tsx`
      Test cases (all required):
        1. Idle state: drop zone visible
        2. Valid file dropped: transitions to `selected` state
        3. Invalid file type dropped: transitions to `error` state with message
        4. File > 10 MB: transitions to `error` state with tooLarge message
        5. Upload button clicked: transitions to `uploading` state
        6. Upload success: transitions to `success` state
        7. Upload error: transitions back to `error` state with server error message
        8. Retry: from error → uploading → success
      Depends: T807
      Acceptance:
        - `pnpm test tests/unit/components/proof-uploader.test.tsx` exits 0
        - All 8 cases pass

### Component: StatusBadge

- [X] T809 [P1] [US3] Implement StatusBadge component
      Files:
        `src/components/ui/status-badge/StatusBadge.tsx`
        `src/components/ui/status-badge/index.ts`
      Props:
        ```typescript
        interface StatusBadgeProps {
          status: BookingStatus;
          label: string;  // translated label passed as prop
          size?: 'sm' | 'md';
        }
        ```
      Styling per status:
        - `awaiting_payment` → `--color-warning` (amber) background tint, text
        - `proof_uploaded` → `--color-info` (blue) background tint, text
        - `confirmed` → `--color-success` (green) background tint, text
        - `expired` → `--color-neutral-600` background tint, text
        - `cancelled_refundable` / `cancelled_forfeited` → `--color-error` (red) background tint, text
        Note: accent colors (violet, magenta) are NOT used for status badges (WCAG contrast)
      Depends: T802
      Acceptance:
        - Each status has distinct color
        - Text passes WCAG AA contrast against background tint
        - Renders in both locales without layout issues
      Tests: `tests/unit/components/status-badge.test.tsx` (all 6 statuses rendered)

### Component: InstaPayCard

- [X] T810 [P2] [US3] Implement InstaPayCard component
      Files:
        `src/components/ui/instapay-card/InstaPayCard.tsx`
        `src/components/ui/instapay-card/index.ts`
      Props:
        ```typescript
        interface InstaPayCardProps {
          depositAmountLabel: string;    // "200 EGP" or "٢٠٠ ج.م"
          instapayHandle: string;        // e.g., "+201012345678"
          instructionsMarkdown: string;  // from src/content/studio/payment-instructions.{locale}.md
          locale: 'ar' | 'en';
        }
        ```
      Behavior:
        - Shows deposit amount prominently
        - Shows InstaPay handle in an `<LtrField>` (always left-to-right, even in Arabic)
        - Copy-to-clipboard button for handle
        - Renders markdown instructions
        - InstaPay handle uses Western digits (not Arabic-Indic), always
      Depends: T802, T708 (LtrField)
      Acceptance:
        - InstaPay handle wrapped in LtrField (dir="ltr")
        - Arabic page: deposit shows Arabic-Indic numerals (٢٠٠ ج.م)
        - Copy button copies Western-digit handle to clipboard
      Tests: `tests/unit/components/instapay-card.test.tsx`

### Component: AdminActionModal

- [X] T811 [P2] [US3] Implement AdminActionModal component
      Files:
        `src/components/ui/admin-action-modal/AdminActionModal.tsx`
        `src/components/ui/admin-action-modal/index.ts`
      Props:
        ```typescript
        interface AdminActionModalProps {
          isOpen: boolean;
          onClose: () => void;
          bookingDetails: AdminBookingDetail;
          signedProofUrl: string;      // 15-min signed URL from getProofSignedUrl (feature 003/004)
          onConfirm: () => Promise<void>;
          onReject: (reason: string) => Promise<void>;
          isConfirming: boolean;
          isRejecting: boolean;
          locale: 'ar' | 'en';
          labels: AdminActionModalLabels;
        }
        ```
      Behavior:
        - Full-screen modal on mobile, centered dialog on desktop
        - Proof viewer: `react-zoom-pan-pinch` for pannable/zoomable image; PDF shown via `<iframe>`
        - Confirm button: green; reject button: red (magenta) with inline reason textarea
        - Rejection requires non-empty reason (validate before calling `onReject`)
        - Locale-aware labels
      'use client' required
      Depends: T802, T801
      Acceptance:
        - Image proof: pannable and zoomable
        - Confirm/reject mutually exclusive (disable one while other is in progress)
        - Empty rejection reason: button disabled / shows validation error
        - Modal closes after action completes
      Tests: `tests/unit/components/admin-action-modal.test.tsx` (open/close, confirm, reject with reason, reject without reason)

---

## Phase 3 — Accessibility

- [X] T812 [P2] [US3] Run axe-core accessibility audit on all components
      Files:
        `tests/unit/components/accessibility.test.tsx`
      Implementation:
        Install `jest-axe`; run `axe()` on rendered component DOM for each component in all states.
      Acceptance:
        - 0 axe-core critical or serious violations on any component
        - accent colors not used as normal-size text
      Tests: `pnpm test tests/unit/components/accessibility.test.tsx`

---

## Done Criteria for Feature 008

- [X] `pnpm test tests/unit/components/countdown-timer.test.tsx` exits 0 — Constitution Principle V
- [X] `pnpm test tests/unit/components/proof-uploader.test.tsx` exits 0 — Constitution Principle V
- [X] All Tailwind tokens defined in `globals.css` `@theme` block; NO `tailwind.config.js` token defs
- [X] All components use logical CSS utilities (`ps-*`, `pe-*`, `ms-*`, `me-*`); no `pl-`, `pr-` etc.
- [X] Accent colors (violet, purple, magenta) NOT used as text < 18px bold or < 24px regular
- [X] `pnpm test tests/unit/components/` exits 0 for all component tests (61/61 pass across 8 test files)
- [X] `pnpm build` exits 0
- [X] 0 axe-core critical/serious violations on any component (accessibility.test.tsx — 7 cases)
