# Feature Specification: Email Notifications

**Feature Branch**: `006-email-notifications`

**Created**: 2026-11-25

**Status**: Draft

**Input**: User description: "Create a specification for the feature described in doc/006-email-notifications-resend.md" — the studio admin is emailed about new payment proof and the customer is emailed when a booking is confirmed. Email is the notification channel (messaging apps such as WhatsApp are excluded). Sending happens only on the server, failures are recorded and never block the booking or upload, and no secrets reach the browser. The studio's verified email sending domain is not yet confirmed, so development uses a placeholder.

**Builds on**: `002-booking-payment-lifecycle` (booking lifecycle and notification records), `003-payment-proof-storage` (proof upload), `004-admin-dashboard-review` (confirmation and rejection) and `005-cancellation-refund-policy` (cancellation outcomes). Those features define the events; this specification defines the resulting emails and how they are delivered and recorded.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Studio Admin Is Alerted to New Payment Proof (Priority: P1)

A customer uploads their 200 EGP transfer receipt. Once the booking is "proof uploaded", the studio's admin inbox receives an email with the customer and session details and a link that opens that booking's review screen.

**Why this priority**: The booking waits indefinitely for an admin, so staff need to hear about it promptly.

**Independent Test**: Complete a proof upload using a test email service and check the recipient, subject, content, link and notification record.

**Acceptance Scenarios**:

1. **Given** a successful upload for booking ABC123, **When** the booking becomes "proof uploaded", **Then** an email to the configured admin address is attempted with the subject "[Lakta Media] New Payment Proof Uploaded - Booking #ABC123".
2. **Given** that email, **When** it is read, **Then** it shows the customer's name and phone number, session date and time labelled as Cairo time, the 200 EGP deposit and a link to review the booking.
3. **Given** a signed-in admin, **When** they follow the link, **Then** they are taken directly to that booking's review screen.
4. **Given** a signed-out person, **When** they follow the link, **Then** they must sign in; an admin then reaches that booking, and anyone else is refused.
5. **Given** a rejected booking, **When** the customer successfully uploads new proof, **Then** a new admin email is attempted.
6. **Given** a refused or failed upload, **When** it ends, **Then** no new-proof email is created.

---

### User Story 2 - Customer Receives a Confirmation Email (Priority: P1)

An admin confirms a booking. The customer receives a Lakta Media branded email in their language with the session date and time, studio location and directions, preparation guidelines and their free-cancellation terms.

**Why this priority**: It is the customer's written record that the session is reserved.

**Independent Test**: Confirm one booking for an Arabic-language customer and one for an English-language customer, and check each email's recipient, language, direction, content and record.

**Acceptance Scenarios**:

1. **Given** a booking is confirmed, **When** the confirmation completes, **Then** an email to the booking's customer email address is attempted.
2. **Given** the customer's language is Arabic, **When** the email arrives, **Then** its subject and content are in Arabic, laid out right to left, with the session shown in Cairo time and labelled as such.
3. **Given** the customer's language is English, **When** the email arrives, **Then** it is in English, laid out left to right, with the same Cairo session time.
4. **Given** a booking with a free-cancellation window, **When** the email is created, **Then** it summarizes the policy and shows that booking's deadline in Cairo time.
5. **Given** a booking without a free window, **When** the email is created, **Then** it clearly says that cancelling will forfeit the deposit.

---

### User Story 3 - Email Problems Never Block a Booking Action (Priority: P1)

The email service is down, slow or returns an error while a customer uploads proof or a booking is confirmed, rejected or cancelled. The booking action completes as normal, the person performing it sees no email error, and the problem is recorded for later investigation.

**Why this priority**: An outside service outage must never stop a booking from progressing or undo a payment step.

**Independent Test**: Make the email service fail in each way, perform every triggering action, and verify that each action succeeds and each failure is recorded.

**Acceptance Scenarios**:

1. **Given** the email service is unreachable, returns an error or does not respond, **When** any triggering action occurs, **Then** the action succeeds without waiting for email delivery and without showing an email error.
2. **Given** a failed attempt, **When** the failure is handled, **Then** its record shows "failed", the reason and enough diagnostic detail to investigate, without any secret.
3. **Given** a missing, malformed or refused customer email address, **When** an admin confirms the booking, **Then** the confirmation succeeds and the email failure is recorded.
4. **Given** email settings are missing or invalid, **When** a triggering action occurs, **Then** the action still succeeds and the failure is recorded.

---

### User Story 4 - Customer Is Told About Rejection or Cancellation (Priority: P2)

A customer receives an email when their receipt is rejected or their booking is cancelled. A rejection email explains why and what to do next. A cancellation email states what happens to the deposit.

**Why this priority**: These emails help customers act in time and understand what happened to their money. The booking page also shows this information.

**Independent Test**: Reject a proof, cancel one booking as refundable and another as forfeited, and check each email in Arabic and English.

**Acceptance Scenarios**:

