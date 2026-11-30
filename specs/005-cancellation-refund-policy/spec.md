# Feature Specification: Cancellation Policy & Manual Refunds

> ## Amendment 2026-11-30: cancelling a booking paid from the balance
>
> Added with feature [009](../009-customer-wallet-balance/spec.md). **For a booking paid by receipt nothing below changes. For a booking paid from the balance this section wins.**
>
> - Who may cancel, the deadline and "not after the first session started" are as in FR-001 to FR-004, with the payment time as the confirmation time (009 FR-018).
> - At or before the deadline the full price returns to the balance; otherwise 100 EGP per booked hour is kept and the rest returns (009 FR-019, FR-020).
> - The customer sees both amounts first; if they change, nothing is cancelled until the new ones are accepted. This replaces FR-006 to FR-009 (009 FR-021).
> - No InstaPay account is asked for and no refund record is made, so FR-013 and FR-016 to FR-018 do not apply (009 FR-022).
> - The cancellation email states the amounts returned and kept (009 FR-025).
> - FR-020's rule that this logic is human-written has a recorded exception for feature 009 (009 plan). The security review it asks for still applies.

**Feature Branch**: `005-cancellation-refund-policy`

**Created**: 2026-11-25

**Status**: Draft

**Input**: User description: "Create a specification for the feature described in doc/005-cancellation-refund-policy.md" — after confirmation, a customer can cancel for free until the earlier of 24 hours after admin confirmation and 24 hours before the session starts. Cancelling in that window is "cancelled — refundable", and an admin manually returns the 200 EGP through InstaPay. Cancelling later is "cancelled — forfeited", and the deposit is not returned. Either outcome makes the slot available again.

**Builds on**: `001-slot-scheduling-availability` (slot release), `002-booking-payment-lifecycle` (booking statuses, audit and notification records) and `004-admin-dashboard-review` (confirmation time and admin access control). This specification details the cancellation and refund part of `002`.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Customer Cancels Within the Free Window (Priority: P1)

A customer's session is 5 days away and was confirmed 4 hours ago. Something comes up, so they open the booking and choose "Cancel Booking". They see the policy, their free-cancellation deadline in Cairo time and a notice that this cancellation is refundable. They enter the InstaPay phone number or handle where they want the money and confirm. The booking becomes "cancelled — refundable", the slot opens up, and they see: "Booking Cancelled — Your 200 EGP deposit will be refunded to your InstaPay account within 24–48 hours."

**Why this priority**: Customers need a fair and predictable way to cancel early and get their deposit back.

**Independent Test**: Cancel a booking confirmed 2 hours ago for a session 72 hours away and verify the status, pending refund, released slot, customer message, audit record and email attempt.

**Acceptance Scenarios**:

1. **Given** a confirmed booking whose free-cancellation deadline has not passed, **When** its customer starts cancelling, **Then** they see the policy, the deadline in Cairo time and that the cancellation is refundable, and nothing changes yet.
2. **Given** that cancellation screen, **When** the customer provides InstaPay refund details and confirms, **Then** the booking becomes "cancelled — refundable", one pending refund of 200 EGP is created, and the refund message is shown.
3. **Given** no InstaPay phone number or handle, or only an invalid one, **When** the customer confirms a refundable cancellation, **Then** they are asked to correct it and the booking stays confirmed.
4. **Given** the cancellation has completed, **When** another customer views that future slot, **Then** it is available and can be booked.
5. **Given** the customer closes the cancellation screen without confirming, **When** they return, **Then** the booking is still confirmed.

---

### User Story 2 - Customer Cancels After the Free Window (Priority: P1)

A customer's booking was confirmed 3 days ago, and they cancel 48 hours before the session. Before anything happens, they see: "Late Cancellation Warning: Cancelling now is outside the free cancellation window. Your 200 EGP deposit will be forfeited." If they confirm, the booking becomes "cancelled — forfeited", the slot opens up and no refund is created.

**Why this priority**: It protects the studio's revenue when a late cancellation leaves little time to rebook, and the customer must understand the loss before accepting it.

