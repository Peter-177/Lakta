# Tasks: 005 — Cancellation & Refund Policy

**Branch**: `005-cancellation-refund-policy` | **Wave**: 5 (after 002 + 004 + 006)
**Spec**: `specs/005-cancellation-refund-policy/spec.md`
**Key contracts**: `specs/005-cancellation-refund-policy/contracts/server-actions.ts`

---

## Prerequisites

- Migrations 001, 002, 003, 006 applied
- `confirmed_at` column on bookings (from 002)
- `sendNotification()` from feature 006 implemented
- `SUPABASE_SERVICE_ROLE_KEY` env var (server-side only)

---

## Free-Cancellation Window Formula (CRITICAL — Constitution Principle I)

```
free_cancellation_deadline = MIN(confirmed_at + 24h, slot_start_utc − 24h)
```

If `confirmed_at + 24h >= slot_start_utc − 24h` → NO free-cancellation window (deposit is forfeited).

This formula is ALWAYS computed server-side. It is NEVER computed on the client. Test all 4 cases:
1. Normal window: confirmed > 48h before slot
2. No window: confirmed < 48h before slot
3. Exact boundary: `confirmed_at + 24h == slot_start_utc − 24h`
4. Historical edge: DST transition does not affect since formula uses UTC timestamps throughout

---

## Phase 1 — Database Schema

- [X] T501 [P1] [infra] Write migration 005: cancellation columns + refund_records (final schema)
      Files:
        `supabase/migrations/005_cancellation.sql`
      SQL content:
        ```sql
        -- free_cancellation_deadline_utc: set at confirmation time
        ALTER TABLE bookings
          ADD COLUMN free_cancellation_deadline_utc timestamptz;
        -- NULL = no free window (confirmed too close to slot)

        -- Ensure refund_records has the required unique constraint
        -- (may already exist from 002 migration; apply IF NOT EXISTS)
        DO $$
        BEGIN
          IF NOT EXISTS (
            SELECT 1 FROM pg_indexes
            WHERE indexname = 'idx_one_pending_refund_per_booking'
          ) THEN
            CREATE UNIQUE INDEX idx_one_pending_refund_per_booking
              ON refund_records (booking_id)
              WHERE status = 'pending';
          END IF;
        END$$;
        ```
      Depends: T101 (002 migration)
      Acceptance:
        - `free_cancellation_deadline_utc` column exists on bookings (nullable)
        - Unique index on refund_records(booking_id) WHERE pending exists
      Tests: `pnpm run db:migrate`

---

## Phase 2 — US3: Free-Cancellation Deadline Calculation

- [X] T502 [P1] [US3] Implement `computeFreeCancellationDeadline` pure function
      Files:
        `src/lib/booking/cancellation-window.ts`
      Implementation:
        ```typescript
        import { DateTime } from 'luxon';

        /**
         * Returns the free-cancellation deadline (UTC ISO string), or null if no free window.
         * Formula: MIN(confirmedAt + 24h, slotStartUtc - 24h)
         * Returns null if MIN result <= confirmedAt (no window exists).
         *
         * Constitution Principle I: THIS FUNCTION IS THE SINGLE SOURCE OF TRUTH.
         * Never recompute this on the client.
         */
        export function computeFreeCancellationDeadline(
          confirmedAtUtc: string,
          slotStartUtc: string
        ): string | null {
          const confirmed = DateTime.fromISO(confirmedAtUtc, { zone: 'utc' });
          const slotStart = DateTime.fromISO(slotStartUtc, { zone: 'utc' });
          const deadline1 = confirmed.plus({ hours: 24 });
          const deadline2 = slotStart.minus({ hours: 24 });
          const deadline = DateTime.min(deadline1, deadline2);
          // If deadline is at or before confirmedAt, no window exists
          if (deadline <= confirmed) return null;
          return deadline.toISO();
        }
        ```
      Depends: T001 (luxon installed)
      Acceptance:
        - All 4 required test cases pass (see formula above)
        - Returns UTC ISO string, never Cairo time
        - Returns `null` when no free window
      Tests: `tests/unit/booking/cancellation-window.test.ts`

- [X] T503 [P1] [US3] Write unit tests for `computeFreeCancellationDeadline`
      Files:
        `tests/unit/booking/cancellation-window.test.ts`
      Test cases (all required — Constitution Principle V):
        1. Normal window: `confirmed='2026-12-01T10:00:00Z'`, `slot='2026-12-05T10:00:00Z'`
           → deadline = `'2026-12-02T10:00:00Z'` (confirmed + 24h < slot − 24h)
        2. Tight window: `confirmed='2026-12-04T05:00:00Z'`, `slot='2026-12-05T10:00:00Z'`
           → deadline = `'2026-12-04T10:00:00Z'` (slot − 24h < confirmed + 24h)
        3. No window: `confirmed='2026-12-04T11:00:00Z'`, `slot='2026-12-05T10:00:00Z'`
           → `null` (confirmed + 24h > slot − 24h, confirmed + 24h > confirmed → but deadline ≤ now)
           Actually: deadline = MIN(2026-12-05T11:00:00Z, 2026-12-04T10:00:00Z) = 2026-12-04T10:00:00Z < confirmed → null
        4. Exact boundary: `confirmed='2026-12-04T10:00:00Z'`, `slot='2026-12-05T10:00:00Z'`
           → MIN(2026-12-05T10:00:00Z, 2026-12-04T10:00:00Z) = 2026-12-04T10:00:00Z = confirmed → null
        5. Well in advance (>48h): slot 10 days out → confirmed + 24h < slot − 24h → deadline = confirmed + 24h
        6. Result is always a UTC ISO string (Z suffix)
        7. No luxon timezone conversion — formula uses UTC arithmetic only
      Depends: T502
      Acceptance:
        - `pnpm test tests/unit/booking/cancellation-window.test.ts` exits 0
        - All 7 cases pass

