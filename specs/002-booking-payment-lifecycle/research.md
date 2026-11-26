# Research: Customer Booking, InstaPay Deposit & Booking Lifecycle

**Branch**: `002-booking-payment-lifecycle` | **Phase**: 0 | **Date**: 2026-11-25

---

## Decision 1 — Booking Reference Code Generation

**Decision**: Generate a short uppercase alphanumeric reference code of format `LK-XXXXXXXX`
(prefix "LK" + hyphen + 6–8 random uppercase base-32 characters, e.g. `LK-A7F3C2`).
Generated server-side at booking creation; stored in `bookings.reference_code`.

**Generation algorithm**:
```typescript
function generateBookingRef(): string {
  // 6 characters from base-32 alphabet (A-Z, 2-7) ≈ 32^6 = ~1 billion combinations
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no ambiguous O/0, I/1
  const ref = Array.from(crypto.getRandomValues(new Uint8Array(6)))
    .map(b => chars[b % chars.length])
    .join('');
  return `LK-${ref}`;
}
```

**Uniqueness**: A DB UNIQUE constraint on `reference_code`. On collision (probability ~1/billion
per booking), retry once. Practically never collides.

**Why not UUID**: UUID is 36 characters — too long for InstaPay transfer descriptions and email
subjects. The spec requires a code that fits in an InstaPay memo and reads clearly.

---

## Decision 2 — Auto-Expiry Mechanism (FR-024, SC-008)

**Decision**: Use **Vercel Cron Jobs** (via `vercel.json` cron config) calling a protected
Next.js Route Handler (`/api/cron/expire-bookings`) every 5 minutes.

```json
// vercel.json
{
  "crons": [{
    "path": "/api/cron/expire-bookings",
    "schedule": "*/5 * * * *"
  }]
}
```

The Route Handler is protected by a secret (`CRON_SECRET` env var in header check). It runs
a Supabase query:
```sql
UPDATE bookings
SET status = 'expired', updated_at = now()
WHERE status = 'awaiting_payment'
  AND expires_at < now()
RETURNING id, studio_id, slot_start_utc;
```

For each expired booking, an audit record is written (actor_type = 'system').

**Why not Supabase `pg_cron`**: pg_cron runs inside Postgres — it can update rows, but cannot
trigger TypeScript audit log writes or Resend email calls. The Route Handler approach keeps
all business logic in one codebase (Constitution Principle IV).

**Why not a client-side timer**: Client-side timers are not authoritative and can't be trusted
per Constitution Principle IV/VI. The countdown display is client-side only for UX; actual
expiry happens server-side.

**Alternatives considered**:
- Supabase `pg_cron` — rejected: cannot call TypeScript side-effects from Postgres easily
- Always-on Node.js worker — rejected: Next.js serverless architecture has no always-on process
- On-demand expiry check on every request — supplement to cron, not a replacement; a slot
  could be held without any requests if cron failed. Use cron as primary + validate on request.

---

## Decision 3 — Admin Action Optimistic Concurrency (FR-023, US4 scenario 6)

**Decision**: Use conditional UPDATE with status precondition check. No pessimistic locks.

```sql
-- Confirm
UPDATE bookings
SET status = 'confirmed',
    confirmed_at = now(),
    confirmed_by = $admin_id,
    updated_at = now()
WHERE id = $booking_id
  AND status = 'proof_uploaded'
RETURNING id;
-- 0 rows → booking was already processed
```

If 0 rows returned, the Server Action returns `{ error: 'ALREADY_PROCESSED' }`. This handles
the two-admins race (US4 scenario 6) locklessly.

**Why not `SELECT FOR UPDATE`**: Advisory locks under connection pooling (PgBouncer) are
fragile. The conditional UPDATE is simpler and sufficient for a low-volume studio dashboard.

---

## Decision 4 — File Content Validation (FR-013)

**Decision**: Use the `file-type` npm package server-side to validate uploaded file magic bytes.

