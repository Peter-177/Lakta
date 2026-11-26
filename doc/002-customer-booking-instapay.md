# Feature Specification: Customer Authentication, Slot Reservation & InstaPay Checkout

**Feature Branch**: `002-customer-booking-instapay`

**Created**: 2026-11-24

**Status**: Draft

**Input**: User description: "Customer logs in via Clerk, selects a studio time slot, and creates a booking. Deposit: fixed 200 EGP, paid via InstaPay transfer (no payment gateway). Initial state: pending_payment — created when customer selects a slot. Has expires_at = created_at + 12 hours. If 12 hours pass with no payment proof uploaded: booking auto-transitions to expired, and the slot becomes available again."

---

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Authenticated Customer Reserves Slot and Receives InstaPay Instructions (Priority: P1)

An authenticated customer browses the studio calendar, selects an open 2-hour slot (e.g., Saturday 14:00–16:00), and clicks "Reserve Slot". The system creates a booking record in `pending_payment` status with an expiration timestamp set to exactly 12 hours in the future (`expires_at = created_at + 12 hours`). The customer is immediately navigated to a dedicated booking checkout page displaying the 200 EGP deposit requirement, clear InstaPay transfer instructions (InstaPay handle/IPA, phone number, and transfer reference code), and an active 12-hour countdown timer.

**Why this priority**: This represents the primary conversion funnel where visitor interest converts into a provisional business transaction.

**Independent Test**: Can be tested by logging in as a test customer, picking an available slot, clicking Reserve, and verifying that the database record is in `pending_payment` with `expires_at` set to +12 hours and 200 EGP deposit noted.

**Acceptance Scenarios**:

1. **Given** a customer is signed in via Clerk, **When** they click "Reserve" on an open slot, **Then** a booking record is created with `status = 'pending_payment'`, `deposit_amount_egp = 200`, and `expires_at = created_at + 12 hours`.
2. **Given** the booking is created, **When** the confirmation/checkout screen renders, **Then** the page displays:
   - Selected session date and time in Cairo local time.
   - Deposit amount: 200 EGP.
   - Studio InstaPay payment details (IPA handle, mobile number, and unique transfer memo).
   - Prominent 12-hour countdown timer with real-time remaining minutes and seconds.

---

### User Story 2 - Unauthenticated Visitor Authentication Gate (Priority: P2)

An anonymous visitor arrives at the booking page and clicks on an available slot. The system detects that the user is not authenticated and seamlessly presents the Clerk sign-in/sign-up modal (supporting Google authentication and phone/email credentials). Once authentication completes, the user is redirected back to complete the slot reservation without losing their selected date and time.

**Why this priority**: Required for associating bookings with verified customer identities and contact details for downstream notifications.

**Independent Test**: Can be tested by browsing in incognito mode, selecting a slot, verifying Clerk modal invocation, signing in, and confirming completion of the reservation.

**Acceptance Scenarios**:

1. **Given** an unauthenticated visitor clicks an available slot, **When** they attempt to reserve, **Then** Clerk authentication is triggered, storing the selected slot identifier in session/URL state.
2. **Given** the visitor successfully completes Clerk sign-in, **When** redirected, **Then** the reservation flow resumes with their verified Clerk user ID and contact email.

---

### User Story 3 - Persistent 12-Hour Expiration Countdown Across Devices (Priority: P2)

A customer creates a provisional booking on their mobile phone, receives the InstaPay instructions, and exits the browser to open their banking application. Later, they open the booking link on their desktop computer. The system retrieves the existing booking, calculates remaining time from the server-persisted `expires_at` timestamp, and displays the exact remaining time on the countdown timer.

**Why this priority**: Mobile banking workflows in Egypt require customers to leave the website to open InstaPay. Countdown state must not reset or depend on local browser storage.

**Independent Test**: Can be tested by creating a booking, altering local device clock, refreshing the page, and confirming that remaining time is derived purely from server UTC `expires_at - current_utc`.

**Acceptance Scenarios**:

1. **Given** a booking with `created_at = 10:00:00Z` and `expires_at = 22:00:00Z`, **When** the page is loaded at `14:00:00Z` on any device, **Then** the timer displays exactly `08:00:00` remaining.
2. **Given** the customer's local device clock is skewed by +2 hours, **When** the page renders, **Then** the timer uses server-synchronized time and does not prematurely expire.

---

### Edge Cases

