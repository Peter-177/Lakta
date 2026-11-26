# Feature Specification: Admin Verification Dashboard & Booking Lifecycle

**Feature Branch**: `004-admin-dashboard-review`

**Created**: 2026-11-25

**Status**: Draft

**Input**: User description: "Create a specification for the feature described in doc/004-admin-dashboard-review.md" — a studio admin reviews payment proof in an admin dashboard and either confirms the booking (the confirmation time is recorded and the customer's booking page shows the confirmation) or rejects it (the booking returns to awaiting payment with a fresh re-upload deadline). The relevant people are emailed. Bookings with no proof after 12 hours expire automatically. All status changes happen on the server, and admin actions require a server-side role check.

**Builds on**: `001-slot-scheduling-availability` (slots, operating days, slot release), `002-booking-payment-lifecycle` (booking statuses, 12-hour hold, audit and notification records) and `003-payment-proof-storage` (receipt upload and temporary private receipt links). This specification details the admin review, automatic expiry and dashboard parts of `002`.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Admin Verifies a Receipt and Confirms the Booking (Priority: P1)

A studio admin opens the admin dashboard and sees the review queue: every booking with uploaded proof, longest-waiting first, with the customer's name, the session time in Cairo time and the 200 EGP deposit. The admin opens one, views the receipt, checks the studio's InstaPay account to make sure the money arrived, and selects "Confirm Booking". The booking becomes confirmed, and the customer is told.

**Why this priority**: Manual verification is the only way a payment is accepted, so no booking becomes firm without it.

**Independent Test**: As an admin, confirm a "proof uploaded" booking and verify the status, confirmation time, audit record, customer email attempt and customer booking page. Repeat as a non-admin and verify it is refused.

**Acceptance Scenarios**:

1. **Given** several "proof uploaded" bookings, **When** an admin opens the review queue, **Then** they are listed with the longest-waiting first, each showing customer name, Cairo session time and the 200 EGP deposit.
2. **Given** a "proof uploaded" booking, **When** an admin confirms it, **Then** it becomes "confirmed", the confirmation time is recorded, an audit record identifies the admin, a confirmation email to the customer is attempted, and the booking leaves the queue.
3. **Given** the customer has the booking page open, **When** the admin confirms, **Then** on the page's next automatic update or refresh it shows a green "Confirmed" status with studio location directions and preparation guidelines.
4. **Given** the email service is failing, **When** an admin confirms, **Then** the confirmation still succeeds and the email failure is recorded.

---

### User Story 2 - Admin Rejects a Receipt and the Customer Can Try Again (Priority: P1)

A receipt shows the wrong amount, a transfer to another account, or is too blurry to read. The admin enters a reason and selects "Reject Proof". The booking returns to awaiting payment with a new 12-hour re-upload deadline, and the slot stays held. The customer sees the reason, a new countdown and a re-upload option.

**Why this priority**: It stops unpaid or mistaken reservations while letting genuine customers fix an error without losing their slot.

**Independent Test**: Reject a "proof uploaded" booking with a reason and verify the status, saved reason, rejection count, new deadline, kept earlier receipt, audit record and what the customer sees.

**Acceptance Scenarios**:

1. **Given** a "proof uploaded" booking for a session more than 12 hours away, **When** an admin rejects it with the reason "Amount does not match 200 EGP", **Then** it returns to "awaiting payment", the reason is saved and audited, the rejection count rises by one, and the new deadline is exactly 12 hours after the rejection.
2. **Given** a rejection without a reason, or with only spaces, **When** the admin submits it, **Then** it is refused and nothing changes.
3. **Given** a rejected booking, **When** the customer views it, **Then** they see the reason, a re-upload option and a countdown to the new deadline.
4. **Given** a rejected booking, **When** another customer views the calendar, **Then** the slot is still unavailable.
5. **Given** a rejected booking, **When** it is reviewed later, **Then** the earlier receipt has been kept as private history.
6. **Given** a completed rejection, **When** it is saved, **Then** an email to the customer is attempted, and an email failure does not undo the rejection.

---

### User Story 3 - Unpaid Bookings Expire Automatically (Priority: P1)

A customer reserves a slot and never uploads proof. After the deadline passes, the system expires the booking without anyone having to act, records the event, and makes the slot bookable again.

**Why this priority**: Without it, abandoned checkouts would keep blocking studio time.

**Independent Test**: Create an unpaid booking past its deadline, let automatic expiry run, and verify the booking is expired, audited and its slot can be booked by someone else.

**Acceptance Scenarios**:

1. **Given** an "awaiting payment" booking past its deadline, **When** automatic expiry runs, **Then** it becomes "expired" and an audit record names the system as the actor.
2. **Given** a booking has just expired, **When** another customer views that date, **Then** the slot is available and can be reserved.
3. **Given** bookings that are "proof uploaded", "confirmed", cancelled or already expired, or are "awaiting payment" with time remaining, **When** automatic expiry runs, **Then** none of them change.
4. **Given** several overdue bookings, **When** expiry runs, **Then** all are processed, and a failure on one does not prevent the others from expiring.
5. **Given** a rejected booking whose re-upload deadline passes with no new proof, **When** expiry runs, **Then** it expires like any other unpaid booking.

---

### User Story 4 - Only Admins Can Use the Admin Area (Priority: P1)

Signed-out visitors and ordinary customers cannot see admin pages or booking data and cannot perform any admin action, even if they bypass the interface and send requests directly.

**Why this priority**: Admin access controls whether bookings count as paid and exposes customers' personal and banking information.

**Independent Test**: Attempt every admin page and action as a signed-out visitor and as a non-admin customer, both through the interface and directly, and verify that all are refused with no data shown or changed.

**Acceptance Scenarios**:

1. **Given** a signed-in customer without the admin role, **When** they open an admin page, **Then** access is refused and no booking data is returned.
2. **Given** the same customer, **When** they send a confirm or reject request directly, **Then** it is refused as forbidden and nothing changes.
3. **Given** a signed-out visitor, **When** they attempt any admin page or action, **Then** it is refused.
4. **Given** a person whose admin role has been removed, **When** they attempt an admin action after the removal takes effect, **Then** it is refused even if admin controls are still visible on their screen.

---

### User Story 5 - Dashboard Overview and Filters (Priority: P2)

The studio manager opens the dashboard to plan the week. It shows three summary cards (Confirmed This Week, Pending Proofs, Today's Sessions), a date-range picker and status filters: All, Pending Review, Confirmed, Cancelled and Expired.

**Why this priority**: It helps staff manage the studio's workload, but review and expiry work without it.

**Independent Test**: Load a known mix of bookings, apply each filter and several date ranges, and check the lists and card counts against the expected results.

**Acceptance Scenarios**:

1. **Given** bookings in several statuses, **When** the admin selects "Pending Review", **Then** only "proof uploaded" bookings appear, longest-waiting first.
2. **Given** both kinds of cancelled booking exist, **When** the admin selects "Cancelled", **Then** both refundable and forfeited cancellations appear and can be told apart.
3. **Given** a date range, **When** it is applied with a status filter, **Then** only bookings matching both are listed, including sessions on the first and last days of the range.
4. **Given** a known set of bookings, **When** the dashboard loads, **Then** each card shows the correct count.
5. **Given** a filter matches nothing, **When** it is applied, **Then** a clear empty message is shown.

---

### Edge Cases

- **Two admins act on one booking**: Only the first confirm or reject takes effect. The second admin is told "Booking was already processed by another administrator", sees the current status, and changes nothing. No extra email or audit record of a status change is created.
- **Outdated screen after a new upload**: If a booking was rejected and re-uploaded while an admin still has the earlier receipt open, an action based on the earlier receipt is refused until the admin views the current one.
- **Repeated clicks**: Selecting confirm or reject more than once produces one status change and one customer email.
- **Customer cancellation at the same time**: Customers can cancel only confirmed bookings (`002`). A cancellation request for a "proof uploaded" booking is refused. If it arrives just as the admin confirms, it is judged against the status at the moment it is processed; an action that is no longer valid is refused with a clear notice.
- **Expiry and upload at the same moment**: Handled as in `003`: only one takes effect.
- **Delayed expiry**: If automatic expiry was interrupted, its next run processes every overdue unpaid booking.
- **Receipt cannot be displayed**: The admin sees an error and can retry. The booking is unchanged.
- **Review after the session is near or past**: Because "proof uploaded" bookings never expire, a booking can still be awaiting review less than 12 hours before its session, or after the session has started. Before the session starts, an admin may confirm or reject normally; a rejection's 12-hour re-upload window may extend past the session start but the customer cannot attend that session. Once the session has started, only confirm is permitted — reject is blocked because there is no session time left to re-upload for.
- **Overnight sessions**: Sessions after midnight count toward the operating day on which they were scheduled to begin (`001`).

## Requirements *(mandatory)*

### Functional Requirements

**Access control**

- **FR-001**: Every admin page, data request and action MUST verify on the server that the requester is signed in and holds the admin role, before returning data or changing anything (Constitution Principle IV).
- **FR-002**: Role checks in the interface MUST be used only to show or hide controls and MUST NOT be relied on for security (Constitution Principle IV).

**Review queue and decisions**

- **FR-003**: The dashboard MUST provide a queue of all "proof uploaded" bookings ordered by current proof upload time, oldest first, showing customer name, session time in Cairo time and the 200 EGP deposit.
- **FR-004**: From a queued booking, an admin MUST be able to view its current receipt as defined in `003` and see the booking reference, customer contact details, any earlier rejection reason and the rejection count.
- **FR-005**: Admins MUST be able to confirm a "proof uploaded" booking. Confirmation MUST set it to "confirmed" and record the confirmation time (UTC).
- **FR-006**: Admins MUST be able to reject a "proof uploaded" booking only with a non-blank reason. Rejection MUST return it to "awaiting payment", save the reason, increase the rejection count by one and keep the slot held.
- **FR-007**: Rejection MUST set a new re-upload deadline 12 hours after the rejection time, and MUST allow the customer to upload new proof under the rules in `003`. The earlier receipt MUST be kept as private history. Rejection MUST NOT be permitted once the session start time has passed; only confirmation is allowed from that point.
- **FR-008**: A confirm or reject MUST apply only if the booking is still "proof uploaded" and the receipt the admin reviewed is still the current one. Otherwise it MUST fail with a clear notice and change nothing. Simultaneous actions on one booking MUST result in exactly one status change.
- **FR-009**: Confirm and reject MUST each require a deliberate admin action. No booking may be confirmed or rejected automatically.

**Customer view and notifications**

- **FR-010**: The customer's booking page MUST show the new state on its next automatic update or refresh. A confirmed booking MUST show a green "Confirmed" status, studio location directions and preparation guidelines. A rejected booking MUST show the reason, a re-upload option and the new countdown. These MUST be available in Arabic and English, as defined in `002`; the admin's reason is shown as written.
- **FR-011**: A confirmation email to the customer MUST be attempted after each confirmation, and a rejection email with the reason after each rejection.
- **FR-012**: Email failures MUST NOT fail, delay or undo a status change. Every attempt and its outcome MUST be recorded.

**Automatic expiry**

- **FR-013**: The system MUST automatically expire every "awaiting payment" booking whose current deadline has passed, running often enough that each is expired within 5 minutes of its deadline.
- **FR-014**: Automatic expiry MUST NOT change a booking in any other status, and MUST check status and deadline at the moment of each change, so that it cannot override a simultaneous upload.
- **FR-015**: An expired booking MUST release its slot immediately. "Expired" is final.
- **FR-016**: Only the system's scheduled process MUST be able to start automatic expiry; outside requests MUST be refused. Running it repeatedly or at overlapping times MUST NOT change or record any booking twice.

**Audit**

- **FR-017**: Every confirm, reject and expiry MUST create one audit record containing the booking, actor type (admin or system), actor identity, previous status, new status, any reason and the time (UTC).
- **FR-018**: A status change and its audit record MUST succeed or fail together.
- **FR-019**: Audit records MUST NOT be editable or deletable through the application. Any extra details recorded MUST NOT include passwords, secrets, sign-in tokens, temporary receipt links or their tokens.

**Dashboard**

- **FR-020**: The dashboard MUST offer the status filters All, Pending Review ("proof uploaded"), Confirmed, Cancelled (both cancelled statuses) and Expired. Bookings still awaiting payment appear under All.
- **FR-021**: The dashboard MUST offer a date-range filter based on each session's operating day, including both end dates, which can be combined with a status filter.
- **FR-022**: The dashboard MUST show three cards: **Confirmed This Week** (bookings now "confirmed" whose operating day is in the current week, Saturday to Friday); **Pending Proofs** (all bookings now "proof uploaded"); **Today's Sessions** (confirmed bookings on the current operating day). Dates are determined in Cairo time. The list filters do not change the cards.
- **FR-023**: All displayed session times MUST be in Cairo time, with storage in UTC (Constitution Principle III).

**Quality and governance**

- **FR-024**: All status changes and deadline calculations MUST be written by a human developer and have passing automated tests before release (Constitution Principles I and V). Admin authorization and booking changes MUST receive a security-focused review before merge.

### Key Entities *(include if feature involves data)*

- **Booking** *(defined in `001` and `002`)*: This feature uses its status (awaiting payment, proof uploaded, confirmed, expired, cancelled refundable, cancelled forfeited), hold deadline, confirmation time, last rejection reason and rejection count (starting at zero).
- **Audit Log Entry**: A permanent record of one status change: booking, actor type (customer, admin, system), actor identity, previous status, new status, optional reason, optional request details such as network address and device description, and time (UTC).
- **Payment Proof** *(defined in `003`)*: The current receipt being reviewed, plus any earlier ones.
- **Notification Log Entry** *(defined in `002`)*: One record per confirmation or rejection email attempt.
- **Admin**: A signed-in user holding the admin role.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: In testing of every admin page and action, 100% of signed-out and non-admin attempts are refused, with 0 booking details exposed and 0 status changes.
- **SC-002**: 100% of unpaid overdue bookings are expired, and their slots released, within 5 minutes of their deadline while the service is operating normally.
- **SC-003**: The dashboard displays the 100 most recent bookings in under 0.5 seconds.
- **SC-004**: 100% of confirm, reject and expiry changes have exactly one matching audit record.
- **SC-005**: In all simultaneous-action tests, exactly one conflicting action takes effect.
- **SC-006**: With a receipt and InstaPay check already completed, an admin can record a confirm or reject decision in under 30 seconds.
- **SC-007**: 0 confirm or reject actions fail because of email problems.
- **SC-008**: 100% of dashboard filter results and card counts match the expected results for a known set of bookings, including overnight sessions and week boundaries.

## Assumptions

## Clarifications

### Session 2026-11-25

- Q: What admin actions are permitted on a "proof uploaded" booking once its session start time has arrived or passed, and can a rejection's 12-hour re-upload window extend past the session start time? (FR-007) → A: Allow confirm only once the session has started; reject is blocked from that point because there is no session time left to re-upload for.

## Assumptions

- **Scope**: Receipt upload, storage and temporary links are covered by `003`. Cancellation rules and the Pending Refunds list are covered by `002` and `doc/005-cancellation-refund-policy.md`. Email wording, language and delivery handling are covered by `002` and `doc/006-email-notifications-resend.md`.
- This version has no admin action to cancel a booking or permanently decline one, and no way to undo a confirmation.
- Admin roles are assigned outside this feature using the existing sign-in system. All admins have the same permissions.
- Admins check InstaPay themselves before confirming; the system does not verify transfers.
- The 12-hour re-upload period is confirmed by the source requirements and `doc/README.md` (UNC-03), although the original description called it unconfirmed. The number of rejections is unlimited, as in `002`.
- The source description mentions notifying "admin/customer" on confirmation. This version emails only the customer, matching the source requirements, `002` and the email document. The admin is emailed when proof is uploaded (`003`).
- Rejection emails are included for consistency with `002`, although the source document lists only the confirmation email.
- The customer page does not need instant live updates; the source allows an update on refresh.
- The week runs Saturday to Friday, matching the studio's operating days. Summary cards keep their named periods when filters change; this narrows the statement in `002` that metrics reflect a chosen date range.
- The source's 0.5-second dashboard target is used. It is stricter than the 1-second target in `002`.
- The source lists temporary receipt link tokens as audit details. They are excluded because anyone holding one could open the receipt.
- The source suggests running expiry at least every 5 minutes. This specification sets the outcome instead (expired within 5 minutes), which may require a shorter interval.