Upload flow:
1. Client sends file to a Server Action (FormData).
2. Server reads the first 4100 bytes and calls `fileTypeFromBuffer()`.
3. If the detected type is not `image/jpeg`, `image/png`, or `image/webp` → reject with
   `INVALID_FILE_TYPE`.
4. If file size > 10 MB → reject with `FILE_TOO_LARGE`.
5. Only then stream to Supabase Storage.

**Why `file-type`**: It reads the actual binary signature (magic bytes), not the client-declared
MIME type or file extension. Satisfies FR-013 ("verified by inspecting file content").

**Security note**: Even after type validation, files are stored in a private bucket (never
executed) and served only via signed URLs. The validation is defense-in-depth.

---

## Decision 5 — 60-Second Grace Period for Uploads (FR-012, US3 scenario 6)

**Decision**: The Server Action checks `expires_at + INTERVAL '60 seconds' > now()` (not just
`expires_at > now()`). The booking must still be in `awaiting_payment` status (not yet expired
by the cron).

```typescript
// In the upload Server Action:
if (booking.status !== 'awaiting_payment') {
  return { error: 'BOOKING_NOT_AWAITING_PAYMENT' };
}
const gracePeriodEnd = new Date(booking.expires_at).getTime() + 60_000;
if (Date.now() > gracePeriodEnd) {
  return { error: 'HOLD_EXPIRED' };
}
```

The cron runs every 5 minutes, so it's possible for `expires_at` to have passed but the row
to still be `awaiting_payment`. The grace period handles this window naturally.

---

## Decision 6 — Countdown Accuracy (FR-008, US6)

**Decision**: The countdown component receives `expiresAtUtc` from the server (via Server
Component props or a server action). The client interpolates using `Date.now()` from initial
render, with no server polling. Accuracy stays within device clock drift (< 1s typical).

For customers who leave the site and return: the page re-fetches `expiresAtUtc` from the server
on mount (Server Component re-render or fresh page load). The client never trusts stored state.

**Server time sync**: The Route Handler that returns booking data includes the current
server `now()` alongside `expires_at`. The client can compute `remainingMs = expiresAt - serverNow`
and then track it with `Date.now()` (not wall clock). This eliminates device clock skew.

---

## Decision 7 — Private Storage and 15-Minute Signed URLs (FR-011, FR-016, FR-017, SC-006)

**Decision**: Upload payment proofs to a private Supabase Storage bucket (`payment-proofs`).
Access only via server-generated signed URLs with a 15-minute expiry (900 seconds).

```typescript
// In a Server Action (admin-only):
const { data, error } = await supabase.storage
  .from('payment-proofs')
  .createSignedUrl(storagePath, 900); // 900 seconds = 15 minutes
```

The service-role key is used server-side only. No storage credentials reach the browser
(Constitution Principles IV, VI).

The `storage_path` column in `payment_proofs` stores the internal Supabase Storage path, never
a public URL.

---

## Decision 8 — Resend Fire-and-Forget (FR-039, SC-013)

**Decision**: Call Resend inside a Server Action using try/catch that never throws to the caller.
Email failures are caught, logged to `notification_logs`, and the booking action returns success.

```typescript
async function sendEmail(payload: EmailPayload): Promise<void> {
  try {
    const result = await resend.emails.send(payload);
    await logNotification({ ...payload, status: 'sent', messageId: result.id });
  } catch (err) {
    await logNotification({ ...payload, status: 'failed', error: String(err) });
    // Never rethrow — booking action must still succeed (FR-039)
  }
}
```

Rate-limited responses (429 from Resend) are caught, logged with status `'rate_limited'`,
and flagged for manual retry (FR-041).

---

## Decision 9 — Studio Payment Details Storage

**Decision**: Store studio InstaPay details (handle, account holder name, mobile number, QR
code image path) in a `studio_settings` table in Supabase, readable server-side. Not in env
vars — the studio should be able to update them without a deployment.

