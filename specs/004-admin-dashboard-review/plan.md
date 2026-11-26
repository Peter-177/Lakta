# Implementation Plan: Admin Verification Dashboard & Booking Lifecycle State Engine

**Branch**: `004-admin-dashboard-review` | **Date**: 2026-11-25 | **Spec**: `specs/004-admin-dashboard-review/spec.md`

**Builds on**: `001-slot-scheduling-availability`, `002-booking-payment-lifecycle`, `003-payment-proof-storage`.

---

## Summary

Implement the admin review dashboard with confirm/reject Server Actions (using an optimistic
conditional UPDATE guarded by both `status` and `current_proof_id`), extend the auto-expiry
cron to write audit log entries, add the dashboard booking list and metric cards, and enforce
server-side admin role checks on every admin action. One new schema change: `current_proof_id`
FK on `bookings`.

---

## Technical Context

**Language/Version**: TypeScript 5.x, Next.js 15 App Router

**Primary Dependencies**:
- Next.js 15 Server Actions + Route Handlers
- Supabase JS v2 — service-role key server-side only (Constitution Principle VI)
- Clerk — `auth().sessionClaims?.metadata?.role === 'admin'` on every admin action
- luxon — session-start-time check (reject guard) and Cairo week boundaries
- Resend — fire-and-forget confirmation and rejection emails

**New DB migration**: `ALTER TABLE bookings ADD COLUMN current_proof_id uuid REFERENCES payment_proofs(id)` + composite index. See `contracts/database.sql`.

**Testing**: Jest + real Supabase Postgres local (`supabase start`). Concurrency tests use
`Promise.all` against a real DB. No mocking of DB for state-transition tests.

**Cron**: Existing `/api/cron/expire-bookings` from `002` extended to write `booking_audit_logs`
rows atomically per booking.

**Performance**: Dashboard list uses `idx_bookings_status_slot_start` (new index from `004`
migration). Three COUNT(*) queries for cards. 100-row limit on the list. Target: 500ms (SC-003).

---

## Constitution Check

| Principle | Applies? | Status | Notes |
|---|---|---|---|
| I. Human-Authored Sensitive Logic | Yes | ⚠️ REQUIRED | `confirmBooking`, `rejectBooking`, and the expiry cron extension MUST be human-authored (FR-024). |
| II. Database-Level Data Integrity | Yes | ✅ PASS | Conditional UPDATE + current_proof_id guard prevents double-status-change at the DB level. |
| III. UTC Timestamps | Yes | ✅ PASS | `confirmed_at`, `expires_at`, `created_at` stored UTC. Cairo conversion at display only. Week/day card boundaries computed in Cairo, converted to UTC for DB query. |
| IV. Server-Side Authorization | Yes | ⚠️ REQUIRED | Every admin Server Action: Clerk admin role check before any DB read or write. No bypass path. |
| V. Test Coverage for Time and State Logic | Yes | ⚠️ REQUIRED | Reject-after-session-start time check, week boundary computation, and all three status transitions MUST have passing tests before merge (FR-024). |
| VI. Secret Exclusion | Yes | ✅ PASS | CRON_SECRET, SUPABASE_SERVICE_ROLE_KEY, RESEND_API_KEY server-side only; none with NEXT_PUBLIC_. |
| VII. Internationalization | Partial | ✅ PASS | Confirmation and rejection email bodies MUST be bilingual (Arabic + English) via next-intl server-side catalogs. Admin rejection reason shown verbatim. Dashboard UI session times in Cairo (FR-023). |

**Gate result**: PASS with requirements on Principles I, IV, and V.

---

## Project Structure

### Documentation (this feature)

```text
specs/004-admin-dashboard-review/
├── plan.md              # This file
├── research.md          # Phase 0 output (8 decisions)
├── data-model.md        # Phase 1 output
├── quickstart.md        # Phase 1 output (10 scenarios)
├── contracts/
│   ├── server-actions.ts  # TypeScript interfaces (5 Server Actions)
│   └── database.sql       # Migration DDL + transaction patterns
└── tasks.md             # Phase 2 output (/speckit-tasks — NOT created here)
```

### Source Code (additive to 002/003 structure)

```text
src/
├── lib/
│   └── admin/
│       ├── confirm-booking.ts        # confirmBooking Server Action (human-authored)
│       ├── reject-booking.ts         # rejectBooking Server Action (human-authored)
│       ├── get-booking-queue.ts      # getAdminBookingQueue Server Action
│       ├── get-booking-detail.ts     # getAdminBookingDetail Server Action
│       └── get-dashboard-stats.ts    # getDashboardStats + getAdminBookings Server Actions
└── app/
    └── api/
        └── cron/
            └── expire-bookings/
                └── route.ts          # Extend existing handler to write audit logs (human-authored)

tests/
├── unit/
│   └── admin/
│       ├── reject-session-guard.test.ts   # luxon session-start-time check (Principle V)
│       └── week-boundary.test.ts           # Cairo Sat–Fri week computation (Principle V)
└── integration/
    └── admin/
        ├── confirm-booking.test.ts         # Full flow + stale-proof concurrency
        ├── reject-booking.test.ts          # Full flow + blank reason + session-started guard
        ├── expiry-audit.test.ts            # Expiry → audit atomicity + idempotency
        ├── admin-auth.test.ts              # 100% non-admin/signed-out rejection (SC-001)
        └── dashboard.test.ts               # Queue order, filters, card counts
```

---

## Complexity Tracking

**Decision 1 (current_proof_id stale-screen guard)**: Adds a schema column. This is the only
way to satisfy FR-008 without a full optimistic-locking version counter. Justified because
it directly names the invariant (the reviewed proof) rather than a generic timestamp.

No other constitution deviations.

---

## Phase 0 Artifacts

- [research.md](./research.md) — 8 decisions; no NEEDS CLARIFICATION remaining.

**Key resolved decisions**:
1. Stale-screen guard: `current_proof_id` passed by caller + conditional UPDATE with proof ID
2. Reject blocked after session start: luxon `slot_start_utc > now()` check server-side
3. Blank reason: server-side `trim().length > 0` before DB call
4. `current_proof_id` column: nullable uuid FK on bookings; set on upload, cleared on reject
5. Week boundary: Cairo Sat–Fri computed with luxon; `operating_day_date` range in DB query
6. Dashboard query: `idx_bookings_status_slot_start` new index; 100-row limit; 3 COUNT(*) for cards
7. Expiry + audit: CTE pattern — `WITH expired AS (UPDATE ...) INSERT INTO audit_logs`
8. Email content: bilingual, fire-and-forget; rejection reason verbatim

---

## Phase 1 Artifacts

- [data-model.md](./data-model.md) — Schema change, state transitions, conditional UPDATE patterns, dashboard queries, validation rules
- [contracts/server-actions.ts](./contracts/server-actions.ts) — 5 Server Action interfaces
- [contracts/database.sql](./contracts/database.sql) — Migration DDL + transaction SQL + rollback
- [quickstart.md](./quickstart.md) — 10 validation scenarios covering SC-001–SC-008

---

## Next Step

Run `/speckit-tasks` to generate `tasks.md` with the full implementation task breakdown.