**Independent Test**: Cancel a booking confirmed 48 hours ago and verify the warning, status, released slot, absence of a refund, audit record and email attempt.

**Acceptance Scenarios**:

1. **Given** a confirmed booking whose free-cancellation deadline has passed, **When** its customer starts cancelling, **Then** they see the late-cancellation warning and must explicitly accept losing the deposit.
2. **Given** that warning, **When** the customer confirms, **Then** the booking becomes "cancelled — forfeited", no refund is created and no refund details are requested.
3. **Given** a forfeited cancellation, **When** it completes, **Then** the slot is released and an email confirming the cancellation and forfeited deposit is attempted.
4. **Given** the screen showed "refundable" but the deadline passed before the customer confirmed, **When** they confirm, **Then** nothing is cancelled; they see the forfeiture warning and must confirm again.

---

### User Story 3 - The Free-Cancellation Deadline Is Clear and Consistent (Priority: P1)

Every confirmed booking has one free-cancellation deadline: the **earlier** of 24 hours after confirmation and 24 hours before the session starts. The customer can see it on the booking page. If a booking is confirmed too close to its session to have a free window, the customer is told clearly at confirmation.

**Why this priority**: The deadline decides whether the customer gets money back, so it must be correct and visible.

**Independent Test**: Confirm bookings with different gaps between confirmation and session start, including less than, exactly and more than 24 hours, and compare each deadline and refund outcome with the rule.

**Acceptance Scenarios**:

| Confirmed | Session starts | Free-cancellation deadline |
|-----------|----------------|----------------------------|
| 1 December 10:00 | 6 December 10:00 | 2 December 10:00 (24 hours after confirmation) |
| 1 December 10:00 | 2 December 16:00 | 1 December 16:00 (24 hours before the session) |
| 1 December 10:00 | 3 December 10:00 | 2 December 10:00 (both limits are equal) |
| 1 December 10:00 | 2 December 08:00 | No free window |

1. **Given** each case above, **When** the booking is confirmed, **Then** the deadline or lack of a free window matches the table.
2. **Given** a cancellation processed exactly at the deadline of a booking with a free window, **When** the outcome is decided, **Then** it is refundable; any later moment is forfeited.
3. **Given** a booking with no free window, **When** it is confirmed, **Then** the customer is told on the booking page and in the confirmation email that cancelling will forfeit the deposit.
4. **Given** a device with another time zone or a wrong clock, **When** the customer views or cancels the booking, **Then** the deadline is shown in Cairo time and the outcome is unaffected.

---

### User Story 4 - Admin Completes Manual Refunds (Priority: P2)

An admin opens "Pending Refunds" and sees each customer owed money, with their name, mobile number, InstaPay refund details, booking reference, original receipt and the 200 EGP amount. The admin sends the money using the studio's InstaPay app, returns to the dashboard, enters the transfer reference and chooses "Mark as Refunded".

**Why this priority**: Refunds are manual, so the studio needs a reliable list to make sure every eligible customer is paid. Cancellations can be accepted before the list's actions are built, but the list is required for release.

**Independent Test**: Create a refundable cancellation, find it in Pending Refunds, mark it refunded with a reference, and verify the recorded time, admin and reference and that it leaves the pending list.

**Acceptance Scenarios**:

1. **Given** refundable cancellations, **When** an admin opens Pending Refunds, **Then** each unpaid one appears once, oldest first, with all the details listed above.
2. **Given** a pending refund, **When** an admin enters a transfer reference and marks it refunded, **Then** it becomes completed, the reference, time and admin are recorded, and it leaves the pending list.
3. **Given** a blank reference, **When** the admin tries to mark the refund done, **Then** it is refused and stays pending.
4. **Given** a completed refund, **When** anyone tries to complete it again, **Then** the attempt is refused and the original record is unchanged.
5. **Given** a forfeited cancellation, **When** the admin opens Pending Refunds, **Then** it is not listed.
6. **Given** a signed-out visitor or non-admin, **When** they try to view or complete refunds, **Then** they are refused and see no refund data.

---

### Edge Cases

