# Research: Payment Proof Upload & Secure Storage

**Branch**: `003-payment-proof-storage` | **Phase**: 0 | **Date**: 2026-11-25

Decisions inherited from `002-booking-payment-lifecycle` (reference only — do not reimplement):
- `file-type` magic-byte validation (002 Decision 4)
- 60-second grace period logic (002 Decision 5)
- 15-minute signed URLs via Supabase `createSignedUrl(path, 900)` (002 Decision 7)
- Resend fire-and-forget with `notification_logs` (002 Decision 8)
- Private bucket `payment-proofs` (002 Decision 7)
- Audit log on every status change (002 Decision 12)

---

## Decision 1 — Storage Path Format (FR-008)

**Decision**: Store each proof at `payment-proofs/{booking_id}/{random_uuid}.{ext}` where
`random_uuid` is a fresh `crypto.randomUUID()` generated server-side at upload time.

Example: `payment-proofs/a3f2c1b4-…/8d7e6f5a-….jpeg`

**Rationale**: The path is unguessable because:
1. `booking_id` is a UUID (not sequential, not predictable from the reference code).
2. The file-segment UUID is freshly random per upload.
No part of the customer's original filename appears in the path (FR-008). Even if an attacker
knew a booking ID, they would still need to guess the file UUID.

**Why not a hash of the file content?**: A hash of a common screenshot could be predictable or
brute-forced. A random UUID is cheaper to generate and equally opaque.

**Alternatives considered**:
- `{booking_id}/{timestamp}.{ext}` — rejected: timestamps are guessable from `created_at`.
- `{random_uuid}.{ext}` (flat) — viable but loses the implicit grouping by booking that makes
  debugging easier; also slightly harder to scope storage policies.

---

## Decision 2 — Double-Submit Race Condition (Edge Cases)

**Decision**: The status transition from `awaiting_payment` → `proof_uploaded` uses a
conditional UPDATE (same optimistic pattern as 002):

```sql
UPDATE bookings
SET status = 'proof_uploaded',
    proof_uploaded_at = now(),
    updated_at = now()
WHERE id = $booking_id
  AND status = 'awaiting_payment'
RETURNING id;
```

If 0 rows returned: a concurrent upload or expiry already changed the status. The Server Action
returns `BOOKING_STATUS_CHANGED`. The file just uploaded stays in private storage (it is never
executed or exposed) and the customer is shown the current booking state.

**Double-tap scenario**: If two uploads arrive simultaneously:
- Both upload files to storage (two files now in the bucket under different UUIDs).
- Both attempt the conditional UPDATE; exactly one succeeds.
- The winning upload's file becomes current (`is_current = true`).
- The losing upload's file stays in storage but is never referenced by a `payment_proofs` row
  (or is inserted with `is_current = false`). It becomes an unreferenced object.
- An orphan cleanup job (or manual admin tool) can remove unreferenced objects periodically.
  This is out of scope for this feature; orphan files in a private bucket cause no data leak.

**Idempotency**: After `proof_uploaded`, any further upload attempt returns
`BOOKING_NOT_AWAITING_PAYMENT` immediately without touching storage.

---

## Decision 3 — Partial Failure Handling (Edge Cases)

**Decision**: The upload is executed in two steps: (1) write file to Supabase Storage,
(2) update booking status + insert `payment_proofs` row.

If step 1 succeeds but step 2 fails (DB error):
- The file exists in private storage but is not referenced by any row.
- The booking remains `awaiting_payment`.
- The customer retries within their hold window (FR-006).
- The orphan file will be cleaned up out-of-band (see Decision 2).

If step 2 partly fails (file saved, `payment_proofs` inserted, but booking UPDATE rolls back):
- Wrap the DB operations (UPDATE bookings + INSERT payment_proofs + INSERT audit_log) in a
  Supabase RPC call or a Postgres transaction using the service-role key.
- If the transaction fails, nothing in the DB changes. The file stays in storage as an orphan.
- The customer sees a retry message; the booking is unchanged.

**Why not delete the orphan file on failure?**: Supabase Storage delete is a separate
network call that can itself fail. Attempting a cleanup on failure adds a second failure path.
Orphan files in a private bucket are harmless. A periodic cleanup scan is simpler and safer.

---

## Decision 4 — Re-upload After Admin Rejection (FR-015, US1 scenario 4)

**Decision**: When a re-upload is accepted (booking re-enters `awaiting_payment` after
rejection, then customer uploads again):

1. Set all existing `payment_proofs` rows for that booking to `is_current = false`.
2. Insert a new `payment_proofs` row with `is_current = true`.
3. Update booking status to `proof_uploaded`.
4. Write audit log entry.
5. Trigger admin notification email.

All previous proofs are preserved in private storage with `is_current = false` for the full
audit history (FR-015). They are never deleted or overwritten.

This is atomic within a Postgres transaction (steps 1–4).

---

## Decision 5 — Upload Access Control (FR-001, FR-009)

**Decision**: The `uploadPaymentProof` Server Action:
1. Verifies the Clerk session — rejects with `NOT_AUTHENTICATED` if none.
2. Fetches the booking and confirms `booking.customer_id = currentUser.id` — rejects with
   `NOT_AUTHORIZED` if mismatched.
3. Confirms `booking.status = 'awaiting_payment'` and time is within grace window.
4. Only then proceeds to storage write.

No Supabase Storage credentials with write access are ever returned to the browser.
The service-role key (write access) is used only server-side (Constitution Principles IV, VI).

The anon key (public facing) MUST NOT have write access to the `payment-proofs` bucket. Bucket
policy: authenticated users cannot write directly — all writes go through the Server Action.

---

## Decision 6 — Admin Notification Email Content (FR-017)

**Decision**: The admin email contains:
- Subject: `[Lakta Media] New Payment Proof — Booking #LK-XXXXXX`
- Body (English): customer name, customer phone, session date/time (Cairo), deposit 200 EGP,
  booking reference, link to `/admin/bookings/{id}`
- The email does NOT include the receipt image or any storage URL (FR-017 explicit requirement)
- The admin review link requires admin sign-in; it is not an open URL

Sending is fire-and-forget (002 Decision 8): any failure is caught and logged to
`notification_logs` with `type = 'admin_proof_uploaded'`. The upload still succeeds.