```sql
CREATE TABLE studio_settings (
  id          uuid  PRIMARY KEY DEFAULT gen_random_uuid(),
  studio_id   uuid  NOT NULL REFERENCES studios(id),
  key         text  NOT NULL,
  value       text  NOT NULL,
  UNIQUE (studio_id, key)
);
-- Keys: 'instapay_handle', 'instapay_account_holder', 'instapay_mobile', 'instapay_qr_path'
```

Placeholder values inserted at seed time. The studio supplies real values before launch.

The QR code is a static image stored in Supabase Storage (a public bucket is acceptable since
it is not sensitive). It is served as a signed URL or public URL depending on sensitivity.
Per the spec, the QR code is meant to be scanned and displayed, not sensitive — a public
bucket is fine for the QR image.

---

## Decision 10 — Packages Table Deferred

**Decision**: The `packages` entity mentioned in `doc/002-customer-booking-instapay.md` is NOT
implemented in this feature. FR-009 of the spec explicitly states: "Every booking is a uniform
2-hour session with a 200 EGP deposit; no package or tier selection is offered."

No `packages` table, no `package_id` FK, no `total_price_egp` column. The 200 EGP deposit is
the only payment-related figure. This was explicitly clarified in the spec's Assumptions section.

---

## Decision 11 — Hoarding: One Active Awaiting-Payment Booking per Customer (FR-005)

**Decision**: Enforce via a partial unique index (database-level, Constitution Principle II):

```sql
CREATE UNIQUE INDEX idx_one_active_booking_per_customer
  ON bookings (customer_id)
  WHERE status = 'awaiting_payment';
```

When a customer tries to create a second booking while holding one in `awaiting_payment`,
the INSERT hits this constraint (Postgres error `23505`). Server Action returns
`{ error: 'EXISTING_PENDING_BOOKING', bookingId: ... }` so the UI can redirect them.

**Alternatives considered**: Application-level check (SELECT then INSERT) — rejected: TOCTOU
race, violates Constitution Principle II (DB-level enforcement required for data constraints).

---

## Decision 12 — Audit Log Immutability (FR-025)

**Decision**: Audit log entries have no UPDATE path at the application level. The table has
no `updated_at`, and RLS policies permit INSERT only (never UPDATE or DELETE). The service-role
key bypasses RLS for inserts from Server Actions; direct UPDATE/DELETE is structurally absent
from all code paths.

```sql
ALTER TABLE booking_audit_logs ENABLE ROW LEVEL SECURITY;
-- No SELECT policy for public; admin SELECT via service-role key (bypasses RLS).
-- No UPDATE or DELETE policy at all — these operations are blocked for all roles.
```

---

## Decision 13 — Cancellation Free-Window Calculation (FR-029)

**Decision**: Server-side only calculation. The free deadline is:
```typescript
const freeDeadline = new Date(
  Math.min(
    confirmedAt.getTime() + 24 * 60 * 60 * 1000,  // confirmed_at + 24 hours
    slotStartUtc.getTime() - 24 * 60 * 60 * 1000   // slot_start_utc - 24 hours
  )
);
```

If `slotStartUtc - confirmedAt < 48h`, then `slotStartUtc - 24h < confirmedAt + 24h`, and the
free window may be zero or negative. When `freeDeadline <= confirmedAt`, there is no free window.

This edge case MUST be communicated clearly at confirmation time (FR-032). The free window
calculation MUST be covered by unit tests (Constitution Principle V).

---

## Decision 14 — Cancellation Concurrency (US7 scenario 7)

**Decision**: Same optimistic concurrency pattern as admin actions (Decision 3):
```sql
UPDATE bookings
SET status = $new_status, cancelled_at = now(), ...
WHERE id = $booking_id AND status = 'confirmed'
RETURNING id;
```
0 rows → `{ error: 'BOOKING_ALREADY_PROCESSED' }`.
