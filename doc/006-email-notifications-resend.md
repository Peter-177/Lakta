# Feature Specification: Resend Email Notification System

**Feature Branch**: `006-email-notifications-resend`

**Created**: 2026-11-24

**Status**: Draft

**Input**: User description: "On new proof upload or on confirmation, admin is notified by email via Resend (not WhatsApp — decided against it due to Business API approval overhead). Email sending (Resend) happens server-side; failures are logged and do not block the underlying booking/upload action. No secrets or API keys in client-side code. Studio's email domain for Resend sender verification is unconfirmed (using placeholder during development)."

---

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Admin Notification on Payment Proof Upload (Priority: P1)

A customer finishes uploading their 200 EGP transfer receipt. As soon as the upload is saved and the state moves to `proof_uploaded`, the server action invokes the Resend transactional email API in a detached/non-blocking background task. An email is dispatched to the studio administration inbox (`admin@laktamedia.com` / configured admin email). The email subject reads: `[Lakta Media] New Payment Proof Uploaded - Booking #ABC123`. The body contains the customer name, phone number, session date and time in Cairo, deposit amount (200 EGP), and a direct link to the admin dashboard review modal.

**Why this priority**: Studio staff must be promptly alerted when a customer submits proof so they can verify funds in InstaPay without delays.

**Independent Test**: Can be tested by executing the proof upload action in a test environment with a mocked Resend client or test API key, asserting that Resend `emails.send()` is called with correct recipient, subject, and metadata payload.

**Acceptance Scenarios**:

1. **Given** a customer successfully uploads a payment screenshot, **When** the database commit completes, **Then** Resend is invoked to send an email to the studio admin address.
2. **Given** the admin receives the email, **When** they click the dashboard link in the email, **Then** they are taken directly to the specific booking's review modal in the admin portal.

---

### User Story 2 - Customer Notification on Booking Confirmation (Priority: P1)

An administrator reviews the customer's transfer screenshot, confirms the 200 EGP was received in InstaPay, and clicks "Confirm Booking". The system immediately dispatches a branded, bilingual confirmation email via Resend to the customer's verified email address (from Clerk). The email confirms their reservation, summarizes the studio session date and time in Cairo, outlines studio location/directions, reminds the customer of studio preparation guidelines, and summarizes the free cancellation policy.

**Why this priority**: Confirms the commercial agreement with the customer and provides official documentation of their reserved studio session.

**Independent Test**: Can be tested by triggering the admin confirmation action, confirming that an email is dispatched to `customer_email` with localized HTML content and session parameters.

**Acceptance Scenarios**:

1. **Given** an admin confirms a booking, **When** the status updates to `confirmed`, **Then** a confirmation email is dispatched to the customer's registered email address.
2. **Given** the customer selected Arabic as their site language, **When** the email arrives, **Then** the email is rendered in Arabic RTL with Cairo local time formatting.

---

### User Story 3 - Resilient, Non-Blocking Email Dispatch on API Failure (Priority: P1)

A customer uploads their payment proof during a transient Resend API outage (e.g. HTTP 500 or network timeout). The email dispatch attempt throws an error. The system catches the error, logs the full failure context to `notification_logs`, and completes the customer's proof upload transaction without rolling back the state transition or displaying an error to the customer.

**Why this priority**: Non-blocking resilience is an explicit architectural constraint. Outages of third-party communication services must never prevent customer bookings or database state progression.

**Independent Test**: Can be tested by mocking Resend to throw a network error or HTTP 500, executing the upload action, and verifying that the booking remains in `proof_uploaded` and the error is logged to `notification_logs`.

**Acceptance Scenarios**:

1. **Given** the Resend API is unreachable or returns HTTP 500, **When** a proof upload or confirmation occurs, **Then** the booking transaction completes normally.
2. **Given** a failed email dispatch, **When** the exception is caught, **Then** an entry is written to `notification_logs` with `status = 'failed'` and the error stack trace.

---

### Edge Cases

- **Invalid Customer Email Address**: The customer's Clerk profile has an unverified or malformed email address. Resend returns HTTP 422 Unprocessable Entity. The server catches the 422, records the failure, and does not block the confirmation flow.
- **Resend Rate Limiting (HTTP 429)**: Under burst conditions, Resend returns rate limit errors. The notification engine catches this and flags the record for background retry.
- **Sender Domain Verification**: The studio has not completed domain DNS records for Resend. How is sending handled in development? [NEEDS CLARIFICATION: Verified studio email domain]. During development, the sender address is configured as a placeholder (`onboarding@resend.dev` or `test@resend.dev`), with environment variable configuration for production (`SENDER_EMAIL`).

---

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The system MUST utilize Resend as the sole external notification service (WhatsApp is explicitly excluded due to Business API approval overhead).
- **FR-002**: All Resend API calls MUST execute exclusively from server-side code (server actions or route handlers); the `RESEND_API_KEY` MUST NOT be exposed to client bundles (Constitution Principle VI).
- **FR-003**: The system MUST dispatch an email notification to the studio admin inbox upon every successful payment proof upload.
- **FR-004**: The system MUST dispatch a confirmation email to the customer upon admin confirmation of the booking.
- **FR-005**: All email dispatch operations MUST be non-blocking; any failure in the Resend API MUST be caught, logged, and MUST NOT roll back or fail the database booking transaction.
- **FR-006**: The system MUST support localized email templates in both Arabic (RTL) and English (LTR) matching the customer's locale.
- **FR-007**: The system MUST use a configurable sender address via environment variable `RESEND_SENDER_EMAIL` [NEEDS CLARIFICATION: verified studio production domain; placeholder used for development].
- **FR-008**: The system MUST record every notification attempt, delivery status, and external message ID or error in a `notification_logs` table.

---

### Key Entities *(include if feature involves data)*

- **`notification_logs`**:
  - `id`: UUID (Primary Key)
  - `booking_id`: UUID (Foreign Key to `bookings.id`)
  - `recipient_email`: Text
  - `notification_type`: Text (`'admin_proof_uploaded'`, `'customer_confirmed'`, `'customer_cancelled'`, `'customer_rejected'`)
  - `subject`: Text
  - `resend_email_id`: Text (Nullable, returned from Resend API)
  - `status`: Text (`'sent'`, `'failed'`, `'pending'`)
  - `error_message`: Text (Nullable)
  - `sent_at`: Timestamptz (UTC, Default: `NOW()`)

---

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: 0% database transaction aborts or booking workflow failures caused by Resend API timeouts or errors.
- **SC-002**: 99% of admin proof upload notifications dispatched within 3 seconds of file upload completion.
- **SC-003**: 100% of notification attempts logged in `notification_logs` with delivery state or error diagnostics.
- **SC-004**: Zero Resend API tokens present in client-side code or network responses.

---

## Assumptions

- Studio administrators monitor the configured admin email inbox (`RESEND_ADMIN_EMAIL`) for real-time booking alerts.
- Development and staging environments use Resend test keys with allowed sandbox recipients (`onboarding@resend.dev`).
- Production domain DNS records (SPF, DKIM, DMARC) will be configured once the studio domain is finalized.