- [X] T504 [P1] [US3] Set `free_cancellation_deadline_utc` when admin confirms booking
      Files:
        `src/lib/admin/confirm-booking.ts` — extend T401 (feature 004)
      Additional step in `confirmBooking`:
        After the status UPDATE, compute and store the free-cancellation deadline:
        ```typescript
        const deadline = computeFreeCancellationDeadline(confirmedAt.toISO(), booking.slot_start_utc);
        await supabase.from('bookings').update({ free_cancellation_deadline_utc: deadline }).eq('id', bookingId);
        ```
      Depends: T401, T502
      Acceptance:
        - After confirmation: `free_cancellation_deadline_utc` is set (or null for no-window bookings)
        - Value is UTC ISO string
      Tests: Extend `tests/unit/admin/confirm-booking.test.ts`

---

## Phase 3 — US1: Customer Cancels Within Free Window

- [X] T505 [P1] [US1] Implement `getCancellationPreview` Server Action
      Files:
        `src/lib/booking/get-cancellation-preview.ts`
      Implementation:
        ```typescript
        'use server';
        export async function getCancellationPreview(input: GetCancellationPreviewInput): Promise<GetCancellationPreviewResult>
        ```
        Input: `{ bookingId: string }`
        Steps:
        1. `auth()` — verify booking owner
        2. Load booking; must be `status = 'confirmed'`
        3. If `slot_start_utc < NOW()`: return `{ ok: false, error: 'SESSION_STARTED' }` — cannot cancel after slot begins
        4. Check `free_cancellation_deadline_utc`:
           - If not null AND `NOW() < free_cancellation_deadline_utc`: outcome = `'refundable'`
           - Else: outcome = `'forfeited'`
        5. Return `{ ok: true, outcome, freeCancellationDeadlineUtc, depositEgp: 200 }`
      Depends: T502, T504
      Acceptance:
        - Non-owner returns NOT_AUTHORIZED
        - Non-confirmed booking returns appropriate error
        - Started session returns SESSION_STARTED
        - Preview returns correct outcome (refundable vs forfeited)
      Tests: `tests/unit/booking/get-cancellation-preview.test.ts`

- [X] T506 [P1] [US1] Implement `cancelBooking` Server Action
      **BLOCKED — Constitution Principle I (cancellation logic; must be human-authored)**
      Files:
        `src/lib/booking/cancel-booking.ts`
      Implementation:
        ```typescript
        'use server';
        export async function cancelBooking(input: CancelBookingInput): Promise<CancelBookingResult>
        ```
        Input: `{ bookingId: string, expectedOutcome: 'refundable' | 'forfeited', instapayDestination?: string }`
        Steps:
        1. `auth()` — verify booking owner
        2. Load booking for update (SELECT FOR UPDATE or use optimistic pattern)
        3. Re-compute outcome at cancel time (DO NOT trust `expectedOutcome` from client — recompute server-side)
        4. If recomputed outcome ≠ `expectedOutcome`: return `{ ok: false, error: 'OUTCOME_CHANGED' }`
           - This handles the race where free window expires between preview and confirm
        5. Verify `slot_start_utc > NOW()` (session not started)
        6. For refundable: require `instapayDestination` (non-empty; server validates)
        7. Optimistic UPDATE:
           ```sql
           UPDATE bookings
           SET status = CASE
             WHEN $outcome = 'refundable' THEN 'cancelled_refundable'
             ELSE 'cancelled_forfeited'
           END,
           cancelled_at = NOW(),
           cancelled_by = $userId,
           cancellation_reason = 'customer_request'
           WHERE id = $bookingId AND status = 'confirmed'
           ```
        8. If refundable: INSERT INTO refund_records(booking_id, instapay_destination, amount_egp=200, status='pending')
        9. Insert audit log
        10. `void sendNotification({ type: 'customer_cancelled_refundable' | 'customer_cancelled_forfeited', ... })`
        11. Return `{ ok: true, outcome }`
      Depends: T505, T502
      Acceptance:
        - Non-owner returns NOT_AUTHORIZED
        - `expectedOutcome` mismatch returns OUTCOME_CHANGED (outcome computed server-side, not trusted from client)
        - SESSION_STARTED if slot already begun
        - Refundable cancellation: booking.status = 'cancelled_refundable', refund_record created
        - Forfeited cancellation: booking.status = 'cancelled_forfeited', no refund_record
        - Refundable requires instapayDestination (server validates)
      Tests: `tests/unit/booking/cancel-booking.test.ts`

