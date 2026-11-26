# Quickstart Validation Guide: Cancellation Policy & Manual Refund Engine

**Branch**: `005-cancellation-refund-policy` | **Phase**: 1 | **Date**: 2026-11-25

Builds on `001`–`004` migrations. Run those first, then the `005` migration.

---

## Prerequisites

```bash
pnpm install
# .env.local: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, NEXT_PUBLIC_SUPABASE_ANON_KEY,
#             NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY, CLERK_SECRET_KEY,
#             RESEND_API_KEY, RESEND_FROM_EMAIL
supabase start
pnpm run db:migrate    # 001 through 005 migrations
pnpm run db:seed
pnpm run build         # must exit 0
pnpm run dev
```

---

## Scenario 1 — Refundable Cancellation (US1 scenario 2, FR-003–FR-005, FR-013–FR-014)

**Setup**: Booking confirmed 2 hours ago; session 72 hours away.

1. As the booking's customer, call `getCancellationPreview({ bookingId })`.
   Expected: `{ ok: true, currentOutcome: 'refundable', hasFreeWindow: true }`.
   `freeDeadlineUtc` = `confirmed_at + 24h`.

2. Call `cancelBooking({ bookingId, acceptedOutcome: 'refundable', instapayDestination: '01012345678' })`.
   Expected: `{ ok: true, finalOutcome: 'refundable' }`.

**DB verification**:
```sql
SELECT status, cancelled_at, free_cancellation_deadline_utc FROM bookings WHERE id = $id;
-- Expected: status='cancelled_refundable', cancelled_at IS NOT NULL

SELECT status, customer_instapay_destination, amount_egp FROM refund_records
WHERE booking_id = $id;
-- Expected: status='pending', customer_instapay_destination='01012345678', amount_egp=200.00
```

**Slot released** (FR-012):
```sql
-- Run getAvailability for that slot date — slot must appear as available
pnpm run test -- --testPathPattern=slot-released-on-cancel
```

---

## Scenario 2 — Forfeited Cancellation (US2 scenario 2, FR-004)

**Setup**: Booking confirmed 48 hours ago; session 12 hours away.

1. Call `getCancellationPreview({ bookingId })`.
   Expected: `currentOutcome: 'forfeited'`, `hasFreeWindow: true` (window existed but has passed).

2. Call `cancelBooking({ bookingId, acceptedOutcome: 'forfeited' })`.
   Expected: `{ ok: true, finalOutcome: 'forfeited' }`.

**No refund created** (FR-013, SC-003):
```sql
SELECT COUNT(*) FROM refund_records WHERE booking_id = $id;
-- Expected: 0
```

---

## Scenario 3 — Deadline Formula Verification (US3, SC-001)

```bash
pnpm run test -- --testPathPattern=cancellation-deadline-formula
```

| confirmed_at (UTC) | slot_start_utc | Expected deadline | hasFreeWindow |
|---|---|---|---|
| Dec 1 10:00 | Dec 6 10:00 | Dec 2 10:00 | true |
| Dec 1 10:00 | Dec 2 16:00 | Dec 1 16:00 | true |
| Dec 1 10:00 | Dec 3 10:00 | Dec 2 10:00 | true |
| Dec 1 10:00 | Dec 2 08:00 | Dec 1 08:00 | false (before confirmed_at) |

Also test: at exactly the deadline second (`currentUtc === freeDeadlineUtc`) → `refundable`.
One millisecond after the deadline → `forfeited`.

---

## Scenario 4 — Stale-Outcome Guard (US2 scenario 4, FR-007, SC-006)

```bash
pnpm run test -- --testPathPattern=cancellation-outcome-changed
```

1. Call `getCancellationPreview` while `currentOutcome = 'refundable'`.
2. Fast-forward clock past the deadline (mock `DateTime.now()`).
3. Call `cancelBooking({ acceptedOutcome: 'refundable', ... })`.
4. Expected: `{ ok: false, error: 'OUTCOME_CHANGED', actualOutcome: 'forfeited' }`.
5. Booking is still `confirmed`; no refund row created.
6. Customer sees forfeiture warning and must confirm again with `acceptedOutcome: 'forfeited'`.

---

## Scenario 5 — Zero Free Window (Edge Cases, US3 scenario 3)

**Setup**: Booking confirmed at Wed 10:30, session Thu 08:00 (22 hours away).

1. Call `getCancellationPreview`.
   Expected: `hasFreeWindow: false`, `currentOutcome: 'forfeited'`.

2. Call `cancelBooking({ acceptedOutcome: 'forfeited' })`.
   Expected: `{ ok: true, finalOutcome: 'forfeited' }`. No refund row.

```bash
pnpm run test -- --testPathPattern=zero-free-window
```

---

## Scenario 6 — Session Already Started (FR-001, Edge Cases)

