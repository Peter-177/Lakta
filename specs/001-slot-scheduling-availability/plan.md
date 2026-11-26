# Implementation Plan: Studio Operating Hours, Slot Scheduling & Anti-Double-Booking

**Branch**: `001-slot-scheduling-availability` | **Date**: 2026-11-25 | **Spec**: `specs/001-slot-scheduling-availability/spec.md`

**Input**: Feature specification from `specs/001-slot-scheduling-availability/spec.md`

---

## Summary

Implement the studio slot scheduling system: a pure-function slot grid generator for 10 fixed
2-hour slots per operating day (Saturday–Thursday, 08:00–02:00 Cairo), a Supabase Postgres
schema with a partial unique index that prevents double-bookings at the database level under
simultaneous requests, and two Server Actions (`createBooking`, `getAvailability`) that enforce
all validation server-side. All timestamps stored in UTC `timestamptz`; Cairo display handled
only at the presentation layer.

---

## Technical Context

**Language/Version**: TypeScript 5.x, Node.js 20+, Next.js 15 App Router

**Primary Dependencies**:
- Next.js 15 Server Actions and Route Handlers (no separate backend)
- Supabase JS client v2 (Postgres queries, service-role key for bookings mutations)
- `luxon` (timezone-aware slot generation, DST-safe UTC conversion)
- Clerk (auth — Server Actions verify Clerk session before booking creation)
- next-intl (localized "slot just reserved" message, FR-009)

**Storage**: Supabase Postgres
- Tables: `studios`, `studio_schedules`, `bookings`
- Critical constraint: partial unique index `idx_unique_active_studio_slot` on
  `(studio_id, slot_start_utc)` WHERE active statuses
- `bookings.customer_id` is `text`, not `uuid` (Constitution Technology Stack constraint)

**Testing**: Jest + real Supabase Postgres (local dev via `supabase start`).
Mocking the DB for anti-double-booking tests is explicitly prohibited (research.md Decision 9,
Constitution Principles II + V).

**Target Platform**: Server-side Next.js (Server Actions, Route Handler). The slot picker UI
is consumed by feature `008-design-system-ui`; this feature delivers the data layer only.

**Performance Goals**: Availability query for 30-day window < 1 second (SC-002). Expected < 5ms
at any realistic volume given covering index + ≤ 300 active bookings in a 30-day window.

**Constraints**:
- Slot generation is a pure TypeScript function (no Postgres function in v1)
- DST-safe: use `luxon` with IANA `Africa/Cairo` zone; never hardcode UTC+2/UTC+3 offset
- Booking creation uses optimistic insert + catch conflict (no SELECT-then-INSERT)
- All server-side validation runs in the Server Action regardless of UI state (Constitution IV)
- RLS on `bookings` uses Clerk third-party auth JWT integration (Constitution Technology Stack)

**Scale/Scope**: 1 studio, 10 slots/day, 6 operating days/week, 30-day availability window.

---

## Constitution Check

*Gate: Must pass before Phase 0 research. Re-checked after Phase 1 design.*

| Principle | Applies? | Status | Notes |
|---|---|---|---|
| I. Human-Authored Sensitive Logic | Yes | ⚠️ REQUIRED | `createBooking` Server Action initiates the booking (financial start) — MUST be human-authored, not AI-generated. AI may draft and suggest; human reviews and approves every line. |
| II. Database-Level Data Integrity | Yes | ✅ REQUIRED | Partial unique index `idx_unique_active_studio_slot` is the primary anti-double-booking guard. Ships with the migration. No application lock is sufficient. |
| III. UTC Timestamps | Yes | ✅ PASS | All `timestamptz` columns store UTC. Cairo conversion only in display layer. `luxon` handles DST-safe conversion. |
| IV. Server-Side Authorization | Yes | ✅ REQUIRED | `createBooking` validates Friday, non-grid times, past slots, and Clerk auth entirely server-side. UI blocking is supplementary only. |
| V. Test Coverage for Time and State Logic | Yes | ⚠️ REQUIRED | `generateDaySlots` (time logic) and booking status availability logic MUST have unit tests in the same PR. Anti-double-booking integration test MUST run against real Postgres. |
| VI. Secret Exclusion | Yes | ✅ PASS | Supabase service-role key used only in Server Actions. Supabase anon key (if used) is public by design but must not be used for privileged operations. |
| VII. Internationalization | Partial | ✅ PASS | "Slot just reserved" message MUST use next-intl translation keys; UI time display uses Africa/Cairo via next-intl date formatting. No directional layout in this feature. |

