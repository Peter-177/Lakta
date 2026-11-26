# Tasks: 004 — Admin Dashboard & Booking Review

**Branch**: `004-admin-dashboard-review` | **Wave**: 5 (after 002 + 003 + 006)
**Spec**: `specs/004-admin-dashboard-review/spec.md`
**Key contracts**: `specs/004-admin-dashboard-review/contracts/server-actions.ts`

---

## Prerequisites

- Migrations 001, 002, 003, 006 applied
- `sendNotification()` from feature 006 implemented (feature 003+004+005 call it)
- Clerk admin role set: `sessionClaims?.metadata?.role === 'admin'`
- `SUPABASE_SERVICE_ROLE_KEY` env var (server-side only)
- `CRON_SECRET` env var (server-side only)

---

## Security Rule (applies to every task in this feature)

Every Server Action and Route Handler that performs an admin action MUST:
1. Call `auth()` from Clerk
2. Verify `sessionClaims?.metadata?.role === 'admin'`
3. Return `NOT_AUTHORIZED` if check fails
UI-level hiding (not showing buttons) is supplementary only — the server check is mandatory.

---

## Phase 1 — US1: Admin Confirms a Booking

- [X] T401 [P1] [US1] Implement `confirmBooking` Server Action
      **BLOCKED — Constitution Principle I (booking status mutation; must be human-authored)**
      Files:
        `src/lib/admin/confirm-booking.ts`
      Implementation:
        ```typescript
        'use server';
        import { auth } from '@clerk/nextjs/server';
        import { createSupabaseServerClient } from '@/lib/supabase/server';

        export async function confirmBooking(input: ConfirmBookingInput): Promise<ConfirmBookingResult>
        ```
        Input: `{ bookingId: string, expectedProofId: string }` — optimistic concurrency guard
        Steps:
        1. `auth()` — verify admin role; return NOT_AUTHORIZED if not admin
        2. Use optimistic concurrency UPDATE:
           ```sql
           UPDATE bookings
           SET status = 'confirmed',
               confirmed_at = NOW(),
               confirmed_by = $adminUserId
           WHERE id = $bookingId
             AND status = 'proof_uploaded'
             AND current_proof_id = $expectedProofId   -- guard: proof hasn't changed
           RETURNING *
           ```
        3. If 0 rows updated: query current booking status
           - If status = 'confirmed': return `{ ok: false, error: 'ALREADY_DECIDED' }`
           - If status != 'proof_uploaded': return `{ ok: false, error: 'STALE_STATE' }`
        4. Insert audit log: action='confirmed', actor_type='admin', actor_id=adminUserId
        5. `void sendNotification({ type: 'customer_confirmed', bookingId, ... })` — fire and forget
        6. Return `{ ok: true }`
      Depends: T101 (002 migration), T303 (current_proof_id column from 003)
      Acceptance:
        - Non-admin returns NOT_AUTHORIZED (server-side, not just UI)
        - Concurrent admin clicks: second click returns ALREADY_DECIDED (not a DB error)
        - `confirmed_at` and `confirmed_by` populated
        - Audit log inserted
        - `sendNotification` called fire-and-forget (not awaited)
      Tests: `tests/unit/admin/confirm-booking.test.ts`

- [X] T402 [P1] [US2] Implement `rejectBooking` Server Action
      **BLOCKED — Constitution Principle I (booking status mutation; must be human-authored)**
      Files:
        `src/lib/admin/reject-booking.ts`
      Implementation:
        Input: `{ bookingId: string, expectedProofId: string, reason: string }`
        Steps:
        1. `auth()` — verify admin role
        2. Validate `reason` is non-empty string (server-side; UI also validates)
        3. Optimistic UPDATE:
           ```sql
           UPDATE bookings
           SET status = 'awaiting_payment',      -- back to awaiting so customer can re-upload
               last_rejection_reason = $reason,
               last_rejection_at = NOW(),
               rejection_count = rejection_count + 1,
               expires_at = NOW() + INTERVAL '30 minutes'  -- new 30-min window to re-upload
           WHERE id = $bookingId
             AND status = 'proof_uploaded'
             AND current_proof_id = $expectedProofId
           RETURNING *
           ```
        4. If 0 rows updated: return STALE_STATE or ALREADY_DECIDED
        5. Insert audit log: action='rejected', metadata = { reason } (but NOT reference_code)
        6. `void sendNotification({ type: 'customer_rejected', ..., rejectionReason: reason, reuploadDeadlineUtc: newExpiresAt })`
        7. Return `{ ok: true }`
      Depends: T401
      Acceptance:
        - Non-admin returns NOT_AUTHORIZED
        - Empty reason returns REASON_REQUIRED
        - After rejection: booking.status = 'awaiting_payment', rejection_count incremented, new expires_at set
        - Customer can re-upload proof after rejection
        - Concurrent reject+confirm: whichever lands first wins; second returns STALE_STATE
      Tests: `tests/unit/admin/reject-booking.test.ts`

---

## Phase 2 — US1/US4: Admin Review Queue