```bash
pnpm run test -- --testPathPattern=cancellation-after-session-start
```

**Setup**: Booking with `slot_start_utc` 1 minute ago.

1. Call `getCancellationPreview`.
   Expected: `{ ok: false, error: 'SESSION_ALREADY_STARTED' }`.

2. Call `cancelBooking(...)`.
   Expected: `{ ok: false, error: 'SESSION_ALREADY_STARTED' }`.

Booking remains `confirmed`. No audit log, no status change.

---

## Scenario 7 — Invalid InstaPay Destination (FR-008, US1 scenario 3)

```bash
pnpm run test -- --testPathPattern=instapay-validation
```

| Input | Expected |
|---|---|
| `'01012345678'` | Valid (010 + 8 digits) |
| `'01512345678'` | Valid (015 + 8 digits) |
| `'my_handle'` | Valid (handle, 9 chars) |
| `'ab'` | `INVALID_INSTAPAY_DESTINATION` (handle < 3 chars) |
| `'this handle has spaces'` | `INVALID_INSTAPAY_DESTINATION` |
| `'09012345678'` | `INVALID_INSTAPAY_DESTINATION` (invalid prefix) |
| `'0101234567'` | `INVALID_INSTAPAY_DESTINATION` (010 + 7 digits) |
| `''` | `INSTAPAY_DESTINATION_REQUIRED` (refundable, blank) |

---

## Scenario 8 — Concurrent Cancellation (FR-014, Edge Cases, SC-005)

```bash
pnpm run test -- --testPathPattern=cancellation-concurrency
```

1. Send two simultaneous `cancelBooking` calls for the same booking.
2. Expected: exactly one returns `{ ok: true }`. The other returns `CONFLICT`.
3. `refund_records`: at most one row with `booking_id` = that booking.
4. `booking_audit_logs`: exactly one cancellation entry.

---

## Scenario 9 — Admin Processes a Refund (US4, FR-017–FR-019, SC-005)

1. Create a `cancelled_refundable` booking with a pending refund record.
2. As admin, call `getPendingRefunds()`.
   Expected: the refund appears with correct customer name, phone, destination, amount, booking ref.

3. Call `markRefundComplete({ refundRecordId, instapayReference: 'TXN123ABC' })`.
   Expected: `{ ok: true }`.

**DB verification**:
```sql
SELECT status, instapay_reference, refunded_by_admin_id, refunded_at
FROM refund_records WHERE id = $refund_id;
-- Expected: status='completed', instapay_reference='TXN123ABC', refunded_at IS NOT NULL
```

**Leaves pending list**: Call `getPendingRefunds()` again — refund no longer appears.

**Blank reference refused** (US4 scenario 3):
```bash
pnpm run test -- --testPathPattern=refund-blank-reference
# markRefundComplete with '' → REFERENCE_REQUIRED; still pending
```

**Double-completion refused** (SC-005):
```bash
pnpm run test -- --testPathPattern=refund-already-completed
# Second markRefundComplete → ALREADY_COMPLETED; original record unchanged
```

---

## Scenario 10 — Non-Admin Refund Access Refused (FR-019, US4 scenario 6, SC-001)

```bash
pnpm run test -- --testPathPattern=refund-auth
```

| Caller | Action | Expected |
|---|---|---|
| Signed-out visitor | `getPendingRefunds` | `NOT_AUTHENTICATED` |
| Customer (not admin) | `getPendingRefunds` | `NOT_AUTHORIZED` |
| Customer (not admin) | `markRefundComplete` | `NOT_AUTHORIZED` |

0 refund records exposed, 0 status changes.

---

## Scenario 11 — Email Fire-and-Forget (FR-015, Edge Cases)

**Refundable email**:
1. Cancel refundably.
2. Expected: `notification_logs` row with `type='booking_cancelled_refundable'`, `status='sent'`.

**Forfeited email**:
1. Cancel outside free window.
2. Expected: `notification_logs` row with `type='booking_cancelled_forfeited'`, `status='sent'`.

**Email failure**:
1. Inject Resend mock that throws.
2. Cancel either way.
3. Expected: `{ ok: true }` — booking cancelled; `notification_logs` row `status='failed'`.

```bash
pnpm run test -- --testPathPattern=cancellation-email
```

---

## Done When

- [ ] Scenarios 1–11 pass
- [ ] `pnpm run test` exits 0 for all 005-related test files
- [ ] `pnpm run build` exits 0
- [ ] 100% of deadline formula unit tests pass for all table rows in Scenario 3 (SC-001)
- [ ] 100% of refundable cancellations have exactly one `refund_records` row (SC-003)
- [ ] 0 forfeited cancellations without customer accepting forfeiture warning (SC-006)
- [ ] 0 automated refund or payment transfers attempted (SC-004)