1. **Given** a rejection that returns a booking to awaiting payment, **When** it completes, **Then** an email is attempted with the admin's reason, the new re-upload deadline in Cairo time and a link to the customer's booking.
2. **Given** a refundable cancellation, **When** it completes, **Then** an email is attempted stating that 200 EGP will be refunded to their InstaPay account within 24–48 hours.
3. **Given** a forfeited cancellation, **When** it completes, **Then** an email is attempted confirming the cancellation and that the deposit will not be returned.

---

### User Story 5 - Notifications Are Traceable and Rate-Limited Emails Are Retried (Priority: P2)

Every email attempt leaves a record showing what was sent, to whom and what happened. If the email service says too many requests are being sent, the system flags the email and tries again later without anyone needing to act.

**Why this priority**: The studio needs evidence when a customer says no email arrived, and temporary sending limits should not permanently lose a message.

**Independent Test**: Produce successful, failed and rate-limited attempts, then verify the records and that a rate-limited email is retried and not sent again after it succeeds.

**Acceptance Scenarios**:

1. **Given** any email attempt, **When** it finishes, **Then** its record shows the booking, recipient, type, subject, outcome, time and either the service's message reference or the error.
2. **Given** the service rate-limits an email, **When** this happens, **Then** the attempt is recorded as failed and flagged for retry.
3. **Given** a flagged email, **When** a later retry succeeds, **Then** the new attempt is recorded as sent and no further retry occurs.
4. **Given** an email still rate-limited after 3 retries, **When** the last one fails, **Then** retrying stops and the final failure remains recorded.

---

### Edge Cases

- **Interrupted sending**: If processing stops after a booking action but before an outcome is recorded, the notification remains visibly "pending". It is not silently lost.
- **Uncertain outcome**: If the service times out after possibly accepting an email, it is recorded as failed with that uncertainty. It is not automatically resent, to avoid duplicates.
- **Repeated or conflicting actions**: A booking action that is refused or has already happened creates no email. Double taps create one notification.
- **Several events on one booking**: Each successful upload or rejection is a separate event with its own email.
- **Delayed retry after a later change**: A retry is stopped if its message is no longer true. For a rejection email this includes: new proof has been uploaded, the re-upload deadline has passed, or the booking has since been confirmed (the rejection message would contradict the confirmed state the customer sees).
- **Record cannot be saved**: A notification record problem must not fail or undo the booking action. The problem is reported in the system's operational error log.
- **Language changes**: An email uses the customer language saved at the time of the event. Retries keep that language.
- **Unsafe text**: Names and rejection reasons appear as plain text. They cannot add links, formatting or hidden content to an email.
- **No phone number**: The admin email still goes out and clearly shows the phone as unavailable.
- **Sending domain not verified**: Development uses a placeholder sender and approved test recipients. Delivery to real customers is not considered ready until the studio's domain is verified.

## Requirements *(mandatory)*

### Functional Requirements

**Events and recipients**

- **FR-001**: Email MUST be the only external notification channel in this version. Messaging apps, including WhatsApp, are excluded.
- **FR-002**: The system MUST create one notification for each successful event below, and none for refused or failed actions.

  | Event | Recipient | Language |
  |-------|-----------|----------|
  | Payment proof uploaded, including re-upload | Configured studio admin address | English |
  | Booking confirmed | Booking's customer email | Customer's language |
  | Proof rejected and re-upload allowed | Booking's customer email | Customer's language |
  | Booking cancelled, refundable or forfeited | Booking's customer email | Customer's language |

**Content**

- **FR-003**: The new-proof email MUST use the subject "[Lakta Media] New Payment Proof Uploaded - Booking #<reference>" and include customer name, phone number, session date and time, 200 EGP deposit and a direct link to the booking's admin review screen.
- **FR-004**: The confirmation email MUST be Lakta Media branded and include the booking reference, session date and time, studio location and directions, preparation guidelines, cancellation policy summary, and the applicable deadline or lack of a free window as defined in `005`.
- **FR-005**: The rejection email MUST include the booking reference, session date and time, the admin's reason as written, the re-upload deadline and a link to the booking.
- **FR-006**: A cancellation email MUST include the booking reference, session date and time and the correct refund or forfeiture outcome.
- **FR-007**: Customer emails MUST support Arabic (right to left) and English (left to right), including subjects. The customer's language MUST be saved with the booking so it is available when an admin triggers the email. Arabic is used if no preference is available. Email addresses, phone numbers, links and booking references MUST remain readable in Arabic emails.
- **FR-008**: All times in emails MUST be shown in Cairo time and labelled as Cairo time, while stored times remain UTC (Constitution Principle III).
- **FR-009**: Emails MUST NOT contain receipt images, receipt access links, secrets, or sign-in tokens. Booking links MUST require sign-in and the correct admin role or booking ownership. Customer-entered and admin-entered text MUST be treated as plain text.

**Reliability and records**