**Gate result**: PASS with two mandatory requirements:
1. Principle I: `createBooking` logic is human-authored — AI tools limited to review/suggestion.
2. Principle V: Unit tests for `generateDaySlots` + integration test for double-booking prevention MUST ship in the same PR.

**Post-Phase 1 re-check**: Contracts confirm optimistic insert (no TOCTOU race), `customer_id`
typed as `text`, RLS using Clerk JWT third-party integration, and pure-function slot generation
(testable). No new violations.

---

## Project Structure

### Documentation (this feature)

```text
specs/001-slot-scheduling-availability/
├── plan.md              # This file
├── research.md          # Phase 0 output
├── data-model.md        # Phase 1 output
├── quickstart.md        # Phase 1 output
├── contracts/
│   ├── server-actions.ts  # TypeScript interfaces for createBooking, getAvailability
│   └── database.sql       # Authoritative DDL: tables, indexes, RLS
└── tasks.md             # Phase 2 output (/speckit-tasks — NOT created here)
```

### Source Code

```text
src/
├── lib/
│   ├── slots/
│   │   ├── generate-day-slots.ts     # Pure function: generateDaySlots()
│   │   └── validate-slot.ts          # Server-side slot validation helpers
│   └── booking/
│       └── create-booking.ts         # createBooking Server Action (human-authored)
├── app/
│   └── api/
│       └── availability/
│           └── route.ts              # GET /api/availability route handler

supabase/
└── migrations/
    └── 001_slot_scheduling.sql       # DDL from contracts/database.sql

tests/
└── unit/
│   ├── slots/
│   │   ├── generate-day-slots.test.ts    # FR-016 — Principle V REQUIRED
│   │   └── friday-blocking.test.ts       # FR-002, FR-010
└── integration/
    └── bookings/
        └── anti-double-booking.test.ts   # SC-001 — Principle V REQUIRED, real Postgres
```

**Structure Decision**: Single Next.js app. Server Actions and pure utility functions colocated
under `src/lib/`. Supabase migrations in `supabase/migrations/` (standard Supabase CLI layout).

---

## Complexity Tracking

No constitution violations requiring justification.

---

## Phase 0 Artifacts

- [research.md](./research.md) — 9 decisions resolved; no NEEDS CLARIFICATION remaining.

**Key resolved decisions**:
1. Partial unique index (not exclusion constraint) for anti-double-booking
2. Pure TypeScript slot generator (no persisted slots table)
3. `operatingDayDate` (Cairo date) is the Friday check target — not UTC slot time
4. `luxon` for DST-safe Cairo ↔ UTC conversion
5. Optimistic INSERT + catch 23505 (no SELECT-then-INSERT race)
6. Availability query: active bookings range query + TypeScript merge with slot grid
7. `customer_id` as `text` per Constitution constraint
8. RLS uses Clerk third-party auth JWT (not deprecated JWT template)
9. Integration tests MUST run against real Postgres (not mocked)

---

## Phase 1 Artifacts

- [data-model.md](./data-model.md) — Studio, OperatingSchedule, Booking entities; BookingStatus enum; all DB constraints and indexes; SlotWindow computed type; state transition diagram; validation rules
- [contracts/server-actions.ts](./contracts/server-actions.ts) — TypeScript interfaces for `createBooking`, `getAvailability`, `getDaySlots`
- [contracts/database.sql](./contracts/database.sql) — Authoritative DDL: tables, enum, indexes, RLS policies, seed data template
- [quickstart.md](./quickstart.md) — 8 validation scenarios covering SC-001–SC-006

---

## Next Step

Run `/speckit-tasks` to generate `tasks.md` with the full implementation task breakdown.
