# Feature Specification: Cancellation Policy & Manual Refund Engine

**Feature Branch**: `005-cancellation-refund-policy`

**Created**: 2026-11-24

**Status**: Draft

**Input**: User description: "Free cancellation window after confirmation: min(confirmed_at + 24 hours, session_start_time - 24 hours). I.e., 24 hours from admin confirmation, but never extending into the 24 hours immediately before the session itself. Cancelling inside that window: cancelled_refundable. Admin manually sends the 200 EGP back via InstaPay (no automated refund). Cancelling after that window: cancelled_forfeited. Deposit is not returned. Cancelling a booking (either outcome) returns the slot to available."

---

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Customer Cancels Within the Free Refundable Window (Priority: P1)

A customer has a confirmed photography session scheduled 5 days from now. The booking was confirmed by the admin 4 hours ago. Due to an unexpected conflict, the customer logs into their account, navigates to their booking details, and clicks "Cancel Booking". The system server-side calculates the free cancellation deadline using the exact mathematical formula: `min(confirmed_at + 24 hours, session_start_time - 24 hours)`. Since the current time is well within the 24 hours since confirmation and also more than 24 hours before the session start, the cancellation is marked as eligible for refund. The booking transitions to `cancelled_refundable`. The slot is immediately released to the studio calendar as available. The customer's UI informs them: "Booking Cancelled — Your 200 EGP deposit will be refunded to your InstaPay account within 24–48 hours."

**Why this priority**: Customer trust and consumer protection depend on fair, predictable cancellation rules that protect early cancellations while compensating the studio for late cancellations.

**Independent Test**: Can be tested by creating a confirmed booking with `confirmed_at = NOW() - INTERVAL '2 hours'` and `session_start = NOW() + INTERVAL '72 hours'`, invoking the cancellation action, and verifying status transitions to `cancelled_refundable` and slot becomes bookable.

**Acceptance Scenarios**:

1. **Given** a confirmed booking where `NOW() <= min(confirmed_at + 24h, session_start - 24h)`, **When** cancellation is submitted, **Then** `bookings.status` changes to `'cancelled_refundable'`.
2. **Given** the cancellation completes, **When** another customer views the studio calendar for that slot, **Then** the slot is immediately displayed as available for new booking.
3. **Given** the cancellation is refundable, **When** the admin views the dashboard, **Then** a manual refund task is added to the "Pending Refunds" list showing the customer's phone/InstaPay details and 200 EGP amount.

---

### User Story 2 - Customer Cancels Outside the Free Window (Forfeited Deposit) (Priority: P1)

A customer has a confirmed booking that was confirmed 3 days ago. The customer decides to cancel 48 hours before their session. The system evaluates `min(confirmed_at + 24 hours, session_start_time - 24 hours)`. Because more than 24 hours have elapsed since `confirmed_at`, the free cancellation window has lapsed. When the customer initiates cancellation, the UI displays a clear confirmation modal: "Late Cancellation Warning: Cancelling now is outside the free cancellation window. Your 200 EGP deposit will be forfeited." Upon customer confirmation, the booking transitions to `cancelled_forfeited`, the slot is freed, and no refund task is generated.

**Why this priority**: Protects the studio against lost revenue from short-notice schedule changes where the slot cannot easily be rebooked.

**Independent Test**: Can be tested by creating a booking with `confirmed_at = NOW() - INTERVAL '48 hours'`, confirming cancellation, and asserting that status transitions to `cancelled_forfeited` and no refund obligation is created.

**Acceptance Scenarios**:

1. **Given** a confirmed booking where `NOW() > min(confirmed_at + 24h, session_start - 24h)`, **When** the customer cancels, **Then** `bookings.status` changes to `'cancelled_forfeited'`.
2. **Given** the booking is forfeited, **When** the cancellation completes, **Then** the slot immediately returns to available inventory, and the customer receives an email confirming the cancellation and forfeited deposit.

---

### User Story 3 - Admin Processes Manual InstaPay Refund (Priority: P2)

An administrator views the "Pending Refunds" tab in the admin portal. They see the customer whose booking transitioned to `cancelled_refundable`. The portal shows the customer's name, mobile number, original transfer receipt reference, and the 200 EGP amount. The admin opens their InstaPay mobile application, initiates a 200 EGP transfer to the customer, returns to the dashboard, enters the InstaPay refund transaction reference, and clicks "Mark as Refunded". The record transitions to `refund_completed`.

**Why this priority**: Because the studio uses manual InstaPay transfers with no automated gateway refund API, clear operational tracking is required to ensure 100% of eligible customer refunds are disbursed.

**Independent Test**: Can be tested by transitioning a `cancelled_refundable` booking to refunded status via the admin refund action, verifying timestamps and admin identity are stamped.

