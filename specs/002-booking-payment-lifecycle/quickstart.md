# Quickstart Validation Guide: Customer Booking, InstaPay Deposit & Lifecycle

**Branch**: `002-booking-payment-lifecycle` | **Phase**: 1 | **Date**: 2026-11-25

Validation scenarios for the full booking lifecycle. Prerequisites in the same project apply:
run `001` migrations first, then `002` migrations, then seed data.

---

## Prerequisites

```bash
pnpm install
cp .env.example .env.local
# Fill: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, NEXT_PUBLIC_SUPABASE_ANON_KEY,
#       NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY, CLERK_SECRET_KEY,
#       RESEND_API_KEY, RESEND_FROM_EMAIL, ADMIN_EMAIL,
#       CRON_SECRET
supabase start
pnpm run db:migrate    # runs 001 then 002 migrations in order
pnpm run db:seed       # inserts studio, studio_schedules, studio_settings placeholder rows
pnpm run build         # must exit 0
```

---

## Scenario 1 — Reserve a Slot (SC-001, SC-002, FR-001–FR-010)

```bash
# Using the running dev server (pnpm run dev)
```

1. Open `/booking` as a signed-in customer.
2. Select a valid non-Friday slot that is available.
3. Click "Reserve Studio Slot".
4. Expected within 1 second (SC-002): redirected to `/booking/[id]/checkout`.
5. Checkout page shows: session date/time (Cairo time), 200 EGP deposit, studio InstaPay
   handle, account holder name, mobile number, booking reference code (format `LK-XXXXXX`),
   and a live countdown displaying approximately 12:00:00 hours remaining.

**DB verification**:
```sql
SELECT status, deposit_amount_egp, expires_at, created_at,
       (expires_at = created_at + INTERVAL '12 hours') AS expires_check
FROM bookings
WHERE reference_code = 'LK-XXXXXX';
-- Expected: status='awaiting_payment', deposit=200.00, expires_check=true
```

---

## Scenario 2 — Signed-Out Visitor Flow (FR-002, US2)

1. Open `/booking` in an incognito window (signed out).
2. Select a slot and attempt to reserve.
3. Expected: Clerk sign-in modal appears; slot date/time is preserved in URL or session.
4. Complete sign-in.
5. Expected: reservation resumes with the same slot selected; booking is created.

---

## Scenario 3 — Hoarding Prevention (FR-005, Decision 11)

1. As a customer with one `awaiting_payment` booking, try to reserve a second slot.
2. Expected: error message directing customer to their existing booking; no second booking created.

```bash
pnpm run test -- --testPathPattern=hoarding
```

---

## Scenario 4 — Upload Payment Proof (FR-011–FR-018, SC-005–SC-007)

**Valid upload**:
1. On the checkout page for an `awaiting_payment` booking, upload a valid JPEG under 10 MB.
2. Expected: booking status moves to `proof_uploaded`; page shows "Awaiting Confirmation";
   countdown no longer counts down.

**Invalid uploads** (each should be rejected with a localized message):
- A PDF file renamed as `.jpg` → `INVALID_FILE_TYPE`
- A `.txt` file → `INVALID_FILE_TYPE`
- A valid JPEG > 10 MB → `FILE_TOO_LARGE`

