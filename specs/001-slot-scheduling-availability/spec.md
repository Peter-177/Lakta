# Feature Specification: Studio Operating Hours, Slot Scheduling & Anti-Double-Booking

> ## Amendment 2026-11-26: hourly, multi-session orders
>
> Approved by the user. **Where this conflicts with the text below, this section wins.**
>
> - Time is booked by the hour on the operating day (08:00 to 04:00 Cairo), replacing the fixed 2-hour slots.
> - Each continuous session is at least 2 hours.
> - One order may hold several separate sessions, on the same or different days. It has one reference code, one hold, one receipt and one admin decision.
> - The deposit is 200 EGP per 2 hours (100 EGP per hour) over all sessions, computed on the server.
> - One order holds at most 20 hours. This limit is an implementation default and can be changed.
> - A customer still has at most one unpaid order. No two active orders may overlap in any hour.
> - Cancellation applies to the whole order. The free-cancellation deadline and the "session started" rules use the first session.
> - The Supabase schema and SQL functions (migrations 001 to 008) do NOT implement this amendment yet. A new migration with a database-level overlap constraint is required before moving to Supabase (Constitution Principle II).


**Feature Branch**: `001-slot-scheduling-availability`

**Created**: 2026-11-24

**Status**: Draft

**Input**: User description: "Create a specification for the feature described in doc/001-slot-scheduling-availability.md — studio operating hours (every day except Friday), fixed 2-hour slots starting 8 AM, guaranteed prevention of double-booking under simultaneous attempts, and consistent time handling with display in Cairo local time."

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Customer Views Studio Calendar and Available Slots (Priority: P1)

A customer visits the Lakta Media Production booking page to schedule a photography session. The calendar shows upcoming operating days (Saturday through Thursday) and clearly marks every Friday as closed. When the customer picks an operating date, the system shows all fixed 2-hour slots for that day and indicates which are available and which are already taken (reserved, awaiting payment, or awaiting payment verification).

**Why this priority**: Accurate slot availability is the foundation of the booking experience. Without it, customers cannot start a reservation.

**Independent Test**: Generate slots for a given week, simulate existing bookings, and verify the slot picker shows correct availability and blocks Fridays.

**Acceptance Scenarios**:

1. **Given** a customer views the booking calendar for the current week, **When** they look at any Friday, **Then** it is shown as disabled with a clear "Studio Closed" label and cannot be selected.
2. **Given** a customer selects a Saturday, **When** slots load, **Then** slots starting at 08:00, 10:00, 12:00, 14:00, 16:00, 18:00, 20:00, 22:00, 00:00 and 02:00 (Cairo time) are shown, each lasting exactly 2 hours.
3. **Given** the 14:00 slot has a booking that is awaiting payment, has payment proof uploaded, or is confirmed, **When** another customer views that date, **Then** the 14:00 slot shows as unavailable and cannot be selected.
4. **Given** a booking on a slot is expired or cjancelled, **When** any customer next views that date, **Then** the slot shows as available again.

---

### User Story 2 - Concurrent Booking Isolation & Double-Booking Prevention (Priority: P1)

Two customers try to reserve the same 18:00–20:00 slot on a Saturday at virtually the same instant. Exactly one reservation succeeds and is held pending payment; the other customer is told the slot was just taken and is invited to choose another time.

**Why this priority**: Studio sessions can never overlap. A double-booking is a direct customer-facing and financial failure, so this guarantee must hold regardless of how the request arrives.

**Independent Test**: Issue many simultaneous booking requests for the same slot and confirm exactly one succeeds and all others are rejected as conflicts.

**Acceptance Scenarios**:

1. **Given** two simultaneous booking requests for the same studio slot, **When** both are processed, **Then** exactly one booking is created in "pending payment" status and the other request is rejected as a conflict.
2. **Given** a rejected concurrent request, **When** the customer sees the outcome, **Then** they get a clear message: "This slot was just reserved by another customer. Please select another time."
3. **Given** a slot whose previous booking has expired or been cancelled, **When** a new customer books it, **Then** the booking succeeds.

---

### User Story 3 - Overnight Slot Time Calculation & Calendar Mapping (Priority: P2)

A customer books a late-night session starting at 12:00 AM (midnight) or the final 02:00 AM slot. The session belongs to the previous calendar day's operating schedule but takes place after midnight. The customer sees the correct real date and times, in Cairo local time, for their booking.

**Why this priority**: Midnight-crossing sessions are prone to date and time-zone errors, but they affect a subset of bookings, so they rank below core availability and double-booking prevention.

**Independent Test**: Book the 12:00 AM slot on a Thursday and verify the displayed and stored times are correct in both standard time and daylight saving time.

**Acceptance Scenarios**:

1. **Given** an operating day of Thursday, **When** the 12:00 AM slot is selected, **Then** the session is shown as Friday 00:00–02:00 Cairo time, remains attributed to Thursday's operating schedule, and is allowed even though Friday is a closed day.
2. **Given** a customer views a confirmed booking, **When** it is displayed, **Then** the session date, start time, and end time are shown in Cairo local time.
3. **Given** a booking date falls in a period when Cairo observes daylight saving time, **When** the booking is displayed, **Then** the Cairo local time shown matches the slot the customer chose.

---

### Edge Cases

