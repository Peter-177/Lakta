# Implementation Plan: Customer Booking, InstaPay Deposit & Booking Lifecycle

**Branch**: `002-booking-payment-lifecycle` | **Date**: 2026-11-25 | **Spec**: `specs/002-booking-payment-lifecycle/spec.md`

**Input**: Feature specification from `specs/002-booking-payment-lifecycle/spec.md`

---

## Summary

Implement the full end-to-end booking lifecycle on top of the slot scheduling layer from `001`:
customer reservation with 12-hour hold, InstaPay checkout page with live countdown, payment
proof upload (magic-byte validated, privately stored), admin confirm/reject workflow, Vercel
Cron auto-expiry, customer and admin cancellation with the MIN(+24h / −24h) free-window rule,
manual refund worklist, email notifications via Resend (fire-and-forget), bilingual Arabic/English
support with Cairo time display, and audit logging for every status change.

---

## Technical Context

**Language/Version**: TypeScript 5.x, Next.js 15 App Router

**Primary Dependencies**:
- Next.js 15 Server Actions, Route Handlers, Server Components
- Supabase JS v2 (Postgres, Storage private bucket `payment-proofs`)
- Clerk (auth — session verification in every Server Action)
- Resend (transactional email, server-side only)
- next-intl (Arabic RTL + English LTR, Cairo time formatting)
- `luxon` (timezone-aware timestamp math — shared with `001`)
- `file-type` (magic-byte MIME validation server-side)
- Vercel Cron Jobs (auto-expiry every 5 minutes)

**Storage**:
- `payment-proofs` — private Supabase Storage bucket; no public URL ever
- `public` — public bucket for studio InstaPay QR code image (not sensitive)
- DB tables: extends `001` schema; adds `payment_proofs`, `booking_audit_logs`,
  `refund_records`, `notification_logs`, `studio_settings`

**Testing**: Jest + real Supabase Postgres local (`supabase start`). Email tested with
Resend sandbox. Concurrency tests with `Promise.all`.

**Target Platform**: Next.js full-stack (Vercel). Cron runs in Vercel serverless environment.

**Performance Goals**:
- Reserve → checkout display: < 1 second (SC-002)
- Proof upload + status change: < 3 seconds on mobile connection (SC-005)
- Admin dashboard 100 most recent bookings: < 1 second (SC-017)
- Auto-expiry latency: ≤ 5 minutes from deadline (SC-008)

**Constraints**:
- No automated payment gateway (FR-007) — InstaPay only, manual verification
- No package selection (FR-009) — uniform 200 EGP deposit, 2-hour session
- Deposit amount, status, and deadline never trusted from client (Constitution Principle IV)
- Email never blocks booking action (FR-039) — always fire-and-forget with catch
- Storage credentials never reach browser (Constitution Principles IV, VI)
- All status transitions write an audit log entry (FR-025)
- Packages table: NOT implemented in this feature (see research.md Decision 10)

**Scale/Scope**: Single studio; expected < 100 bookings/week; audit log retention: indefinite.

---

## Constitution Check

*Gate: Must pass before Phase 0 research. Re-checked after Phase 1 design.*

| Principle | Applies? | Status | Notes |
|---|---|---|---|
| I. Human-Authored Sensitive Logic | Yes | ⚠️ REQUIRED | `createBooking`, `uploadPaymentProof`, `confirmBooking`, `rejectBooking`, `cancelBooking`, `markRefundComplete` — ALL must be human-authored. AI tools limited to review/suggestion only. |
| II. Database-Level Data Integrity | Yes | ✅ REQUIRED | Partial unique index `idx_one_active_booking_per_customer` for hoarding prevention; `chk_expires_at` CHECK constraint; `UNIQUE(reference_code)`. |
| III. UTC Timestamps with Localized Display | Yes | ✅ REQUIRED | `expires_at`, `confirmed_at`, `cancelled_at` all `timestamptz` UTC. Cairo display via next-intl + luxon. `serverNowUtc` returned to client for clock-skew-safe countdown. |
| IV. Server-Side Authorization | Yes | ⚠️ REQUIRED | Every Server Action verifies Clerk session + role. Admin role check on all admin actions. File validation server-side. Deposit/status never from client. |
| V. Test Coverage for Time and State Logic | Yes | ⚠️ REQUIRED | `expires_at` calculation, free-cancellation window (MIN formula + zero-window edge case), all status transitions, 60-second grace period — MUST have unit tests in same PR. |
| VI. Secret Exclusion | Yes | ✅ REQUIRED | `RESEND_API_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `CLERK_SECRET_KEY`, `CRON_SECRET` — server-side env vars only, no `NEXT_PUBLIC_` prefix. |
| VII. Internationalization | Yes | ✅ REQUIRED | next-intl for all user-visible text. Cairo time labels in both languages. Email locale matches customer's language. Logical CSS utilities in all UI. |

**Gate result**: PASS with three mandatory requirements:
1. **Principle I**: All booking/payment/cancellation Server Actions are human-authored.
2. **Principle V**: Unit tests for time calculations + all state transitions MUST ship in same PR.
3. **Principle IV**: Admin role verified server-side on EVERY admin action — UI hiding is supplementary.

**Post-Phase 1 re-check**: Contracts confirm optimistic concurrency (conditional UPDATE),
fire-and-forget email, magic-byte validation, `CRON_SECRET` header auth on cron endpoint,
15-minute signed URLs, and complete audit log on every transition. No violations.

---

## Project Structure

### Documentation (this feature)

```text
specs/002-booking-payment-lifecycle/
├── plan.md                       # This file
├── research.md                   # Phase 0 output (14 decisions)
├── data-model.md                 # Phase 1 output
├── quickstart.md                 # Phase 1 output (12 scenarios)
├── contracts/
│   ├── server-actions.ts         # TypeScript interfaces for all Server Actions
│   └── database.sql              # Authoritative DDL (extends 001 schema)
└── tasks.md                      # Phase 2 output (/speckit-tasks — NOT created here)
```

### Source Code

```text
src/
├── lib/
│   ├── booking/
│   │   ├── create-booking.ts          # createBooking Server Action (human-authored)
│   │   ├── upload-proof.ts            # uploadPaymentProof Server Action (human-authored)
│   │   ├── cancel-booking.ts          # cancelBooking Server Action (human-authored)
│   │   └── cancellation-window.ts     # Free-window calculation (unit-tested)
│   ├── admin/
│   │   ├── confirm-booking.ts         # confirmBooking Server Action (human-authored)
│   │   ├── reject-booking.ts          # rejectBooking Server Action (human-authored)
│   │   └── mark-refund-complete.ts    # markRefundComplete Server Action (human-authored)
│   ├── email/
│   │   ├── send-email.ts              # Fire-and-forget Resend wrapper
│   │   └── templates/                 # Bilingual email templates (ar/en)
│   ├── audit/
│   │   └── log-audit-entry.ts         # Write to booking_audit_logs
│   ├── storage/
│   │   └── proof-upload.ts            # Supabase Storage upload (server-side)
│   └── booking-ref/
│       └── generate.ts                # Reference code generator
├── app/
│   ├── [locale]/
│   │   ├── booking/
│   │   │   ├── page.tsx               # Slot picker (data from spec 001)
│   │   │   └── [id]/
│   │   │       ├── checkout/page.tsx  # Checkout + countdown + InstaPay card
│   │   │       └── cancel/page.tsx    # Cancellation preview + confirm
│   │   └── admin/
│   │       ├── bookings/page.tsx      # Dashboard with filters + metrics
│   │       ├── bookings/[id]/page.tsx # Admin review: proof + confirm/reject
│   │       └── refunds/page.tsx       # Pending refunds list
│   └── api/
│       └── cron/
│           └── expire-bookings/
│               └── route.ts           # Vercel Cron handler (CRON_SECRET header)

