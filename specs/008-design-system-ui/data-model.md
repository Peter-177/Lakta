# Data Model: Visual Design System & UI Components

**Branch**: `008-design-system-ui` | **Phase**: 1 | **Date**: 2026-11-25

This feature introduces no new Supabase tables or database migrations. It defines a client-side
design token system and six UI components. The entities below describe the logical model of the
design system itself.

---

## Entity 1 — ColorRole

A named visual purpose paired with a source color and usage rules.

| Field | Type | Notes |
|---|---|---|
| `name` | string | e.g., `canvas-base`, `cta-red`, `status-error` |
| `cssVar` | string | CSS custom property, e.g., `--color-canvas-base` |
| `hexValue` | string | Hex color, e.g., `#0A0D14` |
| `rgbaVariants` | string[] | Transparent versions, e.g., `rgba(124,58,237,0.40)` |
| `tailwindClass` | string | Generated utility prefix, e.g., `bg-canvas-base` |
| `accessibleCompanion` | string \| null | Companion when source fails contrast; null if source passes |
| `usageRule` | string | Declarative rule, e.g., "backgrounds only", "decorative elements and icons only" |
| `failsNormalText` | boolean | true if the color fails 4.5:1 on all listed dark surfaces |

**Defined color roles** (from FR-001 and research.md Decision 7):

```
canvas-base          #0A0D14   background only
canvas-surface       #121622   background only
canvas-surface-elevated  #1A2030  background only
border-subtle        #1F2738   decorative borders only (not sole boundary of a control)
text-primary         #F4F5F7   body text, button labels; companion for accent/error text
text-secondary       #C4C7D4   secondary text
text-muted           #8E94A8   supplementary/non-essential text only
brand-violet         #7C3AED   decorative, icons, large display text; failsNormalText=true
brand-purple         #9333EA   decorative, icons, large display text; failsNormalText=true
brand-magenta        #C026D3   decorative, icons, large display text; failsNormalText=true
brand-glow           rgba(147,51,234,0.20)  glow overlays only
brand-border         rgba(124,58,237,0.40)  decorative card borders
cta-red              #E11D48   primary action buttons only; label MUST be text-primary
cta-red-hover        #BE123C   hover state of primary action buttons
cta-red-active       #9F1239   pressed state of primary action buttons
cta-red-glow         rgba(225,29,72,0.35)  button glow effect only
status-error         #F43F5E   borders, icons, outlined treatments; NOT standalone text on dark
status-error-bg      rgba(244,63,94,0.12)  error tinted backgrounds
status-warning       #F59E0B   warning text, icons, borders on dark surfaces
status-warning-bg    rgba(245,158,11,0.12) warning tinted backgrounds
status-success       #10B981   success text, icons, borders on dark surfaces
status-success-bg    rgba(16,185,129,0.12) success tinted backgrounds
status-info          #0EA5E9   info text, icons, borders on dark surfaces
status-info-bg       rgba(14,165,233,0.12) info tinted backgrounds
```

**Validation rules**:
- Brand accent colors MUST NOT appear as `color` on any `font-size` < 18px bold / < 24px regular.
- `cta-red` MUST NOT appear in error, warning, or destructive contexts.
- `border-subtle` MUST NOT be the sole visible boundary of any interactive control.

---

## Entity 2 — ComponentDefinition

A shared UI component with enumerated states and bidirectional behavior.

| Field | Type | Notes |
|---|---|---|
| `id` | string | kebab-case identifier, e.g., `slot-picker` |
| `displayName` | string | e.g., `SlotPicker` |
| `states` | ComponentState[] | All required visual/interactive states |
| `supportsRTL` | boolean | Always true for all six components |
| `supportsLocales` | `('ar' \| 'en')[]` | Always `['ar', 'en']` for all six |

---

## Entity 3 — ComponentState

A discrete visual/interactive state of a component.

| Field | Type | Notes |
|---|---|---|
| `key` | string | e.g., `available`, `loading`, `expired` |
| `description` | string | Human-readable state description |
| `colorRoles` | string[] | ColorRole names applied in this state |
| `isInteractive` | boolean | Whether the user can interact in this state |
| `announcedToAT` | boolean | Whether assistive technology is notified on entry |

**States per component**:

### SlotPicker states
| Key | Interactive | Notes |
|---|---|---|
| `available` | ✅ | Default selectable state |
| `selected` | ✅ | Deselectable; uses cta-red accent |
| `pending` | ❌ | Booked by another user; non-selectable |
| `reserved` | ❌ | Confirmed booking; non-selectable |
| `closed` | ❌ | Outside operating hours |
| `past` | ❌ | Slot time has passed |
| `loading` | ❌ | Skeleton state while fetching |

### CountdownTimer states
| Key | Interactive | Notes |
|---|---|---|
| `active-normal` | ❌ | > 30 min remaining |
| `active-urgent` | ❌ | ≤ 30 min remaining; urgency treatment |
| `expired` | ❌ | Hold expired; `role="status"` announces once |

### ProofUploader states
| Key | Interactive | Notes |
|---|---|---|
| `idle` | ✅ | Waiting for file selection |
| `dragover` | ✅ | File dragged over drop zone |
| `previewing` | ✅ | File selected, showing preview |
| `uploading` | ❌ | Upload in progress; shows progress |
| `success` | ❌ | Upload confirmed; shows success treatment |
| `error` | ✅ | Upload failed; shows error + retry |
| `validating` | ❌ | File type/size check in progress |
| `invalid` | ✅ | File rejected (wrong type/too large); retry available |

### StatusBadge states
Mapping from BookingStatus to treatment (see contracts/status-badge.md):

| BookingStatus | Treatment | ColorRoles |
|---|---|---|
| `awaiting_payment` | Information | status-info, status-info-bg |
| `proof_uploaded` | Warning | status-warning, status-warning-bg |
| `confirmed` | Success | status-success, status-success-bg |
| `expired` | Neutral | text-muted, canvas-surface-elevated |
| `cancelled_refundable` | Information | status-info, status-info-bg |
| `cancelled_forfeited` | Error | status-error, status-error-bg |

### InstaPayCard states
| Key | Interactive | Notes |
|---|---|---|
| `default` | ✅ | Copyable fields active |
| `copy-success` | ✅ | Transient; value copied feedback |
| `copy-error` | ✅ | Transient; clipboard access denied |
| `qr-loading` | ❌ | QR signed URL resolving |
| `qr-error` | ❌ | QR image load failed; fallback shown |

### AdminActionModal states
| Key | Interactive | Notes |
|---|---|---|
| `opening` | ❌ | Signed URL resolving, receipt loading |
| `ready` | ✅ | Receipt loaded; confirm/reject available |
| `image-error` | ✅ | Receipt failed to load; can still decide |
| `confirming` | ❌ | Confirm action in flight; buttons disabled |
| `rejecting` | ❌ | Reject action in flight; buttons disabled |
| `closed` | ❌ | Modal not rendered |

---

## Entity 4 — ReferenceScreen

An agreed example screen used to verify color balance, contrast, layout, and direction.

| Field | Type | Notes |
|---|---|---|
| `id` | string | e.g., `slot-picker-phone` |
| `component` | string | ComponentDefinition.id |
| `viewport` | `'phone' \| 'tablet' \| 'desktop'` | phone=375px, tablet=768px, desktop=1280px |
| `locale` | `'ar' \| 'en'` | Language for this reference screenshot |
| `screenshotPath` | string \| null | Relative path once captured; null until design review |

**Minimum required reference screens** (FR-021, SC-001–SC-008):
18 screens minimum — one per component × three viewports, all in English initially,
then mirrored in Arabic for direction-sensitive components.

Final screen selection is agreed during design review (spec Assumption).

---

## State Transitions — CountdownTimer

```
active-normal ──(≤ 30 min remaining)──► active-urgent
active-normal ──(expiry)──────────────► expired
active-urgent ──(expiry)──────────────► expired
```

Time calculation is derived from `002-booking-payment-lifecycle` (hold expiry timestamp in UTC).
The component receives `expiresAtUtc` as an ISO 8601 string; it calculates remaining seconds
client-side. No new server state is introduced.

---

## State Transitions — ProofUploader

```
idle ──(file selected)──────────► previewing
idle ──(file dragged over)──────► dragover ──(dropped)──► previewing
previewing ──(submit)───────────► validating
validating ──(pass)─────────────► uploading
validating ──(fail)─────────────► invalid ──(retry)──► idle
uploading ──(success)───────────► success
uploading ──(error)─────────────► error ──(retry)──► idle
```

Upload goes to Supabase Storage private bucket. File URL is a server-generated signed URL
(Constitution Technology Stack: "private buckets, signed URLs only").