**Expired booking upload**:
1. Set `expires_at` to 2 minutes ago in DB (simulate expiry + > 60s grace).
2. Try to upload.
3. Expected: `HOLD_EXPIRED` error; booking stays `awaiting_payment` (cron hasn't run yet).

**Receipt not publicly accessible** (SC-006):
1. After upload, note the `storage_path` from `payment_proofs` table.
2. Attempt to access `<SUPABASE_URL>/storage/v1/object/public/payment-proofs/<storage_path>`.
3. Expected: 400 or 404 — private bucket, no public access.

---

## Scenario 5 — Admin Confirm and Reject (FR-019–FR-023, SC-009–SC-010)

**Setup**: Sign in as an admin user (Clerk metadata: `{ role: 'admin' }`).

**Confirm flow**:
1. Open `/admin/bookings` → find a `proof_uploaded` booking.
2. Click "View Receipt" → receipt loads in the admin modal (pannable/zoomable per spec 008).
3. Click "Confirm".
4. Expected: booking status = `confirmed`; `confirmed_at` and `confirmed_by` set; audit log entry created; customer email attempted.
5. Click "Confirm" again (simulate double-submit).
6. Expected: "Booking was already processed by another administrator" — no data change.

**Reject flow**:
1. Open a `proof_uploaded` booking; click "Reject"; enter a reason.
2. Expected: booking returns to `awaiting_payment` with `rejection_count` incremented;
   new `expires_at = now + 12 hours`; customer email attempted.

**Non-admin access** (SC-009):
1. As a regular customer, POST directly to the confirm Server Action with a valid booking ID.
2. Expected: `NOT_AUTHORIZED` — no status change, no audit record for a successful confirm.

---

## Scenario 6 — Receipt Signed URL Expires After 15 Minutes (SC-006, FR-017)

1. Admin opens a `proof_uploaded` booking; click "View Receipt".
2. Copy the signed URL from the network request.
3. Wait 15 minutes (or mock `createSignedUrl` with a 1-second TTL in test).
4. Attempt to access the URL again.
5. Expected: 400 or 403 — URL no longer valid.

---

## Scenario 7 — Automatic Expiry (FR-024, SC-007–SC-008)

```bash
pnpm run test -- --testPathPattern=auto-expiry
```

1. Create an `awaiting_payment` booking with `expires_at = now - 10 minutes`.
2. Create a `proof_uploaded` booking with `expires_at = now - 10 minutes` (simulating old hold).
3. Call the cron endpoint directly:
   ```bash
   curl -H "x-cron-secret: $CRON_SECRET" /api/cron/expire-bookings
   ```
4. Expected:
   - Booking 1: status = `expired`; slot released; audit entry with `actor_type='system'`.
   - Booking 2: status still `proof_uploaded` — NOT expired (FR-015, SC-007).

---

## Scenario 8 — Countdown Device-Independence (US6, FR-008, SC-001)

1. Create a booking; note `expires_at` and `server_now` from the response.
2. Open the checkout page; note the displayed remaining time.
3. Change the device system clock by +3 hours.
4. Refresh the page.
5. Expected: remaining time calculated from `expires_at − serverNow` matches the original
   remaining time minus elapsed real time. Device clock skew has no effect.

---

## Scenario 9 — Cancellation: Refundable vs Forfeited (FR-028–FR-035, SC-011)

```bash
pnpm run test -- --testPathPattern=cancellation-window
```

**Refundable path**:
1. Confirm a booking whose slot starts > 48 hours from now.
2. Cancel immediately after confirmation.
3. Expected: status = `cancelled_refundable`; slot available; refund record created with 200 EGP.

**Forfeited path**:
1. Confirm a booking whose slot starts in 20 hours.
2. Cancel.
3. Expected: "No free cancellation window" shown; if confirmed, status = `cancelled_forfeited`;
   no refund record.

**Boundary second**:
1. Cancel exactly at `freeDeadlineUtc`.
2. Expected: `cancelled_refundable` (FR-029: "at or before the deadline").

**After session start**:
1. Attempt to cancel a confirmed booking whose `slot_start_utc` is in the past.
2. Expected: `SESSION_STARTED` error; booking unchanged.

---

## Scenario 10 — Email Notifications Never Block (FR-039, SC-013)

```bash
pnpm run test -- --testPathPattern=email-fire-and-forget
```

**Mock Resend to throw**:
1. In tests, inject a Resend mock that always throws a network error.
2. Upload proof, confirm booking, cancel booking.
3. Expected: all actions complete successfully; `notification_logs` entries with `status='failed'`.

**Real send check** (dev with Resend sandbox):
1. Upload proof → admin email sent within 3 seconds (SC-013).
2. Confirm → customer email sent; language = customer's chosen locale.

---

## Scenario 11 — Arabic RTL and Cairo Time Display (FR-043–FR-049, SC-014)

1. Set language to Arabic.
2. Navigate through booking, checkout and confirmation pages.
3. Expected: all text in Arabic, RTL layout, AM/PM shown as "ص"/"م".
4. Set device timezone to "America/New_York".
5. Open a booking at 12:00 UTC on 5 December.
6. Expected: displays "2:00 م (توقيت القاهرة)" — Cairo time, not New York time.

---

## Scenario 12 — Admin Dashboard Filters and Metrics (FR-026, SC-017)

1. Open `/admin`.
2. Expected: metric cards show correct counts; loads < 1 second.
3. Select "Pending Review" filter → only `proof_uploaded` bookings, oldest first.
4. Select a date range → only bookings with sessions in that range appear.

---

## Done When

- [ ] Scenarios 1–12 pass
- [ ] All unit/integration tests pass (`pnpm run test`)
- [ ] Build exits 0 (`pnpm run build`)
- [ ] Audit logs exist for every status transition tested
- [ ] No booking action fails due to email error (Scenario 10)
- [ ] No receipt accessible via public URL (Scenario 4, step on private bucket)