**Acceptance Scenarios**:

1. **Given** a booking in `cancelled_refundable`, **When** the admin clicks "Mark Refund Disbursed" and supplies the transfer note, **Then** `refund_records.status` updates to `'completed'`, and `refund_records.refunded_at` is set to `NOW()`.

---

### Edge Cases

- **Session Booked Under 24 Hours in Advance**: A customer books a session on Wednesday at 10:00 AM for Thursday at 08:00 AM (22 hours away). The booking is confirmed by admin at 10:30 AM. What is the free cancellation window?
  - `confirmed_at + 24 hours` = Thursday 10:30 AM.
  - `session_start_time - 24 hours` = Wednesday 08:00 AM (which is in the past!).
  - `min(Thursday 10:30 AM, Wednesday 08:00 AM)` = Wednesday 08:00 AM.
  - Since current time (Wednesday 10:30 AM) is already greater than the calculated deadline, there is **zero free cancellation window**. Any subsequent cancellation is automatically `cancelled_forfeited`. The UI must explicitly notify the customer of this non-refundable policy during booking confirmation.
- **Cancellation Request Exactly on the Second**: What happens if a request arrives at the boundary second? The Postgres comparison uses `>=` and `<=`. If `current_timestamp <= deadline`, it is refundable; otherwise forfeited.
- **Race Condition with Session Completion**: Customer attempts to cancel a session that is already underway or past. Cancellation is rejected by server if `NOW() >= session_start_time`.

---

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: All cancellation decisions and window calculations MUST execute on the server using UTC timestamps (Constitution Principle III & IV).
- **FR-002**: The system MUST calculate the free cancellation deadline using the exact mathematical formula:
  $$\text{Free Deadline} = \min(\text{confirmed\_at} + 24\text{ hours}, \text{slot\_start\_utc} - 24\text{ hours})$$
- **FR-003**: If `current_utc <= Free Deadline`, the cancellation MUST transition `bookings.status` to `'cancelled_refundable'`.
- **FR-004**: If `current_utc > Free Deadline`, the cancellation MUST transition `bookings.status` to `'cancelled_forfeited'`.
- **FR-005**: In both cancellation outcomes (`cancelled_refundable` and `cancelled_forfeited`), the slot MUST be immediately released to available inventory.
- **FR-006**: The system MUST NOT initiate automated bank refunds; all refunds MUST be executed manually by studio administrators via InstaPay transfer.
- **FR-007**: The system MUST provide an admin interface to track and reconcile pending manual InstaPay refunds of 200 EGP.
- **FR-008**: The customer UI MUST clearly display the exact cancellation policy, calculated deadline in Cairo time, and whether a cancellation will be refundable before the customer confirms cancellation.
- **FR-009**: All cancellation logic and window calculation code MUST have 100% unit test coverage before merge (Constitution Principle V).
- **FR-010**: All cancellation actions MUST be authored with human developer verification (Constitution Principle I).

---

### Key Entities *(include if feature involves data)*

- **`bookings` (Cancellation Fields)**:
  - `status`: `'cancelled_refundable'` or `'cancelled_forfeited'`
  - `cancelled_at`: Timestamptz (UTC)
  - `cancelled_by_clerk_id`: Text
  - `cancellation_reason`: Text (Nullable)
  - `free_cancellation_deadline_utc`: Timestamptz (Computed/Recorded)

- **`refund_records`**:
  - `id`: UUID (Primary Key)
  - `booking_id`: UUID (Foreign Key to `bookings.id`, Unique Constraint)
  - `customer_id`: Text (Clerk User ID)
  - `amount_egp`: Numeric(10, 2) (Default: `200.00`)
  - `customer_instapay_ipa`: Text
  - `customer_phone`: Text
  - `status`: Text (`'pending'`, `'completed'`, `'rejected'`)
  - `refunded_by_admin_id`: Text (Nullable)
  - `instapay_reference`: Text (Nullable)
  - `refunded_at`: Timestamptz (UTC, Nullable)
  - `created_at`: Timestamptz (UTC, Default: `NOW()`)

---

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: 100% of cancellation calculations match the formal mathematical formula across all unit test boundary scenarios.
- **SC-002**: 100% of cancelled slots become available for new bookings within 1 second of cancellation commit.
- **SC-003**: 0% accidental automated gateway calls (all refunds handled via tracked manual InstaPay workflow).
- **SC-004**: 100% of refundable cancellations generate a traceable `refund_records` entry in the admin queue.

---

## Assumptions

- Studio staff performs manual InstaPay refunds within 48 hours of an eligible customer cancellation.
- Customers provide their InstaPay phone number or handle during the cancellation confirmation flow to ensure prompt refund dispatch.
