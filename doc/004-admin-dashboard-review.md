# Feature Specification: Admin Verification Dashboard & Booking Lifecycle State Engine

**Feature Branch**: `004-admin-dashboard-review`

**Created**: 2026-11-24

**Status**: Draft

**Input**: User description: "Admin reviews proof in an admin dashboard and either: Confirms: booking moves to confirmed, confirmed_at is recorded, customer's booking page updates to show confirmation. Rejects: booking returns to pending_payment, allowing the customer to re-upload proof (needs its own fresh expiry — unconfirmed how long). On confirmation, admin/customer notified by email via Resend. Auto-expiry: If 12 hours pass with no proof, booking auto-transitions to expired. All state transitions execute server-side with server-side role checks for admin."

---

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Admin Approves Valid InstaPay Proof and Confirms Booking (Priority: P1)

An authorized studio administrator logs into the Lakta Media admin dashboard (`/admin/bookings`). The queue displays all bookings in `proof_uploaded` status, highlighting customer name, slot time in Cairo, and deposit amount (200 EGP). The admin clicks on a pending entry, inspects the receipt via a secure signed URL modal, checks their studio InstaPay account to confirm receipt of funds, and clicks the "Confirm Booking" button. The server verifies the admin's Clerk authorization, updates the booking status to `confirmed`, stamps `confirmed_at = NOW()`, creates an audit log entry, dispatches a confirmation email via Resend to the customer, and signals the customer's active booking page to update to "Confirmed".

**Why this priority**: Studio revenue and booking finalization require manual human verification of bank receipts before the calendar slot is locked.

**Independent Test**: Can be tested by invoking the admin confirmation server action with valid admin credentials on a `proof_uploaded` booking, asserting:
1. Status updates to `confirmed`.
2. `confirmed_at` is stamped in UTC.
3. Confirmation email dispatch is queued.
4. Non-admin callers receive HTTP 403 Forbidden.

**Acceptance Scenarios**:

1. **Given** a booking in `proof_uploaded` status, **When** an authenticated admin executes the confirmation action, **Then** `bookings.status` changes to `'confirmed'`, and `bookings.confirmed_at` is recorded.
2. **Given** a customer has the booking page open in their browser, **When** the admin confirms the booking, **Then** the customer's page updates in real-time or on refresh to show a green "Confirmed" badge with studio location directions and preparation guidelines.

---

### User Story 2 - Admin Rejects Invalid Proof and Triggers Re-Upload Window (Priority: P1)

An admin inspects a submitted receipt and notices the amount is incorrect (e.g. 50 EGP instead of 200 EGP) or the transfer was sent to an unrelated account. The admin enters a rejection reason (e.g., "Transfer receipt is blurry or amount mismatch") and clicks "Reject Proof". The system transitions the booking status back to `pending_payment`, records the rejection reason, creates an audit record, and resets the expiration deadline for re-upload to a fresh 12-hour countdown (`expires_at = NOW() + INTERVAL '12 hours'`). The customer's booking view is updated to show the rejection notice and allows them to upload a corrected receipt.

**Why this priority**: Prevents fraudulent or erroneous reservations while giving genuine customers an opportunity to correct transfer mistakes without losing their desired slot.

**Independent Test**: Can be tested by executing the rejection server action, verifying status reverts to `pending_payment`, receipt is archived, rejection note is recorded, and re-upload expiry timestamp is refreshed.

**Acceptance Scenarios**:

1. **Given** a booking in `proof_uploaded`, **When** the admin rejects with reason "Amount does not match 200 EGP", **Then** the booking status returns to `pending_payment`, and rejection details are recorded in `booking_audit_logs`.
2. **Given** the customer views the rejected booking, **When** rendered, **Then** the rejection reason is displayed alongside a re-upload button with an active countdown timer reflecting the new expiration deadline.

---

### User Story 3 - Automated Background Expiration of Unpaid Slots (Priority: P1)

A customer creates a provisional booking at 08:00 AM (`expires_at = 20:00:00Z`), but never uploads a payment receipt. At 20:01:00Z, the automated background worker (cron job / Supabase Edge Function / scheduled API trigger) executes. It scans for all bookings where `status = 'pending_payment'` AND `expires_at < NOW()`. The worker executes a batch state transition, moving the booking to `expired`, logging the auto-expiry event, and immediately freeing the slot in the database for other customers to book.

**Why this priority**: Essential for automated inventory recovery. Prevents abandoned checkout reservations from blocking valid customers from booking available studio slots.

**Independent Test**: Can be tested by inserting a `pending_payment` booking with `expires_at = NOW() - INTERVAL '1 minute'`, running the expiration worker script, and asserting that status transitions to `expired` and the slot reappears in availability queries.

**Acceptance Scenarios**:

1. **Given** a booking in `pending_payment` with `expires_at` in the past, **When** the expiration worker executes, **Then** the booking status is updated to `expired`.
2. **Given** the booking has transitioned to `expired`, **When** another customer checks the calendar for that slot, **Then** the slot is returned as available and can be reserved.

---

### User Story 4 - Admin Dashboard Metrics & Filterable Calendar View (Priority: P2)