- **Expiry Boundary While Customer Views Screen**: The 12-hour countdown reaches `00:00:00` while the customer is looking at the screen. How does the UI behave? The timer reaches zero, disables the proof upload button, displays an alert stating the reservation has expired, and invites the customer to return to the calendar to select a new slot.
- **Multiple Concurrent Bookings by Same Customer**: Can a single customer hold multiple provisional slots simultaneously? The system allows a customer to hold at most one active `pending_payment` booking at a time to prevent slot hoarding, unless explicitly permitted.
- **Service Package Upgrades**: Does the customer choose package options during booking? [NEEDS CLARIFICATION: Service package options and tier selections].

---

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: Customers MUST be authenticated via Clerk prior to creating a booking reservation.
- **FR-002**: Slot reservation MUST be executed via a server-side action with server-side authentication validation (Constitution Principle IV).
- **FR-003**: All booking logic MUST be authored with human developer verification (Constitution Principle I).
- **FR-004**: Upon slot selection, the system MUST create a `bookings` record with initial status `pending_payment`.
- **FR-005**: The system MUST set `expires_at` to exactly 12 hours from `created_at` (`created_at + INTERVAL '12 hours'`).
- **FR-006**: The deposit amount MUST be set to a fixed 200 EGP (`deposit_amount_egp = 200.00`).
- **FR-007**: The system MUST NOT utilize any automated payment gateway (e.g. Stripe/Paymob); all payments MUST be executed via manual InstaPay transfer.
- **FR-008**: The checkout page MUST display complete InstaPay instructions, including studio IPA handle, account holder name, recipient mobile number, and booking reference code [NEEDS CLARIFICATION: exact studio InstaPay transfer details].
- **FR-009**: The system MUST display an active, real-time countdown timer bound to the server's `expires_at` UTC timestamp.
- **FR-010**: All session bookings MUST maintain a uniform 2-hour duration with a fixed 200 EGP deposit requirement.
- **FR-011**: If `expires_at` is reached without payment proof upload, the booking MUST be eligible for automatic transition to `expired`.
- **FR-012**: No client-side code MUST be trusted for status updates, expiry calculation, or price modification (Constitution Principle IV & VI).

---

### Key Entities *(include if feature involves data)*

- **`bookings`**:
  - `id`: UUID (Primary Key)
  - `studio_id`: UUID (Foreign Key to `studios.id`)
  - `customer_id`: Text (Clerk User ID)
  - `customer_name`: Text (Retrieved from Clerk user profile)
  - `customer_email`: Text (Retrieved from Clerk user profile)
  - `customer_phone`: Text (Clerk or user input phone number)
  - `package_id`: UUID (Foreign Key to `packages.id` - nullable/default standard)
  - `slot_start_utc`: Timestamptz (UTC)
  - `slot_end_utc`: Timestamptz (UTC)
  - `deposit_amount_egp`: Numeric(10, 2) (Default: `200.00`)
  - `total_price_egp`: Numeric(10, 2) ([NEEDS CLARIFICATION: Package total price])
  - `status`: BookingStatus Enum (`'pending_payment'`, `'proof_uploaded'`, `'confirmed'`, `'expired'`, `'cancelled_refundable'`, `'cancelled_forfeited'`)
  - `expires_at`: Timestamptz (UTC, `created_at + 12 hours`)
  - `created_at`: Timestamptz (UTC)
  - `updated_at`: Timestamptz (UTC)

- **`packages`**:
  - `id`: UUID (Primary Key)
  - `name_en`: Text (e.g. "Standard Portrait Session")
  - `name_ar`: Text (e.g. "جلسة بورتريه قياسية")
  - `duration_hours`: Integer (Default: 2)
  - `base_price_egp`: Numeric(10, 2) ([NEEDS CLARIFICATION: Pricing])
  - `is_active`: Boolean (Default: `true`)

---

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: 100% of newly created bookings have an `expires_at` timestamp calculated exactly at `created_at + 12 hours`.
- **SC-002**: Time from slot selection to display of InstaPay instructions is under 750 milliseconds.
- **SC-003**: 0% client-side price or deposit manipulation vulnerabilities, verified by automated penetration tests trying to inject altered deposit values.
- **SC-004**: 95% of test users successfully locate InstaPay transfer instructions and transfer reference code without support prompts.

---

## Assumptions

- Customers have access to the Egyptian InstaPay mobile application on their devices.
- Deposit verification is manual; Lakta Media studio staff checks their InstaPay account notifications matching incoming transfers to customer booking references.
- Customer contact information (name, email, phone) is obtained through Clerk profile synchronization or mandatory checkout form fields.