- **Daylight saving transitions**: Egypt observes daylight saving time. Slot times are defined by Cairo wall-clock time, so a slot at 18:00 is always 18:00 Cairo time before and after a transition, with no skipped, duplicated, or shifted slots.
- **Slot reappearance after release**: When a booking expires or is cancelled, its slot becomes available immediately, with no delay or manual step.
- **Direct tampering for Friday bookings**: A request that targets a Friday operating day is rejected with a clear "invalid request" outcome, regardless of how it is submitted.
- **Friday-dated overnight slots**: Slots after midnight on Friday's calendar date (00:00 and 02:00) belong to Thursday's operating day and remain bookable. Slots after midnight on Saturday's calendar date belong to Friday's (closed) operating day and are not offered.
- **Past slots**: Slots whose start time has already passed are not offered for booking.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The system MUST treat Saturday, Sunday, Monday, Tuesday, Wednesday, and Thursday as operating days.
- **FR-002**: The system MUST treat Friday as closed: no slots are shown and no bookings can be created for a Friday operating day.
- **FR-003**: The system MUST offer sessions of exactly 2 hours (120 minutes).
- **FR-004**: Each operating day MUST offer slots starting at 08:00, 10:00, 12:00, 14:00, 16:00, 18:00, 20:00, 22:00, 00:00 (midnight), and 02:00 Cairo local time, the last ending at 04:00.
- **FR-005**: The system MUST model a single studio with one booking queue; no two bookings may occupy the same slot.
- **FR-006**: The system MUST guarantee at the data-storage level that no two active bookings can exist for the same studio slot, including when requests arrive simultaneously (Constitution Principle II). Application-level or front-end checks alone are not sufficient.
- **FR-007**: Bookings in "pending payment", "proof uploaded", or "confirmed" status MUST hold their slot (active).
- **FR-008**: Bookings in "expired", "cancelled (refundable)", or "cancelled (forfeited)" status MUST release their slot.
- **FR-009**: When a booking attempt loses a conflict, the system MUST report a distinct, localized, user-friendly "slot just reserved" message and MUST NOT create a partial or duplicate booking.
- **FR-010**: The system MUST validate every booking request on the server, independent of what the interface allows, rejecting requests for Friday operating days, non-grid start times, and past slots (Constitution Principle IV).
- **FR-011**: All times MUST be stored in UTC with full date and time-zone precision (Constitution Principle III).
- **FR-012**: Conversion to Africa/Cairo local time MUST occur only when presenting times to users (Constitution Principle III).
- **FR-013**: Every booking MUST be a uniform 2-hour session with a 200 EGP deposit, regardless of booking type.
- **FR-014**: Overnight slots (00:00 and 02:00) MUST be attributed to the operating day on which the session was scheduled to begin, while displaying their true calendar date to the customer.
- **FR-015**: Slot availability MUST reflect the latest booking states at the moment it is viewed, and a customer MUST be able to see availability for at least the next 30 days.
- **FR-016**: Time calculation and slot-status logic MUST be covered by automated tests before release (Constitution Principle V).

### Key Entities *(include if feature involves data)*

- **Studio**: The physical facility available for booking. Has a name, a home time zone (Africa/Cairo), and an active/inactive state. Exactly one studio is in scope.
- **Operating Schedule**: Per-weekday rules for the studio: whether the day is closed (Friday) and the day's opening and last-slot times in Cairo local time.
- **Slot**: A fixed 2-hour bookable window on an operating day, identified by studio and start time. Available when it has no active booking.
- **Booking**: A customer's reservation of one slot. Holds the studio, the customer identity, the slot start and end times, a status (pending payment, proof uploaded, confirmed, expired, cancelled refundable, cancelled forfeited), and creation and update times. Only active statuses hold the slot.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: In automated stress testing, 100% of simultaneous booking attempts on the same slot produce exactly one successful reservation and zero double-bookings.
- **SC-002**: Customers see availability for a 30-day window in under 1 second.
- **SC-003**: Zero time-zone or date-boundary errors across standard time and daylight saving periods, including midnight-crossing slots.
- **SC-004**: Friday operating days are unavailable in 100% of calendar views and booking attempts.
- **SC-005**: 100% of customers who lose a simultaneous booking race see the "slot just reserved" message and can pick another slot without restarting the process.
- **SC-006**: A released slot (expired or cancelled booking) is shown as available to the next viewer within 5 seconds.

## Assumptions

- Lakta Media Production has a single studio space with one booking queue; no parallel sessions.
- Friday is a rest day; no sessions begin on a Friday operating day. Sessions that begin on Thursday's operating day and run past midnight into Friday's calendar date are permitted.
- The final daily slot starts at 02:00 Cairo time. The original request left the last start time as "1 AM or 2 AM", but a 1 AM start would break the uniform 2-hour grid (08:00, 10:00, … 00:00), whereas 02:00 continues it and matches the requirements in the source document.
- Standard session length is 2 hours; any cleaning or turnaround buffer is handled within the 2-hour window or by studio policy.
- Booking creation, payment proof, confirmation, expiry, and cancellation workflows are separate features; this feature covers only the slot definitions, availability, and conflict guarantees they rely on.
- Customers are identified by the existing authentication system; availability can be viewed without signing in, but booking requires it.
- Server clocks are synchronized, and times are stored unaltered in UTC.
