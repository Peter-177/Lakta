# Data Model: Studio Operating Hours, Slot Scheduling & Anti-Double-Booking

**Branch**: `001-slot-scheduling-availability` | **Phase**: 1 | **Date**: 2026-11-25

---

## Entity 1 — Studio

The physical facility. Exactly one row in scope (single studio model, FR-005).

| Column | Type | Constraints | Notes |
|---|---|---|---|
| `id` | `uuid` | PK, `DEFAULT gen_random_uuid()` | |
| `name` | `text` | NOT NULL | e.g., "Lakta Media Production - Main Studio" |
| `timezone` | `text` | NOT NULL, DEFAULT `'Africa/Cairo'` | IANA zone name |
| `is_active` | `boolean` | NOT NULL, DEFAULT `true` | |
| `created_at` | `timestamptz` | NOT NULL, DEFAULT `now()` | UTC |

---

## Entity 2 — OperatingSchedule

Per-weekday operating rules for the studio.

| Column | Type | Constraints | Notes |
|---|---|---|---|
| `id` | `uuid` | PK, `DEFAULT gen_random_uuid()` | |
| `studio_id` | `uuid` | NOT NULL, FK → `studios.id` | |
| `day_of_week` | `smallint` | NOT NULL, CHECK (0–6) | 0=Sunday, 1=Monday, …, 5=Friday, 6=Saturday |
| `is_closed` | `boolean` | NOT NULL | `true` for Friday (day_of_week=5) |
| `open_time_local` | `time` | NOT NULL, DEFAULT `'08:00:00'` | Cairo wall-clock open |
| `last_slot_start_local` | `time` | NOT NULL, DEFAULT `'02:00:00'` | Cairo wall-clock last slot start |

**Seed data** (10 slots/day, 2h each, last slot 02:00–04:00):
- days 0,1,2,3,4,6 (Sun–Thu + Sat): `is_closed=false`, `open='08:00'`, `last_slot_start='02:00'`
- day 5 (Fri): `is_closed=true`

---

## Entity 3 — Booking

A customer's reservation of a 2-hour slot.

| Column | Type | Constraints | Notes |
|---|---|---|---|
| `id` | `uuid` | PK, `DEFAULT gen_random_uuid()` | |
| `studio_id` | `uuid` | NOT NULL, FK → `studios.id` | |
| `customer_id` | `text` | NOT NULL | Clerk user ID string (NOT uuid — Constitution constraint) |
| `operating_day_date` | `date` | NOT NULL | Cairo calendar date of the operating day |
| `slot_start_utc` | `timestamptz` | NOT NULL | UTC start of the 2-hour session |
| `slot_end_utc` | `timestamptz` | NOT NULL | UTC end of the session (always start + 2h) |
| `status` | `booking_status` | NOT NULL | Enum; see below |
| `deposit_amount_egp` | `numeric(10,2)` | NOT NULL, DEFAULT `200.00` | 200 EGP deposit (FR-013) |
| `created_at` | `timestamptz` | NOT NULL, DEFAULT `now()` | |
| `updated_at` | `timestamptz` | NOT NULL, DEFAULT `now()` | Maintained by trigger or application |

---

## Enum — BookingStatus

```sql
CREATE TYPE booking_status AS ENUM (
  'awaiting_payment',
  'proof_uploaded',
  'confirmed',
  'expired',
  'cancelled_refundable',
  'cancelled_forfeited'
);
```

**Active statuses** (slot held, FR-007): `awaiting_payment`, `proof_uploaded`, `confirmed`

**Inactive statuses** (slot released, FR-008): `expired`, `cancelled_refundable`, `cancelled_forfeited`

---

## Database Constraints and Indexes

