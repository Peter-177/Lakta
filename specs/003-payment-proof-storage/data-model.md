# Data Model: Payment Proof Upload & Secure Storage

**Branch**: `003-payment-proof-storage` | **Phase**: 1 | **Date**: 2026-11-25

This feature introduces no new tables beyond those already defined in `002-booking-payment-lifecycle`.
It refines and constrains the `payment_proofs` entity and the interaction with `bookings`.

---

## Entity — PaymentProof (defined in 002, constrained here)

See `002-booking-payment-lifecycle/data-model.md` Entity 2 for the full column list.
Key constraints and behaviors specific to this feature:

**Storage path format** (FR-008):
```
payment-proofs/{booking_id}/{random_uuid}.{ext}
```
- `booking_id` is the booking's UUID
- `random_uuid` is a fresh `crypto.randomUUID()` per upload
- `ext` is `jpeg`, `png`, or `webp` (lowercase, from validated MIME type)
- Never derived from the customer's original filename

**is_current flag** (FR-015):
- Exactly one row per booking has `is_current = true` at any time
- On re-upload: all existing rows for the booking set to `is_current = false` before new row insert
- Earlier proofs remain in storage and in the table with `is_current = false` — never deleted

**Conditional insert** (Decision 2 / FR-012):
```sql
-- Step 1: atomic transaction
-- a) Set previous proofs to not current
UPDATE payment_proofs SET is_current = false WHERE booking_id = $1;

-- b) Insert new proof
INSERT INTO payment_proofs (booking_id, storage_path, original_filename,
  file_size_bytes, mime_type, uploaded_by, is_current)
VALUES ($1, $2, $3, $4, $5, $6, true);

-- c) Conditional booking status update (optimistic concurrency)
UPDATE bookings
SET status = 'proof_uploaded',
    proof_uploaded_at = now(),
    updated_at = now()
WHERE id = $1 AND status = 'awaiting_payment'
RETURNING id;

-- d) Insert audit log entry (always)
INSERT INTO booking_audit_logs ...;
-- All in one transaction; rolls back atomically on any failure.
```

---

## Booking fields added by this feature (column already in 002 schema)

| Column | Type | Notes |
|---|---|---|
| `proof_uploaded_at` | `timestamptz` | Set when status first becomes `proof_uploaded` |

---

## State Transitions Relevant to This Feature

```
awaiting_payment
    │
    │ customer uploads valid proof within allowed window (Server Action)
    ▼
proof_uploaded  ←──────────────────────── (stays here until admin acts)
    │                                               │
    │ admin confirms (spec 002/004)                 │ admin rejects (spec 002/004)
    ▼                                               ▼
confirmed                                    awaiting_payment (new 12h hold)
                                                    │
                                             customer re-uploads
                                                    ▼
                                             proof_uploaded (new current proof)
```

**Invariant** (FR-013, SC-005):
Automated expiry processes MUST skip any booking with `status = 'proof_uploaded'` regardless
of `expires_at`. This is enforced in the cron handler from `002`:
```sql
UPDATE bookings SET status = 'expired' ...
WHERE status = 'awaiting_payment'  -- proof_uploaded is excluded
  AND expires_at + INTERVAL '60 seconds' < now();
```

---

## Validation Rules

| Rule | Where enforced |
|---|---|
| File MIME is JPEG/PNG/WEBP by magic bytes | Server Action (`file-type` package) |
| File size 1 byte – 10 MB | Server Action (before storage write) |
| Booking is `awaiting_payment` | Conditional UPDATE (0 rows = already changed) |
| Upload within grace window (`expires_at + 60s > now()`) | Server Action time check |
| Uploader is the booking's customer | Server Action Clerk auth check |
| `is_current` consistency | Transaction: set others false, insert true |
| No credential with write access reaches browser | Server Action only (Constitution IV, VI) |
| Signed URL covers only the requested file | `createSignedUrl(specificPath, 900)` |
| Signed URL requires admin role | Server-side Clerk admin check before issuance |

---

## Supabase Storage Bucket Policy

**Bucket**: `payment-proofs`
- Public access: **disabled** (FR-007)
- Anon reads: blocked at bucket level (not just at the app level)
- Anon writes: blocked
- Authenticated (non-service-role) writes: blocked — no INSERT/UPDATE RLS policy on the bucket
- Service-role key: used server-side only for reads and writes (Constitution Principle VI)

No RLS policy exists that grants the anon key or the authenticated role (Clerk JWT) any access
to this bucket. All access goes through Server Actions using the service-role key.
