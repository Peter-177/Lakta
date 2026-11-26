# Feature Specification: Studio Operating Hours, Slot Scheduling & Anti-Double-Booking Engine

**Feature Branch**: `001-slot-scheduling-availability`

**Created**: 2026-11-24

**Status**: Draft

**Input**: User description: "Studio hours: every day except Friday, 8 AM to [LAST SLOT START TIME — unconfirmed: either 1 AM or 2 AM]. Sessions are fixed 2-hour slots (8am, 10am, 12pm, 2pm, 4pm, 6pm, 8pm, 10pm, 12am, and a final slot still unconfirmed). Enforce anti-double-booking at the database level surviving simultaneous booking attempts. Store all timestamps in UTC (timestamptz) with render conversion to Africa/Cairo."

---

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Customer Views Studio Calendar and Available Slots (Priority: P1)

A customer visits the Lakta Media Production booking page to schedule a photography session. The calendar displays current and upcoming operational days (Saturday through Thursday) and completely blocks Fridays. When the customer clicks a valid date, the system queries active bookings and dynamically displays all fixed 2-hour slots for that day, clearly indicating which slots are available and which are reserved or pending payment.

**Why this priority**: Displaying accurate slot availability is the foundational requirement of the entire booking system. Without this, customers cannot initiate reservations.

**Independent Test**: Can be fully tested by generating slots for a given week, simulating existing bookings, and verifying that the frontend slot picker accurately reflects availability and blocks Fridays.

**Acceptance Scenarios**:

1. **Given** the customer views the booking calendar for the current week, **When** they inspect Friday dates, **Then** all Friday dates are rendered as disabled/closed with a clear "Studio Closed" label.
2. **Given** a customer selects a valid Saturday date, **When** slots are loaded, **Then** slots starting at 08:00, 10:00, 12:00, 14:00, 16:00, 18:00, 20:00, 22:00, 00:00 (and the unconfirmed final slot) are displayed with exact 2-hour durations.
3. **Given** a 14:00 slot already has a booking in `pending_payment`, `proof_uploaded`, or `confirmed` status, **When** another customer views that date, **Then** the 14:00 slot is marked as unavailable and cannot be clicked.

---

### User Story 2 - Concurrent Booking Isolation & Double-Booking Prevention (Priority: P1)

Two customers attempt to reserve the exact same 18:00–20:00 slot on a Saturday at the exact same fraction of a second. Both users click the "Reserve" button simultaneously. The database receives both write transactions. Exactly one transaction succeeds and creates the `pending_payment` record; the other transaction encounters a database-level unique constraint collision and cleanly returns an error indicating that the slot was just claimed.

**Why this priority**: Preventing double-bookings is a non-negotiable hard technical constraint (Constitution Principle II). Studio sessions cannot overlap under any circumstances.

**Independent Test**: Can be tested via parallel integration tests issuing simultaneous HTTP/RPC booking requests to the same slot; asserts that exactly 1 returns HTTP 201/200 and the other returns HTTP 409 Conflict.

**Acceptance Scenarios**:

1. **Given** two simultaneous booking requests for Studio Room 1 at `2026-12-05T16:00:00Z` (18:00 Cairo time), **When** both transactions execute concurrently on Postgres, **Then** exactly one record is committed with status `pending_payment`, and the second transaction is aborted by Postgres unique index `idx_unique_active_studio_slot`.
2. **Given** a rejected concurrent request, **When** the error reaches the API handler, **Then** the user receives a localized, user-friendly message: "This slot was just reserved by another customer. Please select another time."

---

### User Story 3 - Overnight Slot Time Calculation & Calendar Mapping (Priority: P2)

A customer books a late-night session starting at 12:00 AM (midnight) or the final overnight slot. The session crosses midnight into the subsequent calendar day. The system properly correlates the slot to the studio's operational day while recording the exact UTC start and end timestamps.

**Why this priority**: Midnight-crossing sessions are vulnerable to date-parsing bugs and daylight saving discrepancies.

**Independent Test**: Can be independently tested by booking a 12:00 AM – 02:00 AM slot and verifying that UTC timestamps match Africa/Cairo local time across both standard time and DST.

**Acceptance Scenarios**:

1. **Given** an operational day of Thursday, **When** the 12:00 AM slot is selected, **Then** the start time in Cairo is `Friday 00:00:00` and end time is `Friday 02:00:00`, linked to Thursday's operational schedule, and stored in UTC as `Thursday 22:00:00Z` (assuming Cairo UTC+2).
2. **Given** the customer views their confirmed booking in their timezone, **When** displayed, **Then** the UI clearly indicates the session date, start time, and end time in Cairo local time (`Africa/Cairo`).

---

### Edge Cases

