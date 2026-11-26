# Feature Specification: Payment Proof Upload & Secure Storage

**Feature Branch**: `003-payment-proof-storage`

**Created**: 2026-11-25

**Status**: Draft

**Input**: User description: "Create a specification for the feature described in doc/003-payment-proof-storage.md" — if a customer uploads a payment screenshot before the hold expires, the booking moves to "proof uploaded". It never expires automatically from that state and waits indefinitely for admin action. The upload goes to private storage, an admin views it only through a temporary private link, and the admin is notified by email of each new upload.

**Builds on**: `001-slot-scheduling-availability` (slot holds and double-booking prevention) and `002-booking-payment-lifecycle` (booking creation, 200 EGP deposit, 12-hour hold, booking statuses). This specification details the payment proof part of `002` and does not redefine the rest of the lifecycle.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Customer Uploads a Payment Receipt Before the Hold Expires (Priority: P1)

A customer has sent the 200 EGP deposit by InstaPay and takes a screenshot of the receipt in their banking app. On the checkout page for their booking they choose the screenshot and upload it. On success, the booking moves from "awaiting payment" to "proof uploaded", the countdown disappears, and the page shows "Payment Proof Received — Awaiting Studio Confirmation".

**Why this priority**: Uploading the receipt is what stops the customer losing the slot and what puts their payment claim in front of the studio.

**Independent Test**: With a booking awaiting payment, upload a valid receipt image and verify that the receipt is saved, it cannot be opened through any public address, the booking is "proof uploaded", and the page shows the awaiting-confirmation state.

**Acceptance Scenarios**:

1. **Given** a booking awaiting payment with 6 hours remaining, **When** its customer uploads a valid 2 MB JPEG screenshot, **Then** the receipt is saved privately, the upload time is recorded, and the booking becomes "proof uploaded".
2. **Given** a successful upload, **When** the customer refreshes the page or opens it on another device, **Then** no countdown is shown and the status reads "Awaiting Verification".
3. **Given** a booking that is already "proof uploaded", **When** the customer tries to upload another file, **Then** the upload is refused and the saved receipt is unchanged.
4. **Given** a booking that an admin rejected and returned to awaiting payment with a new hold, **When** the customer uploads a corrected receipt within that hold, **Then** the booking becomes "proof uploaded" again, the new receipt is the current one, and the earlier receipt is kept as history.

---

### User Story 2 - Booking With Uploaded Proof Never Expires Automatically (Priority: P1)

A customer uploads a receipt with only 5 minutes left on the 12-hour hold. From then on, automatic expiry ignores the booking. The slot stays held, however long it takes, until a studio admin acts.

**Why this priority**: A customer who has paid must never lose their slot because the studio did not review the receipt within the original hold.

**Independent Test**: Take a "proof uploaded" booking whose original hold deadline is in the past, run automatic expiry, and verify the booking is unchanged and the slot is still held.

**Acceptance Scenarios**:

1. **Given** a "proof uploaded" booking whose original deadline has passed, **When** automatic expiry runs, **Then** the booking stays "proof uploaded" and its slot stays unavailable to others.
2. **Given** a "proof uploaded" booking that has waited several days, **When** another customer views the calendar, **Then** the slot still shows as unavailable.

---

### User Story 3 - Admin Views the Receipt Through a Temporary Private Link (Priority: P1)

A studio admin opens a booking that is waiting for verification and selects "View Receipt". After the system confirms they are an admin, it shows the receipt at full resolution through a temporary private link that lasts 15 minutes. The admin checks the amount (200 EGP), recipient account name and transfer time.

**Why this priority**: The studio cannot verify payment without seeing the receipt, and receipts contain personal banking information that must never leak.

**Independent Test**: Request a receipt as an admin and confirm it displays. Then confirm the same link fails after 15 minutes, and that signed-out users, non-admin users and unsigned addresses cannot open the receipt.

**Acceptance Scenarios**:

1. **Given** a signed-in admin, **When** they request a booking's receipt, **Then** they receive a link that opens only that file and stops working 15 minutes after it was issued.
2. **Given** an expired link, **When** an admin needs the receipt again, **Then** they can request a new link.
3. **Given** a signed-out visitor or a signed-in non-admin (including the customer who uploaded it), **When** they request a receipt link, **Then** the request is refused and no link is issued.
4. **Given** anyone who knows or guesses where a receipt is stored, **When** they try to open it without a valid temporary link, **Then** access is denied.

---

### User Story 4 - Unsafe or Invalid Files Are Rejected (Priority: P1)

A user tries to upload something other than a genuine receipt image, such as a program, a PDF, a vector image carrying script, or an oversized file. The system refuses it, explains why, and leaves the booking and its hold as they were.

**Why this priority**: Staff open these files, so accepting unsafe content would put the studio at risk.