- **Short-notice booking**: A customer books on Wednesday at 10:00 for Thursday at 08:00 (22 hours away), and it is confirmed at 10:30. The limit 24 hours before the session was Wednesday at 08:00, before confirmation, so there is no free window.
- **Window of zero length**: If the calculated deadline is at or before the confirmation time, there is no free window and every cancellation is forfeited.
- **Daylight saving changes**: "24 hours" means 24 elapsed hours, even when Cairo's clocks change during that period.
- **Session started or passed**: At or after the session start time, cancellation is refused and the booking is unchanged.
- **Not confirmed or already cancelled**: Cancellation is refused for bookings awaiting payment, with proof uploaded, expired or already cancelled.
- **Repeated or simultaneous requests**: Double taps, two devices or conflicting actions produce at most one cancellation, one pending refund, one audit record and one email. A later request is told the action is no longer valid and is shown the current status.
- **Another customer's booking**: A customer cannot view or cancel another customer's booking or see its refund details.
- **Partial failure**: If the status change, audit record or required refund cannot be saved, the booking stays confirmed, the slot stays held and the customer can retry. A retry is judged at its own processing time.
- **Email failure**: The cancellation still succeeds and the failure is recorded.
- **Wrong refund details**: If valid-looking details turn out to be wrong, the admin contacts the customer outside the system. The refund stays pending until money has been sent.

## Requirements *(mandatory)*

### Functional Requirements

**Eligibility and deadline**

- **FR-001**: Only the signed-in customer who owns a booking MUST be able to cancel it, only while it is "confirmed" and before the session starts.
- **FR-002**: The free-cancellation deadline MUST be the earlier of (confirmation time + 24 hours) and (session start − 24 hours). A free window exists only if this deadline is later than the confirmation time.
- **FR-003**: All eligibility and deadline decisions MUST be made on the server using stored UTC times and the server's clock, using the time the final cancellation request is processed (Constitution Principles III and IV).
- **FR-004**: When a free window exists, cancelling at or before the deadline MUST result in "cancelled — refundable". All other permitted cancellations MUST result in "cancelled — forfeited".

**Customer experience**

- **FR-005**: A confirmed booking MUST show its free-cancellation deadline in Cairo time, or clearly state that it has no free window. This MUST also be stated at confirmation, including in the confirmation email.
- **FR-006**: Before a customer confirms cancellation, the system MUST show the policy, the deadline or lack of one, and whether cancelling now is refundable. A forfeiting cancellation MUST show a clear warning.
- **FR-007**: Cancellation MUST require a deliberate confirmation. If the outcome changes from refundable to forfeited after it was shown, the system MUST NOT cancel until the customer accepts the new outcome.
- **FR-008**: A refundable cancellation MUST require an InstaPay handle or mobile number for the refund. A plausible format means either: an Egyptian mobile number starting with 010, 011, 012 or 015 followed by exactly 8 digits; or an InstaPay handle of 3–20 alphanumeric or underscore characters with no spaces. Either form is accepted; the system does not verify that the account exists. A cancellation reason is optional.
- **FR-009**: After cancellation, the customer's booking page MUST show the outcome: for refundable cancellations, that 200 EGP will be refunded within 24–48 hours; for forfeited ones, that the deposit will not be returned.
- **FR-010**: All customer-facing cancellation text MUST be available in Arabic and English, with times in Cairo time.

**Cancellation effects**

- **FR-011**: Each cancellation MUST record the time, who cancelled, any reason and the deadline used, including when there was no free window.
- **FR-012**: Both cancellation outcomes MUST release the slot immediately. A released slot that has not started MUST be bookable under the rules in `001`.
- **FR-013**: Each refundable cancellation MUST create exactly one pending refund of 200 EGP. A forfeited cancellation MUST NOT create one.
- **FR-014**: The status change, permanent audit record and any required pending refund MUST succeed or fail together. Concurrent requests MUST result in at most one cancellation.
- **FR-015**: A cancellation email to the customer that states the refund or forfeiture outcome MUST be attempted. Email failure MUST NOT fail, delay or undo the cancellation, and every attempt and its outcome MUST be recorded.

**Manual refunds**