- **FR-010**: Sending MUST begin only after the booking change has been saved. Email sending or record-keeping MUST NOT fail, delay or undo the booking action, or show an email error to the person performing it.
- **FR-011**: Each attempt MUST be recorded as "pending" before sending and updated to "sent" or "failed". Each record MUST include booking, recipient, type, subject, status, creation and outcome times, and the service message reference or error where available. A missing recipient or invalid setting MUST also produce a failed record.
- **FR-012**: "Sent" MUST mean that the email service accepted the message. It MUST NOT be presented as proof that the recipient received or read it.
- **FR-013**: A rate-limited email MUST be flagged and automatically retried up to 3 more times within 1 hour of its first attempt, waiting at least as long as the service requests. A retry MUST NOT occur after success, outside that hour, or when the message is no longer true. For a rejection email, "no longer true" includes: new proof has been uploaded, the re-upload deadline has passed, or the booking has since been confirmed. Each retry MUST have its own record. Other failures are not automatically retried.
- **FR-014**: Repeated processing of one event, including overlapping retry runs, MUST NOT intentionally send the same notification again after it has been accepted.

**Security and configuration**

- **FR-015**: All sending MUST happen on the server. Email service credentials MUST NOT appear in browser code, responses, source maps, emails or notification records (Constitution Principle VI).
- **FR-016**: The sender address, studio admin address, website address used in links and service credentials MUST be configurable per environment without code changes.
- **FR-017**: Notification records contain personal data and MUST NOT be accessible to signed-out visitors or customers.
- **FR-018**: Non-production environments MUST NOT send to real customers; they MUST use a test service or approved test recipients.

**Quality and governance**

- **FR-019**: Automated tests MUST cover each event, success and failure behavior, retry limits and deadline-related checks. Booking, cancellation and payment logic that triggers emails MUST remain human-authored, and affected time and status logic MUST meet the constitution's test requirements (Principles I and V).

### Key Entities *(include if feature involves data)*

- **Notification**: One message arising from one booking event: booking, event type (admin new proof, customer confirmed, customer rejected, customer cancelled), recipient and language. It may have more than one attempt only through retries.
- **Notification Log Entry** *(extends `002`)*: One attempt to send a notification: notification and booking, recipient, type, subject, status (pending, sent, failed), retry flag, attempt number, creation and outcome times (UTC), service message reference and error detail.
- **Booking** *(defined in `001` and `002`)*: Supplies the reference, customer contact details, session and cancellation details, and stores the customer's language.
- **Notification Settings**: Sender address, studio admin address, website address and protected service credentials for an environment.
- **Studio Email Content**: Studio location, directions and preparation guidelines in Arabic and English.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: In all email failure tests, 0 booking actions fail or are rolled back because of email.
- **SC-002**: While the email service is healthy, 99% of new-proof emails are accepted for sending within 3 seconds of upload completion.
- **SC-003**: With notification record-keeping working normally, 100% of attempts have a record, and every finished attempt shows an outcome and message reference or error where available.
- **SC-004**: 0 email service credentials are found in anything delivered to browsers or in emails and notification records.
- **SC-005**: In tests of every event, 100% create one notification for the correct recipient with all required content.
- **SC-006**: 100% of customer email types render in the correct language and direction with correct Cairo times in an agreed set of common mobile and desktop email apps.
- **SC-007**: In rate-limit tests, 100% of eligible emails follow the retry limits, and 0 are resent after being accepted.
- **SC-008**: Admins can get from a new-proof email to the correct booking with one link selection, plus sign-in if needed.

## Assumptions

## Clarifications

### Session 2026-11-25

- Q: If a rejection email is queued for retry and the booking is subsequently confirmed before the retry fires, should the retry be stopped as "no longer true"? (FR-013) → A: Yes — stop the retry if the booking is no longer in "awaiting payment", including when it has since been confirmed.

## Assumptions

- **Scope**: Reminder and expiry emails, refund-completed emails, admin cancellation alerts, marketing email, delivery, bounce or open tracking, manual resending and a notification log screen are not included.
- The source description says the admin is notified on proof upload or confirmation. Its detailed requirements, `002` and `004` send the confirmation to the customer, so the admin is emailed only about new proof.
- Rejection and cancellation emails come from `002`, `004` and `005`; the source lists their record types but gives no user stories for them.
- Customer email comes from the booking details defined in `002`. The source mentions a verified account email, but an unverified, missing or invalid address does not block a booking action. A customer who signs in by phone may need to supply an email at checkout.
- The admin email is in English, consistent with `002`.
- The source asks for background retry on rate limits without giving limits. Three retries within one hour is the chosen default.
- Staff use the admin review queue as well as email, so a lost alert does not hide a pending booking. Email failures do not raise a separate alert in this version.
- Notification records are retained with the booking. Automatic deletion is not included.
- The studio's admin inbox, production sending domain, location, directions and preparation guidelines are not yet supplied. Placeholders are used during development, and real values are required before launch.
- Production email requires the studio to control and verify its sending domain, including the required domain records.
- The chosen email provider is documented in `doc/006-email-notifications-resend.md`; technical delivery choices belong in planning.