**Independent Test**: Upload each disallowed type (including renamed copies) and an oversized file, and verify that each is refused, nothing is saved, and the booking is still awaiting payment.

**Acceptance Scenarios**:

1. **Given** a booking awaiting payment, **When** the customer uploads a genuine JPEG, PNG or WEBP image of 10 MB or less, **Then** it is accepted.
2. **Given** an executable, PDF or SVG file, even one renamed or labelled as an allowed image type, **When** it is uploaded, **Then** it is rejected based on its actual content, with a clear message in the customer's language.
3. **Given** a file larger than 10 MB or an empty file, **When** it is uploaded, **Then** it is rejected with a clear message.
4. **Given** any rejected file, **When** the rejection is shown, **Then** the booking and hold deadline are unchanged and the customer can try again.

---

### User Story 5 - Studio Admin Is Emailed About New Proof (Priority: P2)

Each time a customer successfully uploads proof, including a re-upload after rejection, the studio admin receives an email so the payment can be verified promptly. A problem with email never affects the customer's upload.

**Why this priority**: Prompt alerts shorten the wait for confirmation, but the upload and review still work without them.

**Independent Test**: Upload proof once with email working and once with email deliberately failing; verify both uploads succeed and both email attempts are recorded.

**Acceptance Scenarios**:

1. **Given** a successful upload, **When** the booking becomes "proof uploaded", **Then** an email is sent to the configured studio admin address identifying the booking and customer, with the session time in Cairo time, the deposit amount and a link to the booking's admin review screen.
2. **Given** the email service is failing, **When** a customer uploads valid proof, **Then** the upload succeeds, the customer sees no error, and the email failure is recorded with its reason.
3. **Given** a refused or failed upload, **When** it ends, **Then** no new-proof email is sent.

---

### Edge Cases

- **Upload straddling the deadline**: An upload that started before the deadline is accepted if it finishes no more than 60 seconds after it, provided the booking has not already been expired. For example, an upload started with 1 second left that finishes 2 seconds late is accepted. An upload started after the deadline is refused.
- **Expiry and upload at the same moment**: Exactly one wins. The booking ends either "expired" with the upload refused, or "proof uploaded". A "proof uploaded" booking is never then expired, and an expired booking is never revived by an upload.
- **Expired booking**: The upload is refused and the customer is invited to choose a new slot.
- **Interrupted or failed upload**: The booking stays awaiting payment, the customer sees a retry message in their language, and the hold is not released early. Retrying does not extend the hold.
- **Partial failure**: If the file is saved but the booking cannot be updated (or the reverse), the booking is not shown as "proof uploaded", any unused file stays private, and the customer can retry while the hold allows.
- **Double submission**: If the customer submits twice (double tap or two devices), only one upload becomes the current receipt, the status changes once, and only one admin email is triggered.
- **Another customer's booking**: A customer cannot upload to, view, or learn anything about another customer's booking or receipt.
- **Receipt content**: The system checks that the file is a genuine image, not that it shows a real payment. An unreadable or wrong screenshot is handled by admin rejection (defined in `002`).

## Requirements *(mandatory)*

### Functional Requirements

**Upload and validation**

- **FR-001**: Only the signed-in customer who owns a booking MUST be able to upload its payment proof.
- **FR-002**: An upload MUST be accepted only while the booking is "awaiting payment" and the current time is before the hold deadline, except as allowed by FR-003. Time MUST be judged by the studio system's clock, not the customer's device.
- **FR-003**: An upload that started before the deadline MUST also be accepted if it completes no more than 60 seconds after it and the booking has not already been expired.
- **FR-004**: The system MUST accept only JPEG, PNG and WEBP images, determined by inspecting file content. File names and declared types MUST NOT be trusted.
- **FR-005**: The system MUST reject empty files and files larger than 10 MB.
- **FR-006**: Every refused or failed upload MUST show a clear message in the customer's language (Arabic or English) and MUST leave the booking status and hold deadline unchanged.

**Private storage and access**

- **FR-007**: Payment proofs MUST be kept in private storage used only for this purpose. Public access MUST be completely disabled by the storage's own access rules, not only hidden by the interface.
- **FR-008**: Each stored receipt MUST be linked to its booking and saved under a location that cannot be guessed. The customer's original file name MUST NOT determine that location.
- **FR-009**: Browsers MUST NOT be given any credential that allows writing to, listing or freely reading receipt storage. All saving of files and changes to booking status MUST be performed and authorized on the server (Constitution Principles IV and VI).
- **FR-010**: Receipt access MUST be through a temporary link created on the server, only after a server-side check that the requester is an admin. The link MUST cover only the requested file and MUST expire 15 minutes after it is issued (Constitution Principle IV).

**Status change and expiry**