The studio manager opens the Lakta Media admin portal to view the studio's operational schedule for the upcoming week. The dashboard provides quick metric cards (Total Confirmed This Week, Pending Proofs, Today's Sessions), a date range picker, and status filters (`All`, `Pending Review`, `Confirmed`, `Cancelled`, `Expired`).

**Why this priority**: Provides operational visibility for studio photographers and front-desk staff to manage daily studio throughput.

**Independent Test**: Can be tested by navigating to `/admin/bookings`, toggling filters, and verifying query parameters filter database records accurately.

**Acceptance Scenarios**:

1. **Given** an admin opens `/admin/bookings`, **When** clicking the "Pending Review" tab, **Then** only bookings in `proof_uploaded` status are displayed, sorted oldest-first to prioritize urgent reviews.

---

### Edge Cases

- **Race Condition: Admin Approves Exactly When Customer Cancels**: How does the system resolve simultaneous approval and cancellation? Both mutations run inside serializable/row-locked transactions (`SELECT ... FOR UPDATE`). The first transaction commits; the second fails gracefully with an "Action no longer valid" notice.
- **Admin Session Hijacking or Privilege Escalation**: Can an ordinary customer invoke the `/api/admin/confirm` endpoint? No. The endpoint verifies `auth().sessionClaims?.metadata?.role === 'admin'` using Clerk's server-side SDK. If role is not `admin`, it throws HTTP 403 Forbidden without executing any DB updates.
- **Multiple Admins Reviewing Same Booking**: Admin A and Admin B both have the dashboard open. Admin A confirms the booking; Admin B then clicks Reject. How is this handled? Admin B's mutation checks `WHERE id = [id] AND status = 'proof_uploaded'`. Since the status is already `'confirmed'`, the update affects 0 rows, and Admin B receives a notice: "Booking was already processed by another administrator".

---

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: Admin dashboard routes and server mutations MUST strictly enforce server-side role verification (Clerk role `'admin'`) (Constitution Principle IV).
- **FR-002**: Client-side role checks MUST ONLY be used for UI visibility and MUST NOT serve as a security boundary (Constitution Principle IV).
- **FR-003**: The admin dashboard MUST provide a prioritized queue of bookings in `proof_uploaded` status awaiting manual review.
- **FR-004**: When an admin confirms a booking:
  - The system MUST update `status` to `'confirmed'`.
  - The system MUST record `confirmed_at = NOW()`.
  - The system MUST record the admin's Clerk ID in the audit log.
  - The system MUST trigger a confirmation email via Resend to the customer.
- **FR-005**: When an admin rejects a proof:
  - The system MUST update `status` to `'pending_payment'`.
  - The system MUST record the rejection reason.
  - The system MUST establish a fresh 12-hour re-upload expiration deadline (`expires_at = NOW() + INTERVAL '12 hours'`).
  - The system MUST allow the customer to upload a new proof file.
- **FR-006**: The system MUST execute an automated expiration worker (running at least every 5 minutes) that transitions all bookings where `status = 'pending_payment'` AND `expires_at < NOW()` to `'expired'`.
- **FR-007**: When a booking transitions to `'expired'`, the slot MUST be immediately released for other customers to reserve.
- **FR-008**: Every state transition (confirm, reject, expire) MUST be recorded in an immutable `booking_audit_logs` table with actor, timestamp, previous status, and new status.
- **FR-009**: All state transition logic MUST be human-authored and covered by unit tests (Constitution Principle I & V).

---

### Key Entities *(include if feature involves data)*

- **`bookings` (Transitions & Fields)**:
  - `status`: `'pending_payment'`, `'proof_uploaded'`, `'confirmed'`, `'expired'`, `'cancelled_refundable'`, `'cancelled_forfeited'`
  - `confirmed_at`: Timestamptz (UTC, recorded on confirmation)
  - `last_rejection_reason`: Text (Nullable, stored on rejection)
  - `rejection_count`: Integer (Default: 0)

- **`booking_audit_logs`**:
  - `id`: UUID (Primary Key)
  - `booking_id`: UUID (Foreign Key to `bookings.id`)
  - `actor_type`: Text (`'customer'`, `'admin'`, `'system_cron'`)
  - `actor_id`: Text (Clerk user ID or `'system'`)
  - `from_status`: Text
  - `to_status`: Text
  - `reason`: Text (Nullable)
  - `metadata`: JSONB (IP address, user agent, signed URL tokens)
  - `created_at`: Timestamptz (UTC, Default: `NOW()`)

---

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: 100% of admin mutations verify admin role authorization server-side; zero unauthorized status transitions possible.
- **SC-002**: 100% of expired slots are returned to available inventory within 5 minutes of their expiration timestamp.
- **SC-003**: Admin dashboard load time for 100 recent bookings is under 500 milliseconds.
- **SC-004**: 100% of state transitions produce an immutable audit log entry.

---

## Assumptions

- Studio administrators have authenticated Clerk accounts assigned the `admin` role in user metadata or organization settings.
- Admins verify InstaPay transfers against their studio mobile banking notifications before clicking "Confirm".
- Rejections are infrequent exceptions (e.g., blurry image, incorrect amount) rather than the standard flow.
