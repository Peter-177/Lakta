# Quickstart Validation Guide: Admin Verification Dashboard & Booking Lifecycle

**Branch**: `004-admin-dashboard-review` | **Phase**: 1 | **Date**: 2026-11-25

Builds on `001`, `002`, `003` migrations. Run those first, plus the `004` migration.

---

## Prerequisites

```bash
pnpm install
# .env.local: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, NEXT_PUBLIC_SUPABASE_ANON_KEY,
#             NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY, CLERK_SECRET_KEY,
#             RESEND_API_KEY, RESEND_FROM_EMAIL, CRON_SECRET
supabase start
pnpm run db:migrate    # 001 + 002 + 003 + 004 migrations
pnpm run db:seed       # creates test admin + customer accounts and bookings
pnpm run build         # must exit 0
pnpm run dev
```

---

## Scenario 1 — Admin Confirms a Booking (US1 scenario 2, FR-005, FR-017–FR-018)

1. Create a booking in `proof_uploaded` with a known `current_proof_id`.
2. As an admin, call `confirmBooking({ bookingId, currentProofId })`.
3. Expected: `{ ok: true }`.

**DB verification**:
```sql
SELECT status, confirmed_at, confirmed_by FROM bookings WHERE id = $booking_id;
-- Expected: status='confirmed', confirmed_at IS NOT NULL, confirmed_by = admin's Clerk ID

SELECT actor_type, actor_id, from_status, to_status FROM booking_audit_logs
WHERE booking_id = $booking_id ORDER BY created_at DESC LIMIT 1;
-- Expected: actor_type='admin', from_status='proof_uploaded', to_status='confirmed'
```

**Booking leaves the queue** (FR-003):
```bash
# GET /api/admin/queue → list must not contain this booking
```

---

## Scenario 2 — Admin Rejects a Booking (US2 scenario 1, FR-006–FR-007)

1. Create a booking in `proof_uploaded` with session at least 12 hours in the future.
2. As an admin, call `rejectBooking({ bookingId, currentProofId, reason: "Amount does not match 200 EGP" })`.
3. Expected: `{ ok: true }`.

**DB verification**:
```sql
SELECT status, expires_at, last_rejection_reason, rejection_count, current_proof_id
FROM bookings WHERE id = $booking_id;
-- Expected: status='awaiting_payment', expires_at ≈ now()+12h,
--           last_rejection_reason='Amount does not match 200 EGP',
--           rejection_count=1, current_proof_id IS NULL

SELECT from_status, to_status, reason FROM booking_audit_logs
WHERE booking_id = $booking_id ORDER BY created_at DESC LIMIT 1;
-- Expected: from_status='proof_uploaded', to_status='awaiting_payment', reason='Amount...'
```

**Earlier proof preserved** (FR-007):
```sql
SELECT id, is_current FROM payment_proofs WHERE booking_id = $booking_id;
-- Expected: row exists with is_current=false (kept as history); no row is deleted
```

**Slot still held** (US2 scenario 4):
```bash
pnpm run test -- --testPathPattern=slot-held-after-rejection
# That slot must not appear as available
```

---

## Scenario 3 — Blank Reason Refused (US2 scenario 2, Decision 3)

```bash
pnpm run test -- --testPathPattern=reject-blank-reason
```

| Reason value | Expected result |
|---|---|
| `""` | `REASON_REQUIRED` — booking unchanged |
| `"   "` | `REASON_REQUIRED` — booking unchanged |
| `"ok"` | Accepted (proceed normally) |

---

## Scenario 4 — Reject Blocked After Session Start (FR-007, Decision 2)

```bash
pnpm run test -- --testPathPattern=reject-after-session-start
```

1. Create a `proof_uploaded` booking with `slot_start_utc` = 1 minute ago.
2. Call `rejectBooking(...)`.
3. Expected: `SESSION_ALREADY_STARTED` — booking remains `proof_uploaded`.
4. Call `confirmBooking(...)` on the same booking.
5. Expected: `{ ok: true }` — confirm is still permitted.

---

## Scenario 5 — Stale-Screen Concurrency Guard (FR-008, Edge Cases, SC-005)

```bash
pnpm run test -- --testPathPattern=confirm-stale-proof
```

1. Create a `proof_uploaded` booking with `current_proof_id = proof_A`.
2. Admin A calls `confirmBooking({ bookingId, currentProofId: proof_A })` → `{ ok: true }`.
3. Admin B (also with `proof_A`) calls `confirmBooking({ bookingId, currentProofId: proof_A })`.
4. Expected: `CONFLICT` — booking already `confirmed`; no second audit log entry created.

**Two admins simultaneously**:
```bash
pnpm run test -- --testPathPattern=simultaneous-admin-actions
```
Exact one of two concurrent `confirmBooking` calls succeeds; the other returns `CONFLICT`.
Exactly one `booking_audit_logs` row for this transition.

---

## Scenario 6 — Non-Admin Cannot Confirm or Reject (FR-001–FR-002, US4, SC-001)

```bash
pnpm run test -- --testPathPattern=admin-auth-enforcement
```