- **FR-011**: After a receipt is saved successfully, the system MUST change the booking from "awaiting payment" to "proof uploaded" and record the time. The booking MUST NOT reach "proof uploaded" without a saved receipt.
- **FR-012**: The status change MUST apply only if the booking is still "awaiting payment" at that moment, so that concurrent uploads and expiry cannot both succeed.
- **FR-013**: A "proof uploaded" booking MUST NOT be expired by any automated process, whatever its original deadline. It MUST keep its slot held until an admin acts.
- **FR-014**: The change to "proof uploaded" MUST create a permanent audit record with the customer's identity, time, previous status and new status, as required by `002`.
- **FR-015**: Each booking MUST have at most one current receipt. When a re-upload follows an admin rejection, the earlier receipt and its details MUST be kept as private history under the same access rules.
- **FR-016**: After a successful upload, and on every later visit while the status is unchanged, the customer's booking page MUST show the awaiting-verification state with no countdown.

**Notification**

- **FR-017**: Every successful proof upload MUST trigger an email to a configurable studio admin address. The email MUST include the booking reference, customer name and phone, session time in Cairo time, deposit amount and a link to the admin review screen. The link MUST require admin sign-in, and the email MUST NOT contain the receipt image or a direct link to it.
- **FR-018**: A failed or slow email MUST NOT fail, delay or undo the upload, or show the customer an error. Every email attempt and its outcome MUST be recorded.

**Quality and governance**

- **FR-019**: Deadline and grace-period calculations and the status change MUST have passing automated tests before release (Constitution Principle V). This booking and payment logic MUST be written by a human developer (Constitution Principle I), and MUST receive a security-focused review before release.

### Key Entities *(include if feature involves data)*

- **Payment Proof**: A receipt image submitted for a booking. Holds the booking it belongs to, its private storage location, original file name, file size, image type, the customer who uploaded it, the upload time (UTC), and whether it is the current receipt or an earlier one. A booking has at most one current proof and may have earlier ones from rejected attempts.
- **Booking** *(defined in `001` and `002`)*: This feature changes its status from "awaiting payment" to "proof uploaded" and records when proof was uploaded (UTC).
- **Audit Log Entry** *(defined in `002`)*: One is created for each change to "proof uploaded".
- **Notification Log Entry** *(defined in `002`)*: One is created for each new-proof email attempt.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: 0 receipts can be opened without a valid temporary link issued to an admin, and there are 0 public leaks of payment receipts.
- **SC-002**: 100% of temporary receipt links stop working once their 15-minute lifetime ends.
- **SC-003**: For a receipt of up to 2 MB on a typical 4G mobile connection, customers see the awaiting-confirmation screen within 3 seconds of submitting.
- **SC-004**: 100% of disallowed, disguised, empty or oversized test files are rejected, and 100% of valid JPEG, PNG and WEBP test images up to 10 MB are accepted.
- **SC-005**: 100% of "proof uploaded" bookings are left unchanged by automatic expiry.
- **SC-006**: In all deadline and simultaneous-action tests, 0 bookings end up "proof uploaded" without a receipt, and 0 receipts are accepted outside the allowed time window.
- **SC-007**: 0 uploads fail because of email problems, 99% of new-proof emails are sent within 3 seconds of upload completion while the email service is healthy, and 100% of email attempts are recorded.
- **SC-008**: 95% of test customers with a valid screenshot complete the upload on their first attempt without help.

## Assumptions

- **Scope**: Admin confirm and reject actions, the review queue and dashboard, the automatic expiry process itself, cancellation and refunds, and other emails are covered by `002` and its source documents. This feature only requires that expiry skips "proof uploaded" bookings and that an admin can view a receipt.
- Customer sign-in, admin roles, bookings, the 12-hour hold, audit records and notification records come from the dependencies listed above.
- Customers usually upload from a mobile phone soon after paying, and screenshots are clear enough to check the reference, amount and time.
- One image is submitted per upload. Customers cannot replace or delete a receipt while it is awaiting review.
- The 60-second grace period does not delay automatic expiry. If expiry processes the booking first, the late-finishing upload is refused, consistent with `002`.
- The source document allows either a grace period or a check of when the upload started. This specification requires both: started before the deadline and finished within 60 seconds after it.
- The source document asks for 3-second completion on 3G or 4G. SC-003 limits this to files up to 2 MB on 4G, because transfer time for larger files or slower networks depends on the customer's connection.
- Receipts, including earlier ones, are retained with the booking record. Automatic deletion and a retention period are outside this version.
- The new-proof email is in English, consistent with `002`. The production sender domain is not yet confirmed, so development uses a placeholder sender.
- Storage and email providers are chosen in `doc/003-payment-proof-storage.md` and the project documentation; how they are used is decided during planning.