- [X] T507 [P1] [US1] Write unit tests for `cancelBooking`
      Files:
        `tests/unit/booking/cancel-booking.test.ts`
      Test cases:
        1. Refundable path: free window active → status = 'cancelled_refundable', refund_record inserted
        2. Forfeited path: free window expired → status = 'cancelled_forfeited', no refund_record
        3. OUTCOME_CHANGED: free window expires between getCancellationPreview and cancelBooking
        4. SESSION_STARTED: slot_start_utc < NOW()
        5. Non-owner: returns NOT_AUTHORIZED
        6. Non-confirmed booking: returns appropriate error
        7. Refundable requires instapayDestination
        8. Missing instapayDestination on refundable path: returns error
      Depends: T506
      Acceptance:
        - `pnpm test tests/unit/booking/cancel-booking.test.ts` exits 0
        - All 8 cases pass

---

## Phase 4 — US1/US2: Cancellation UI

- [X] T508 [P1] [US1] Build cancellation preview and confirm page
      Files:
        `src/app/[locale]/booking/[bookingId]/cancel/page.tsx` — Server Component; calls `getCancellationPreview`
        `src/components/booking/cancellation-confirm.tsx` — Client Component; shows outcome + confirm button
      Implementation:
        - If `outcome = 'refundable'`: show free-window deadline in Cairo time, instapayDestination input, "You'll receive a full refund" message
        - If `outcome = 'forfeited'`: show bold warning "Your deposit will NOT be refunded", confirm button
        - On confirm: call `cancelBooking`; on OUTCOME_CHANGED, reload preview and show warning
        - Both messages use i18n keys from `cancellation` namespace (007)
      Depends: T505, T506, (007 i18n), (008 design tokens)
      Acceptance:
        - Correct outcome shown based on current time (not cached)
        - OUTCOME_CHANGED case handled gracefully (page reloads with updated preview)
        - Refundable requires instapay destination before confirm button is active
        - Forfeited shows clear warning before confirmation
      Tests: Manual dev server check

---

## Phase 5 — US4: Admin Refund Management

- [ ] T509 [P2] [US4] Implement `getPendingRefunds` Server Action
      Files:
        `src/lib/admin/get-pending-refunds.ts`
      Implementation:
        Returns all refund_records with status='pending', joined with booking info.
        Admin role required.
      Depends: T506
      Acceptance:
        - Non-admin returns NOT_AUTHORIZED
        - Returns pending refunds sorted by created_at
      Tests: `tests/unit/admin/get-pending-refunds.test.ts`

- [ ] T510 [P2] [US4] Implement `markRefundComplete` Server Action
      Files:
        `src/lib/admin/mark-refund-complete.ts`
      Implementation:
        Input: `{ refundId: string, adminReference: string }` — adminReference is the InstaPay transfer reference
        Steps:
        1. Admin role check (server-side)
        2. Optimistic UPDATE: SET status='completed', completed_at=NOW(), admin_reference=$ref WHERE id=$refundId AND status='pending'
        3. If 0 rows: return ALREADY_COMPLETED
        4. Insert audit log — NOTE: `admin_reference` transfer ID must NOT be stored in audit_logs (Constitution security rule)
        5. Return `{ ok: true }`
      Depends: T509
      Acceptance:
        - Non-admin returns NOT_AUTHORIZED
        - Already-completed refund returns ALREADY_COMPLETED
        - `admin_reference` NOT stored in audit_logs (only in refund_records)
      Tests: `tests/unit/admin/mark-refund-complete.test.ts`

- [ ] T511 [P2] [US4] Build admin refund management page
      Files:
        `src/app/[locale]/admin/refunds/page.tsx` — Server Component; lists pending refunds
        `src/components/admin/refund-action-row.tsx` — row with "Mark Complete" action + reference input
      Depends: T509, T510, (008 design tokens)
      Acceptance:
        - Admin-only page (server-side redirect for non-admin)
        - Each pending refund shows customer name, booking reference (display only), instapay destination, amount
        - "Mark Complete" requires admin_reference input
      Tests: Manual dev server check

---

## Done Criteria for Feature 005

- [ ] `pnpm test tests/unit/booking/cancellation-window.test.ts` exits 0 (all 7 cases)
- [ ] `pnpm test tests/unit/booking/cancel-booking.test.ts` exits 0 (all 8 cases)
- [ ] Free-cancellation deadline computed server-side only, never trusted from client
- [ ] OUTCOME_CHANGED handled: server recomputes outcome on every cancel attempt
- [ ] SESSION_STARTED returns error when slot has already begun
- [ ] Refund records created only for refundable cancellations
- [ ] `admin_reference` transfer ID NOT stored in audit logs
- [ ] `sendNotification` called fire-and-forget on all cancellation paths
- [ ] `pnpm build` exits 0