- [X] T403 [P1] [US1] Implement `getAdminBookingQueue` Server Action
      Files:
        `src/lib/admin/get-admin-booking-queue.ts`
      Implementation:
        Input: none (admin sees all)
        Query:
        ```sql
        SELECT b.*, p.id as proof_id, p.uploaded_at, p.file_name, p.mime_type
        FROM bookings b
        JOIN payment_proofs p ON p.id = b.current_proof_id
        WHERE b.status = 'proof_uploaded'
        ORDER BY b.slot_start_utc ASC
        ```
        - Requires admin role check
        - Returns `GetAdminBookingQueueResult` from contracts
      Depends: T401
      Acceptance:
        - Non-admin returns NOT_AUTHORIZED
        - Only proof_uploaded bookings returned
        - Sorted by slot time (earliest first)
      Tests: `tests/unit/admin/get-admin-booking-queue.test.ts`

- [X] T404 [P1] [US1] Implement `getAdminBookingDetail` Server Action
      Files:
        `src/lib/admin/get-admin-booking-detail.ts`
      Implementation:
        Input: `{ bookingId: string }`
        Returns full booking with all payment_proofs (history), audit_log, and calls `getProofSignedUrl` for current proof.
        - Admin role check required
        - Signed URL returned inline (15-min expiry)
      Depends: T307 (getProofSignedUrl from 003), T403
      Acceptance:
        - Non-admin returns NOT_AUTHORIZED
        - Returns signed URL for current proof (15-min)
        - Full proof history shown (all proofs for booking, ordered by uploaded_at)
      Tests: `tests/unit/admin/get-admin-booking-detail.test.ts`

- [X] T405 [P1] [US1] Build admin review queue page
      Files:
        `src/app/[locale]/admin/page.tsx` — Server Component; lists bookings awaiting review
        `src/app/[locale]/admin/booking/[bookingId]/page.tsx` — booking detail + confirm/reject actions
        `src/components/admin/admin-review-card.tsx` — Card showing proof image (signed URL) + action buttons
        `src/components/admin/admin-action-buttons.tsx` — Confirm / Reject buttons; calls Server Actions
      Implementation:
        - Queue page: call `getAdminBookingQueue`; render list of `<AdminReviewCard>` components
        - Detail page: call `getAdminBookingDetail`; render proof viewer (AdminActionModal from 008) + actions
        - Confirm/reject use `AdminActionModal` from 008 for rejection-reason dialog
        - After action: revalidate path with `revalidatePath('/[locale]/admin')`
        - Server-side auth check on page load (redirect to home if not admin)
      Depends: T403, T404, T401, T402, (008 AdminActionModal)
      Acceptance:
        - Non-admin user is redirected, not just shown empty page
        - Admin can view proof image via AdminActionModal (pannable, zoomable)
        - Confirm and reject buttons trigger Server Actions
        - After confirm/reject: page refreshes to show updated queue
        - Rejection requires a reason (server validates; UI also prompts)
      Tests: Manual dev server check

---

## Phase 3 — US3: Auto-Expiry Cron (enhanced)

- [ ] T406 [P1] [US3] Enhance expire-bookings cron to also handle `proof_uploaded` stale bookings
      Files:
        `src/app/api/cron/expire-bookings/route.ts` — extend from T105 (feature 002)
      Additional logic:
        - `proof_uploaded` bookings: do NOT auto-expire based on `expires_at` (admin reviews at their pace)
        - However, if `expires_at < NOW() - 60s` AND status is still `awaiting_payment`: expire (this is already in T105)
        - New case: flag `proof_uploaded` bookings older than 7 days for admin follow-up (optional; log warning, don't auto-expire)
      Depends: T105
      Acceptance:
        - `proof_uploaded` bookings are NOT auto-expired
        - `awaiting_payment` past `expires_at` (+ 60s grace) ARE expired
      Tests: Extend `tests/unit/booking/expire-bookings.test.ts`

---

## Phase 4 — US4/US5: Dashboard Stats

- [X] T407 [P2] [US4] Implement `getDashboardStats` Server Action
      Files:
        `src/lib/admin/get-dashboard-stats.ts`
      Implementation:
        Returns `GetDashboardStatsResult`: counts of bookings in each status for today, this week, all time.
        ```sql
        SELECT status, COUNT(*) as count
        FROM bookings
        GROUP BY status
        ```
        - Admin role required
      Depends: T401
      Acceptance:
        - Non-admin returns NOT_AUTHORIZED
        - Returns counts for all 6 booking statuses
      Tests: `tests/unit/admin/get-dashboard-stats.test.ts`

- [X] T408 [P2] [US5] Build admin dashboard overview page with filters
      Files:
        `src/app/[locale]/admin/dashboard/page.tsx` — Server Component; shows metric cards + filterable bookings list
        `src/lib/admin/get-admin-bookings.ts` — paginated bookings query with status filter
      Depends: T407, T403, (008 StatusBadge)
      Acceptance:
        - Metric cards show counts for awaiting_payment, proof_uploaded, confirmed, expired
        - Filterable bookings list (by status)
        - Non-admin redirected
      Tests: Manual dev server check

---

## Done Criteria for Feature 004

- [ ] Admin role checked server-side on EVERY admin action (not just UI hiding)
- [ ] `confirmBooking` uses optimistic concurrency (expectedProofId guard)
- [ ] `rejectBooking` uses optimistic concurrency
- [ ] Concurrent admin clicks handled gracefully (ALREADY_DECIDED, not DB error)
- [ ] Proof viewed via signed URL only (never public URL)
- [ ] Signed URL NOT stored in audit logs
- [ ] `sendNotification` called fire-and-forget on confirm and reject
- [ ] `pnpm test tests/unit/admin/` exits 0
- [ ] `pnpm build` exits 0