```sql
-- Anti-double-booking: at most one active booking per studio slot (FR-006, FR-007)
-- Satisfies Constitution Principle II.
CREATE UNIQUE INDEX idx_unique_active_studio_slot
  ON bookings (studio_id, slot_start_utc)
  WHERE status IN ('awaiting_payment', 'proof_uploaded', 'confirmed');

-- Performance index for availability range queries (FR-015, SC-002)
CREATE INDEX idx_bookings_active_range
  ON bookings (studio_id, slot_start_utc)
  WHERE status IN ('awaiting_payment', 'proof_uploaded', 'confirmed');

-- Index for customer booking history
CREATE INDEX idx_bookings_customer
  ON bookings (customer_id, slot_start_utc DESC);
```

---

## Computed Entity — SlotWindow (TypeScript, not persisted)

A generated slot for a given operating day. Produced by `generateDaySlots()`; never stored.

| Field | Type | Notes |
|---|---|---|
| `operatingDayDate` | `string` | ISO date in Cairo (YYYY-MM-DD) |
| `slotIndex` | `number` | 0–9 (position in the day's grid) |
| `startCairoTime` | `string` | HH:MM, e.g. `"08:00"`, `"00:00"`, `"02:00"` |
| `startUtc` | `Date` | UTC start timestamp |
| `endUtc` | `Date` | UTC end timestamp (startUtc + 120 min) |
| `status` | `SlotStatus` | `'available'` \| `'reserved'` \| `'past'` \| `'closed'` |

**10 slot start times** per operating day (Cairo wall-clock):
`08:00, 10:00, 12:00, 14:00, 16:00, 18:00, 20:00, 22:00, 00:00, 02:00`

The 00:00 and 02:00 slots display on the next calendar date in Cairo but belong to the current
operating day (`operatingDayDate`).

---

## Booking State Transitions

```
                    ┌──────────────────────┐
                    │   (slot not held)    │
                    └────────┬─────────────┘
                             │ customer books
                             ▼
                    ┌────────────────────┐
                    │  awaiting_payment  │  ← slot held
                    └────────┬───────────┘
              ┌──────────────┼─────────────────┐
              │              │                 │
        upload proof    hold expires     admin cancels
              │              │                 │
              ▼              ▼                 ▼
     ┌───────────────┐  ┌─────────┐    ┌────────────────────┐
     │ proof_uploaded│  │ expired │    │ cancelled_*        │
     └───────┬───────┘  └─────────┘    └────────────────────┘
             │  ← slot held  ↑ slot released ↑ slot released
      ┌──────┴──────┐
      │             │
   confirm       reject
      │             │
      ▼             │ (→ awaiting_payment or cancelled)
  ┌───────────┐     │  [handled by spec 002/004]
  │ confirmed │     │
  └───────────┘
   ← slot held
```

Status transitions outside this feature's scope (spec 002, 004):
- `awaiting_payment` → `proof_uploaded` (payment proof upload)
- `proof_uploaded` → `confirmed` (admin confirm)
- `proof_uploaded` → `awaiting_payment` (admin reject, retry allowed)
- `confirmed` → `cancelled_refundable` / `cancelled_forfeited` (cancellation rules)

This feature defines: the `awaiting_payment` creation on booking, and the slot-held/slot-released
distinction for availability queries.

---

## Relationships

```
studios ──< studio_schedules (one studio, 7 schedule rows, one per weekday)
studios ──< bookings (one studio, many bookings)
bookings.customer_id → Clerk user (text, no FK — Clerk is external auth)
```

---

## Validation Rules

| Rule | Where enforced |
|---|---|
| `operating_day_date` is not a Friday | Server Action (FR-010) + unit test |
| `slot_start_utc` matches a valid grid time for `operating_day_date` | Server Action (FR-010) |
| `slot_start_utc` is not in the past | Server Action (FR-010) |
| No two active bookings for same `(studio_id, slot_start_utc)` | Partial unique index (FR-006) |
| `slot_end_utc = slot_start_utc + interval '2 hours'` | Server Action + DB CHECK |
| `customer_id` is non-empty text | NOT NULL constraint |
| `deposit_amount_egp = 200.00` | DEFAULT + application logic |