- **Daylight Saving Time (DST) Transitions**: Egypt observes DST (switching between UTC+2 and UTC+3). How does the system handle slot generation across transition dates? All slots are calculated from standard wall-clock Cairo time and converted to UTC `timestamptz`. PostgreSQL handles UTC conversions natively via timezone offsets.
- **Cancelled/Expired Slot Re-appearance**: When an existing booking transitions to `expired` or `cancelled_*`, how quickly does the slot reappear as available? Because availability is calculated dynamically against active statuses (`pending_payment`, `proof_uploaded`, `confirmed`), the slot is available immediately upon status change.
- **Direct API Tampering for Friday Bookings**: An attacker crafts a direct POST payload targeting a Friday date. How does the system respond? The server-side booking action independently verifies that the requested slot does not fall on a Friday operational window, throwing HTTP 400 Bad Request before database insertion.

---

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The system MUST define operating studio days as Saturday, Sunday, Monday, Tuesday, Wednesday, and Thursday.
- **FR-002**: The system MUST strictly designate Friday as closed, prohibiting slot generation and booking creation for any Friday hours.
- **FR-003**: The system MUST generate fixed sessions of exactly 2 hours (120 minutes) duration.
- **FR-004**: Daily standard slots MUST start at the following Cairo local times: 08:00, 10:00, 12:00, 14:00, 16:00, 18:00, 20:00, 22:00, and 00:00 (midnight).
- **FR-005**: The system MUST schedule the final daily slot starting at 02:00 AM Cairo time (session window: 02:00 AM – 04:00 AM).
- **FR-006**: The system MUST enforce a single studio room/resource model with zero parallel bookings.
- **FR-007**: The database MUST enforce an anti-double-booking constraint preventing overlapping active bookings for the same slot (Constitution Principle II).
- **FR-008**: Active booking statuses that lock a slot MUST be: `pending_payment`, `proof_uploaded`, and `confirmed`.
- **FR-009**: Inactive booking statuses that release a slot MUST be: `expired`, `cancelled_refundable`, and `cancelled_forfeited`.
- **FR-010**: All timestamps MUST be stored in PostgreSQL as `timestamptz` in UTC (Constitution Principle III).
- **FR-011**: Conversion of timestamps to `Africa/Cairo` MUST occur exclusively at the presentation/render layer (Constitution Principle III).
- **FR-012**: Service packages and durations MUST strictly adhere to the uniform 2-hour session duration with 200 EGP deposit across all booking types.

---

### Key Entities *(include if feature involves data)*

- **`studios`**: Represents the physical studio facility.
  - `id`: UUID (Primary Key)
  - `name`: Text (e.g., "Lakta Media Production - Main Studio")
  - `timezone`: Text (Default: `'Africa/Cairo'`)
  - `is_active`: Boolean (Default: `true`)
  - `created_at`: Timestamptz (UTC)

- **`studio_schedules`**: Operating rules per day of week.
  - `id`: UUID (Primary Key)
  - `studio_id`: UUID (Foreign Key to `studios.id`)
  - `day_of_week`: Smallint (0 = Sunday, 1 = Monday, ..., 5 = Friday, 6 = Saturday)
  - `is_closed`: Boolean (`true` for Friday = 5)
  - `open_time_local`: Time (Default: `'08:00:00'`)
  - `close_time_local`: Time (Default: `'04:00:00'`)

- **`bookings`**: Customer session reservations.
  - `id`: UUID (Primary Key)
  - `studio_id`: UUID (Foreign Key to `studios.id`)
  - `customer_id`: Text (Clerk user ID)
  - `slot_start_utc`: Timestamptz (UTC, mandatory)
  - `slot_end_utc`: Timestamptz (UTC, mandatory)
  - `status`: BookingStatus Enum (`'pending_payment'`, `'proof_uploaded'`, `'confirmed'`, `'expired'`, `'cancelled_refundable'`, `'cancelled_forfeited'`)
  - `created_at`: Timestamptz (UTC)
  - `updated_at`: Timestamptz (UTC)

#### Database Constraints (Postgres DDL)
```sql
-- Anti-double-booking unique constraint on active bookings
CREATE UNIQUE INDEX idx_unique_active_studio_slot ON bookings (
    studio_id,
    slot_start_utc
) WHERE status IN ('pending_payment', 'proof_uploaded', 'confirmed');
```

---

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: 100% of concurrent booking attempts on an identical slot result in exactly one successful reservation and zero double-bookings, verified by automated load testing.
- **SC-002**: Slot availability API endpoint returns available/busy statuses for a 30-day window in less than 150 milliseconds.
- **SC-003**: 0% timezone skew or date boundary errors across standard and daylight saving time periods.
- **SC-004**: Friday slots are 100% unavailable across all calendar views and API query parameters.

---

## Assumptions

- Lakta Media Production operates a single main studio space with one booking queue (no parallel studio sessions).
- Friday is a religious and operational rest day; no appointments can be scheduled on Friday under standard operating procedures.
- The standard session length is 2 hours; cleaning and turnaround buffers are managed within the 2-hour window or studio operational policy unless clarified otherwise.
- The server host clock is synchronized with NTP and PostgreSQL stores all timestamps in UTC without alteration.