supabase/
└── migrations/
    ├── 001_slot_scheduling.sql
    └── 002_booking_lifecycle.sql      # DDL from contracts/database.sql

tests/
├── unit/
│   ├── booking/
│   │   ├── cancellation-window.test.ts   # Principle V REQUIRED
│   │   └── expires-at.test.ts            # Principle V REQUIRED
│   └── email/
│       └── fire-and-forget.test.ts
└── integration/
    ├── bookings/
    │   ├── create-booking.test.ts        # Incl. hoarding + slot conflict
    │   ├── upload-proof.test.ts          # Magic-byte check + grace period
    │   ├── admin-confirm-reject.test.ts  # Optimistic concurrency
    │   └── auto-expiry.test.ts           # Principle V REQUIRED, real Postgres
    └── cancellation/
        └── cancellation.test.ts          # Boundary tests, forfeited vs refundable
```

**Structure Decision**: Single Next.js app with `[locale]` route segment for next-intl.
Server Actions colocated under `src/lib/` by domain. Cron Route Handler under `src/app/api/`.

---

## Complexity Tracking

No constitution violations requiring justification.

---

## Phase 0 Artifacts

- [research.md](./research.md) — 14 decisions; all NEEDS CLARIFICATION resolved.

**Key resolved decisions**:
1. Booking reference code: `LK-XXXXXX` (6 base-32 chars, crypto random, UNIQUE constraint)
2. Auto-expiry: Vercel Cron Jobs → Route Handler every 5 min; NOT pg_cron
3. Admin concurrency: optimistic conditional UPDATE (`WHERE status = 'proof_uploaded'`)
4. File validation: `file-type` magic bytes server-side; never trust client MIME
5. 60-second grace period: `expires_at + 60s` check in upload Server Action
6. Countdown accuracy: `serverNowUtc` returned alongside `expiresAtUtc`; client interpolates
7. Private storage: `payment-proofs` private bucket; 15-min signed URLs via service-role key
8. Email: Resend fire-and-forget with `notification_logs` on success and failure
9. InstaPay details: `studio_settings` table (not env vars — updatable without deploy)
10. Packages table: NOT implemented (FR-009 confirms uniform 200 EGP, no packages)
11. Hoarding: partial unique index `idx_one_active_booking_per_customer` on `awaiting_payment`
12. Audit log: immutable via RLS (no UPDATE/DELETE policies defined)
13. Free-window: `MIN(confirmed_at + 24h, slot_start_utc − 24h)` server-side only
14. Cancellation concurrency: same optimistic conditional UPDATE pattern as admin actions

---

## Phase 1 Artifacts

- [data-model.md](./data-model.md) — Extended Booking entity; PaymentProof, BookingAuditLog, RefundRecord, NotificationLog, StudioSettings; all new enums; complete state transition diagram; free-cancellation window formula; validation rules
- [contracts/server-actions.ts](./contracts/server-actions.ts) — TypeScript interfaces for all 8 Server Actions
- [contracts/database.sql](./contracts/database.sql) — Authoritative DDL extending spec 001 schema
- [quickstart.md](./quickstart.md) — 12 validation scenarios covering all success criteria

---

## Next Step

Run `/speckit-tasks` to generate `tasks.md` with the full implementation task breakdown.
