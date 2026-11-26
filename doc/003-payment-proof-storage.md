# Feature Specification: Payment Proof Upload & Secure Storage Pipeline

**Feature Branch**: `003-payment-proof-storage`

**Created**: 2026-11-24

**Status**: Draft

**Input**: User description: "If customer uploads a payment screenshot before expiry: booking moves to proof_uploaded. No auto-expiry from this state — it waits indefinitely for admin action. Upload goes to a private Supabase Storage bucket; admin views it via signed URL only. On new proof upload, admin is notified by email via Resend."

---

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Customer Uploads InstaPay Receipt Before Expiry (Priority: P1)

A customer who just completed a 200 EGP InstaPay transfer takes a screenshot of the transfer receipt on their mobile banking app. On the Lakta Media booking checkout page, they use the file uploader to select their screenshot (JPEG, PNG, or WEBP). The file is securely streamed directly to a private Supabase Storage bucket via a server action. Once uploaded, the system records the file reference and transitions the booking status from `pending_payment` to `proof_uploaded`. The customer screen immediately transitions from the active countdown timer to a celebratory pending review screen: "Payment Proof Received — Awaiting Studio Confirmation".

**Why this priority**: Uploading the payment screenshot is the critical gate that stops slot forfeiture and submits the customer's payment claim to studio management.

**Independent Test**: Can be tested by creating a `pending_payment` booking, submitting an image via the upload endpoint, and verifying:
1. File exists in the private Supabase storage bucket under a non-guessable path.
2. File is inaccessible via direct unauthenticated public URL.
3. Database booking status is updated to `proof_uploaded`.

**Acceptance Scenarios**:

1. **Given** a booking in `pending_payment` with 6 hours remaining, **When** the customer uploads a valid 2MB JPEG screenshot, **Then** the file is stored in `payment-proofs/[booking_id]/[hash].[ext]`, and booking status transitions to `proof_uploaded`.
2. **Given** the upload completes successfully, **When** the customer refreshes the page, **Then** the 12-hour expiration timer is no longer running, and the status badge shows `proof_uploaded` (Awaiting Verification).

---

### User Story 2 - Auto-Expiry Freeze Upon Proof Upload (Priority: P1)

A customer uploads their payment proof with only 5 minutes remaining before the 12-hour expiration window. Once the state transitions to `proof_uploaded`, the auto-expiration engine completely ignores this booking. The booking waits indefinitely in `proof_uploaded` until a human studio admin takes action (either approving or rejecting the submission).

**Why this priority**: Protects customer deposits. Once a receipt is submitted, the customer should never lose their slot simply because studio admins did not review it within the original 12 hours.

**Independent Test**: Can be tested by inserting a `proof_uploaded` booking whose `expires_at` timestamp is in the past, running the auto-expiry cron job, and verifying that the booking remains in `proof_uploaded` and the slot remains locked.

**Acceptance Scenarios**:

1. **Given** a booking in `proof_uploaded` where `NOW() > expires_at`, **When** the expiration job runs, **Then** the booking is NOT transitioned to `expired`, and remains reserved.

---

### User Story 3 - Admin Views Proof via Time-Limited Signed URL (Priority: P1)

An authorized studio administrator logs into the admin portal and navigates to the pending verification queue. To inspect the customer's transfer screenshot, the admin clicks "View Receipt". The server validates the admin's role, contacts Supabase Storage, and generates a time-limited signed URL valid for exactly 15 minutes. The admin views the high-resolution receipt in a secure modal to verify the 200 EGP amount, recipient account name, and transfer timestamp.

**Why this priority**: Guarantees zero public data leaks of customer financial receipts and banking information (Constitution Principle VI).

**Independent Test**: Can be tested by requesting the receipt URL as an admin, confirming HTTP 200 with image data, waiting for URL expiration (or testing an unsigned public request), and confirming that public requests return HTTP 403/400.

**Acceptance Scenarios**:

1. **Given** an authenticated admin requests a proof image, **When** the signed URL is generated, **Then** it expires in 15 minutes and allows access only to that specific asset.
2. **Given** an unauthenticated user or an external attacker attempts to access `https://[project].supabase.co/storage/v1/object/public/payment-proofs/[file]`, **Then** Supabase Storage returns HTTP 403 Forbidden.

---

### Edge Cases

- **Upload at 11:59:59 Before Expiry**: The customer begins the upload payload with 1 second remaining, and network latency causes the file write to finish 2 seconds past the 12-hour deadline. How does the server resolve this? The server action checks if the current state is still `pending_payment` and allows a 60-second grace window, or validates that the upload initiation began prior to expiration.
- **Malicious or Invalid File Formats**: A user attempts to upload an executable, SVG with script injection, or PDF file. How does the system handle this? The server validates magic bytes (header inspection) rejecting non-image payloads, allowing strictly `image/jpeg`, `image/png`, and `image/webp`. Max file size is capped at 10 MB.
- **Direct Storage URL Exposure**: Could a customer access other customers' receipts? No. Direct storage access is blocked by RLS policies; signed URLs are only generated on the server after admin role verification.

---

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The system MUST store payment proofs in a dedicated private Supabase Storage bucket (`payment-proofs`).
- **FR-002**: The storage bucket MUST NOT be public; public reads MUST be completely disabled at the storage bucket policy level.
- **FR-003**: The customer MUST only be permitted to upload proof while the booking is in `pending_payment` status and `NOW() < expires_at`.
- **FR-004**: The server MUST validate uploaded file MIME types by checking file magic bytes, allowing only `image/jpeg`, `image/png`, and `image/webp`.
- **FR-005**: The server MUST restrict uploaded file size to a maximum of 10 MB.
- **FR-006**: Upon successful file persistence, the system MUST execute a server-side state transition from `pending_payment` to `proof_uploaded`.
- **FR-007**: Once in `proof_uploaded`, the booking MUST NOT be subject to automated expiration; it MUST wait indefinitely for admin action.
- **FR-008**: The system MUST generate short-lived signed URLs (15-minute expiration) exclusively server-side upon verified admin request (Constitution Principle IV & VI).
- **FR-009**: The system MUST trigger an email notification to the studio administrator via Resend upon successful proof upload.
- **FR-010**: All storage operations and state updates MUST be executed via server actions or server API routes; no client-side Supabase credentials with write access to private buckets MUST be exposed (Constitution Principle VI).

---

### Key Entities *(include if feature involves data)*

- **`payment_proofs`**:
  - `id`: UUID (Primary Key)
  - `booking_id`: UUID (Foreign Key to `bookings.id`, Unique Constraint)
  - `storage_path`: Text (e.g. `proofs/2026/11/booking-uuid-receipt.webp`)
  - `file_name_original`: Text
  - `file_size_bytes`: Bigint
  - `mime_type`: Text (e.g. `'image/jpeg'`)
  - `uploaded_by_clerk_id`: Text
  - `uploaded_at`: Timestamptz (UTC, Default: `NOW()`)

- **`bookings` (State Field)**:
  - `status`: Updated from `'pending_payment'` to `'proof_uploaded'`.
  - `proof_uploaded_at`: Timestamptz (UTC)

---

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: 0% unauthorized access incidents or public leaks of payment receipts.
- **SC-002**: Upload handling, image validation, storage write, and database state update complete in under 3 seconds on a standard 3G/4G mobile connection.
- **SC-003**: 100% of bookings in `proof_uploaded` state are excluded from the auto-expiry cron job.
- **SC-004**: 100% of signed URLs become invalid after their configured TTL (15 minutes).

---

## Assumptions

- Uploaded screenshots are clear enough for studio admins to verify InstaPay transfer details (reference code, 200 EGP amount, timestamp).
- Customers typically upload receipts from mobile phones immediately after completing the InstaPay transfer.
- Network upload failures display localized retry prompts without invalidating the held slot reservation.
