# Implementation Plan: Cancellation Policy & Manual Refund Engine

**Branch**: `005-cancellation-refund-policy` | **Date**: 2026-11-25 | **Spec**: `specs/005-cancellation-refund-policy/spec.md`

**Builds on**: `001-slot-scheduling-availability`, `002-booking-payment-lifecycle`, `003-payment-proof-storage`, `004-admin-dashboard-review`.

---

## Summary

Implement the cancellation policy: a two-step customer flow (preview + confirmed cancel) with the
`MIN(confirmed_at+24h, slot_start-24h)` formula computed server-side at action time. A
`acceptedOutcome` parameter guards against stale-screen silent forfeitures. Refundable
cancellations create a `refund_records` row; forfeited ones do not. Admin marks refunds complete
with a non-blank transfer reference. All transitions are wrapped in Postgres transactions with
audit log entries. Schema changes: 4 new columns on `bookings`, complete `refund_records` table.

---

## Technical Context

**Language/Version**: TypeScript 5.x, Next.js 15 App Router

**Primary Dependencies**:
- Next.js 15 Server Actions
- Supabase JS v2 — service-role key server-side only
- Clerk — session auth + customer ownership check; admin role for refund actions
- luxon — deadline formula, session-start check, Cairo display
- Resend — fire-and-forget cancellation emails

**New DB migration**: 4 columns on `bookings` + `refund_records` table. See `contracts/database.sql`.

**Testing**: Jest + real Supabase Postgres local. Deadline formula tests are pure unit tests
(no DB). Cancellation integration tests hit a real DB for the atomic-transaction and concurrency
scenarios.

**Constraints**:
- No automated payment gateway calls (FR-016)
- Outcome always recomputed at request time, never cached from preview (FR-003)
- `acceptedOutcome` must be validated against server recompute before any DB write (FR-007)

---

## Constitution Check

| Principle | Applies? | Status | Notes |
|---|---|---|---|
| I. Human-Authored Sensitive Logic | Yes | ⚠️ REQUIRED | `cancelBooking` Server Action involves financial decision (refund/forfeit) — MUST be human-authored (FR-020). |
| II. Database-Level Data Integrity | Yes | ✅ PASS | `UNIQUE (booking_id)` on `refund_records` prevents duplicate refunds. Conditional UPDATE prevents double-cancellation. |
| III. UTC Timestamps | Yes | ✅ PASS | `cancelled_at`, `free_cancellation_deadline_utc`, `refunded_at` stored UTC. All deadline arithmetic in UTC (luxon). Cairo display at presentation layer only. |
| IV. Server-Side Authorization | Yes | ⚠️ REQUIRED | Customer ownership check on every cancellation action. Admin role check on every refund action. No bypass via client-only check. |
| V. Test Coverage for Time and State Logic | Yes | ⚠️ REQUIRED | Deadline formula unit tests (all table rows, boundary cases, zero-window, DST-safe) MUST be passing before merge (FR-020). `cancelBooking` state transition integration tests MUST be passing. |
| VI. Secret Exclusion | Yes | ✅ PASS | SUPABASE_SERVICE_ROLE_KEY, RESEND_API_KEY server-side only. |
| VII. Internationalization | Yes | ✅ PASS | All customer-facing cancellation text (policy, deadline, outcome notice) MUST have Arabic + English translations via next-intl (FR-010). Admin rejection reasons and refund references are verbatim. |

**Gate result**: PASS with requirements on Principles I, IV, and V.

---

## Project Structure

### Documentation (this feature)

```text
specs/005-cancellation-refund-policy/
├── plan.md              # This file
├── research.md          # Phase 0 output (8 decisions)
├── data-model.md        # Phase 1 output
├── quickstart.md        # Phase 1 output (11 scenarios)
├── contracts/
│   ├── server-actions.ts  # TypeScript interfaces (4 Server Actions)
│   └── database.sql       # Migration DDL + transaction patterns
└── tasks.md             # Phase 2 output (/speckit-tasks — NOT created here)
```

### Source Code (additive to 002/004 structure)

```text
src/
├── lib/
│   ├── booking/
│   │   ├── cancel-booking.ts            # cancelBooking Server Action (human-authored)
│   │   └── get-cancellation-preview.ts  # getCancellationPreview Server Action
│   ├── admin/
│   │   ├── get-pending-refunds.ts       # getPendingRefunds Server Action
│   │   └── mark-refund-complete.ts      # markRefundComplete Server Action
│   └── cancellation/
│       └── deadline.ts                  # Pure deadline formula (no DB) — unit-tested
└── ...

tests/
├── unit/
│   └── cancellation/
│       ├── deadline-formula.test.ts     # All formula cases + boundary + zero-window (Principle V REQUIRED)
│       └── instapay-validation.test.ts  # Regex unit tests for all valid/invalid inputs
└── integration/
    └── bookings/
        ├── cancel-refundable.test.ts    # Full refundable flow + slot release + refund record
        ├── cancel-forfeited.test.ts     # Full forfeited flow + no refund record
        ├── cancel-outcome-guard.test.ts # acceptedOutcome mismatch → OUTCOME_CHANGED
        ├── cancel-concurrency.test.ts   # Double-submit race condition
        └── refund-admin.test.ts         # getPendingRefunds, markRefundComplete, double-complete
```

---

## Complexity Tracking

**Decision 2 (acceptedOutcome parameter)**: The two-step preview+cancel flow with
`acceptedOutcome` is more complex than a simple "cancel now" action, but it is the minimum
needed to satisfy FR-007 (outcome cannot change silently). The alternative — a single step
with no guard — would violate FR-007 and SC-006. Justified.

No other constitution deviations.

---

## Phase 0 Artifacts

- [research.md](./research.md) — 8 decisions; no NEEDS CLARIFICATION remaining.

**Key resolved decisions**:
1. Deadline formula: `MIN(confirmed_at+24h, slot_start-24h)` in UTC with luxon; `hasFreeWindow = deadline > confirmed_at`
2. Stale-outcome guard: `acceptedOutcome` param → server recomputes → `OUTCOME_CHANGED` if mismatch
3. Concurrency: conditional UPDATE `WHERE status='confirmed' AND customer_id=$id`
4. InstaPay validation: EG mobile regex OR handle regex; server-side before DB write
5. `free_cancellation_deadline_utc`: stored at cancellation time (not at confirmation)
6. `refund_records` table: `UNIQUE (booking_id)`, `status IN ('pending','completed')`, partial index on pending
7. Session-started check: `slot_start_utc > now()` before any preview or cancel logic
8. Email content: bilingual, fire-and-forget, two types (`booking_cancelled_refundable`, `booking_cancelled_forfeited`)

---

## Phase 1 Artifacts

- [data-model.md](./data-model.md) — New booking columns, complete `refund_records` DDL, state transitions, formula table, conditional UPDATE SQL, validation rules
- [contracts/server-actions.ts](./contracts/server-actions.ts) — `getCancellationPreview`, `cancelBooking`, `getPendingRefunds`, `markRefundComplete` interfaces
- [contracts/database.sql](./contracts/database.sql) — Migration DDL + transaction SQL + rollback
- [quickstart.md](./quickstart.md) — 11 validation scenarios covering SC-001–SC-008

---

## Next Step

Run `/speckit-tasks` to generate `tasks.md` with the full implementation task breakdown.