| Caller | Action | Expected |
|---|---|---|
| Signed-out visitor | `confirmBooking` | `NOT_AUTHENTICATED` |
| Signed-out visitor | `rejectBooking` | `NOT_AUTHENTICATED` |
| Customer (no admin role) | `confirmBooking` | `NOT_AUTHORIZED` |
| Customer (no admin role) | `rejectBooking` | `NOT_AUTHORIZED` |
| Admin whose role was revoked | `confirmBooking` | `NOT_AUTHORIZED` (Clerk check at call time) |

Verify 0 bookings changed, 0 audit logs written for all failing calls.

---

## Scenario 7 — Auto-Expiry (US3, FR-013–FR-016, SC-002)

**Happy path**:
1. Create three `awaiting_payment` bookings: expired (1 min past deadline), borderline (within 60s grace), active (12h remaining).
2. Run cron:
   ```bash
   curl -H "x-cron-secret: $CRON_SECRET" http://localhost:3000/api/cron/expire-bookings
   ```
3. Expected:
   - Expired booking → `expired`; audit log: `actor_type='system_cron'`.
   - Borderline booking (within 60s grace) → unchanged.
   - Active booking → unchanged.

**US3 scenario 3 — statuses not touched**:
```bash
pnpm run test -- --testPathPattern=expiry-excluded-statuses
```
- `proof_uploaded`, `confirmed`, `cancelled_refundable`, `cancelled_forfeited`, already `expired`: none change.

**US3 scenario 4 — failure on one doesn't stop others**:
```bash
pnpm run test -- --testPathPattern=expiry-partial-failure
```
Inject a DB error for one booking; remaining bookings still expire.

**Idempotency** (FR-016):
Run the cron twice on the same batch. Expected: no duplicated `expired` rows or audit entries.

---

## Scenario 8 — Dashboard Queue Order and Filters (US5, FR-003, FR-020–FR-021)

```bash
pnpm run test -- --testPathPattern=dashboard-filters
```

1. Seed: 2 `proof_uploaded` (A uploaded 10min ago, B uploaded 2min ago), 1 `confirmed`, 1 `expired`.
2. Call `getAdminBookingQueue()`.
   Expected: A before B (oldest-first), confirmed and expired not included.
3. Call `getAdminBookings({ statusFilter: 'pending_review' })`.
   Expected: same 2 bookings, oldest-first.
4. Call `getAdminBookings({ statusFilter: 'confirmed' })`.
   Expected: 1 booking.
5. Call `getAdminBookings({ statusFilter: null })`.
   Expected: all 4 bookings.
6. Call `getAdminBookings({ statusFilter: null, dateFrom: 'YYYY-MM-DD', dateTo: 'YYYY-MM-DD' })`.
   Expected: only bookings with `operating_day_date` in range, inclusive of both end dates.
7. Apply a filter that matches nothing.
   Expected: `{ ok: true, bookings: [], total: 0 }`.

---

## Scenario 9 — Dashboard Metric Cards (US5 scenario 4, FR-022, SC-008)

```bash
pnpm run test -- --testPathPattern=dashboard-stats
```

Seed a known mix of bookings across different weeks, statuses and operating days. Call
`getDashboardStats()`. Verify:

| Card | Expected rule |
|---|---|
| `confirmedThisWeek` | Counts `confirmed` bookings with `operating_day_date` in [Saturday, Friday) of the current Cairo week |
| `pendingProofs` | Counts all `proof_uploaded` bookings globally |
| `todaysSessions` | Counts `confirmed` bookings with `operating_day_date` = today in Cairo |

**Overnight session** (SC-008): A session starting at 23:00 Cairo on Saturday counts toward
Saturday's operating day, not Sunday.

---

## Scenario 10 — Email Fire-and-Forget (FR-011–FR-012, SC-007)

**Confirmation email sent**:
1. Confirm a booking.
2. Expected: `notification_logs` row with `type='booking_confirmed'`, `status='sent'`.
3. Email subject: `Your Lakta Media booking is confirmed — #LK-XXXXXX`.

**Rejection email sent**:
1. Reject a booking with reason "Blurry receipt".
2. Expected: `notification_logs` row with `type='booking_rejected'`, `status='sent'`.
3. Email must contain the reason "Blurry receipt" verbatim.

**Email failure does not block action** (SC-007):
1. Inject Resend mock that always throws.
2. Confirm a booking.
3. Expected: `{ ok: true }`; booking `confirmed`; `notification_logs` row `status='failed'`.

```bash
pnpm run test -- --testPathPattern=admin-email
```

---

## Done When

- [ ] Scenarios 1–10 pass
- [ ] `pnpm run test` exits 0 for all 004-related test files
- [ ] `pnpm run build` exits 0
- [ ] 100% of admin actions checked server-side (SC-001)
- [ ] 100% of `proof_uploaded → confirmed/awaiting_payment` transitions have exactly one audit log row (SC-004)
- [ ] Dashboard card counts correct for known seed data (SC-008)
- [ ] No `confirmed` or `rejected` booking missing its `notification_logs` attempt row (SC-007)