- **FR-016**: The system MUST NOT start any automated bank or payment transfer. Admins send all refunds manually through InstaPay.
- **FR-017**: The admin area MUST list all pending refunds, oldest first, with customer name, mobile number, InstaPay refund details, booking reference, access to the original receipt as defined in `003`, amount and cancellation time.
- **FR-018**: An admin MUST be able to mark a pending refund completed only by supplying a non-blank InstaPay transfer reference. The system MUST record the reference, admin identity and completion time, and MUST allow completion only once.
- **FR-019**: Every refund view and action MUST check the admin role on the server. Customer refund details MUST be visible only to that customer and admins (Constitution Principle IV).

**Quality and governance**

- **FR-020**: Cancellation calculations and status changes MUST have 100% automated unit test coverage before merge (Constitution Principle V). Cancellation, booking and payment logic MUST be written by a human developer; AI tools may only review and suggest (Constitution Principle I). This logic MUST receive a security-focused review before merge.

### Key Entities *(include if feature involves data)*

- **Booking** *(defined in `001` and `002`)*: This feature uses its owner, status, session start and confirmation time, and records the cancellation time, canceller, optional reason and applied free-cancellation deadline (UTC).
- **Refund Record**: At most one per booking, created only for a refundable cancellation: booking, customer, 200 EGP amount, customer mobile number, refund destination (InstaPay handle or mobile number), status (pending or completed), creation time and, once completed, admin identity, transfer reference and completion time.
- **Audit Log Entry** *(defined in `002`)*: A permanent record of each cancellation status change.
- **Notification Log Entry** *(defined in `002`)*: A record of each cancellation email attempt.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: 100% of deadline and outcome tests match the policy, including short-notice bookings, equal limits, exact deadline moments, session start and daylight saving changes.
- **SC-002**: 100% of cancelled slots that have not started become available within 1 second of a completed cancellation.
- **SC-003**: 100% of refundable cancellations have exactly one traceable refund record, and 100% of forfeited cancellations have none.
- **SC-004**: 0 automated refund or payment transfers are attempted.
- **SC-005**: In all repeated and simultaneous-action tests, 0 bookings produce duplicate cancellations or refunds, and 0 completed refunds are completed again.
- **SC-006**: 0 forfeited cancellations happen without the customer first accepting a forfeiture warning.
- **SC-007**: 95% of test customers correctly say whether they will get their deposit back before confirming cancellation.
- **SC-008**: 100% of eligible refunds are sent within 48 hours of cancellation, assuming the customer's refund details are correct.

## Assumptions

## Clarifications

### Session 2026-11-25

- Q: What constitutes a "plausible format" for the InstaPay phone number or handle that a customer enters to receive their refund? (FR-008) → A: Either an Egyptian mobile number (010/011/012/015 prefix + exactly 8 digits) or an InstaPay handle (3–20 alphanumeric/underscore characters, no spaces); the system does not verify the account exists.

## Assumptions

- **Scope**: Only customer cancellation of confirmed bookings is included. Studio-initiated cancellation, rescheduling, partial refunds, exceptions to the policy, refusing a pending refund and undoing a cancellation or completed refund are not included.
- Studio staff send eligible refunds within 48 hours. This is a studio operating commitment; the system lists pending refunds but does not send money.
- The system records the admin's statement that a refund was sent; it does not verify the InstaPay transfer.
- Customers provide their InstaPay handle or mobile number during cancellation. Their account mobile number is shown separately to the admin.
- The source asks for the original transfer receipt reference. `003` saves the receipt image but does not collect a bank transaction number, so admins see the booking reference and the original receipt.
- The source lists a "rejected" refund status but defines no way to use it. This version uses only pending and completed. The source's "refund completed" means the completed refund status; the booking stays "cancelled — refundable".
- All cancellation emails, including refundable ones, follow `002`, although the source describes only the forfeited email. No extra email is sent to the admin or when a refund is completed; admins use the Pending Refunds list.
- Email language and delivery behavior follow `002`.
- The source calls for "human developer verification". The constitution is stricter and takes priority: a human developer must write this logic.
