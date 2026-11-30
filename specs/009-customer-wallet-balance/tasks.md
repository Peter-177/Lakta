# Tasks: Customer Wallet Balance

**Input**: Design documents in `specs/009-customer-wallet-balance/`: [plan.md](./plan.md), [spec.md](./spec.md), [research.md](./research.md), [data-model.md](./data-model.md), [contracts/](./contracts/), [quickstart.md](./quickstart.md)

**Tests**: Required (FR-030, Constitution Principle V). In each phase, write the tests first and see them fail.

**Paths**: Relative to the repository root. `media-production/` is the app.

## How to read this file

- `[P]`: can run at the same time as other `[P]` tasks next to it (different files, no unfinished dependency).
- `[US1]` to `[US6]`: the user story in [spec.md](./spec.md).
- **(owner)**: the project owner does it, or must approve it first. AI does not do it alone.

## Rules for every task

- **Authorship**: AI-authored under the Principle I exception of 2026-11-26. It covers this file only. Pull requests say so.
- **Tests and data**: tests never touch `media-production/data/db.json` or any database with customer data.
- **Remote database**: every change to it is read first, backed up first and run by the owner in the Supabase SQL Editor. Do not run `supabase db push` before T014.
- **Screens**: Arabic RTL and English LTR, logical CSS properties only, Cairo time, amounts and references readable in Arabic. Read the Next.js docs in `media-production/node_modules/next/dist/docs/` before writing routes. Use `src/proxy.ts`; never add `middleware.ts`.
- **Secrets**: the service key and email key stay on the server.

---

## Phase 1: Setup

**Purpose**: Make changes traceable and make database tests possible.

- [X] T001 **(owner)** Approve, then create a git repository at the repository root `.gitignore`: ignore `media-production/node_modules/`, `.next/`, `data/`, `.env*` (keep `.env.example`) and `graphify-out/`; check that no secret or customer file is staged; make the first commit
- [X] T002 [P] Exclude `tests/e2e/**` and `tests/concurrency/**` from the default run in `media-production/vitest.config.ts`, and check that `npx vitest run` passes
- [X] T003 Add the dev dependencies `pg` and `@types/pg` and a `test:db` script in `media-production/package.json`
- [X] T004 Create `media-production/tests/helpers/pg-server.ts`: start a temporary PostgreSQL from `PG_BIN` (research R9: own data folder in the system temp folder, `127.0.0.1` only, free port, random password), apply the stand-ins and migrations, give several connections, then stop and delete it; fail with a clear message when `PG_BIN` is not set
- [X] T005 Create `media-production/vitest.concurrency.config.ts` for `tests/concurrency/**` (node environment, one file at a time) and connect it to `test:db` in `media-production/package.json`
- [X] T006 [P] Document `PG_BIN` and check that the Supabase variable names in `media-production/.env.example` match the ones read by `media-production/src/lib/supabase/server.ts`

**Checkpoint**: `npx vitest run` passes. `npm run test:db` starts and removes a temporary server.

---

## Phase 2: Foundational (blocks all user stories)

### 2A. Remote database (plan Stage 1)

- [X] T007 **(owner)** Confirm which Supabase project is used for development and that it holds no customer data (count rows, read only), record the answer in `specs/009-customer-wallet-balance/research.md`, and take a backup
- [X] T008 **(owner)** Run the rest of `media-production/supabase/migrations/007_booking_engine.sql` in the SQL Editor after reading it (it can run again over `007a_booking_engine_schema`)
- [X] T009 **(owner)** Run `media-production/supabase/migrations/008_schedule_expiry.sql` in the SQL Editor
- [X] T010 Verify, read only, that row level security is on for every table, review the security advisors, and record the result in `specs/009-customer-wallet-balance/research.md` (no real customer data before this passes)

### 2B. Hourly, multi-session orders

- [X] T011 Rewrite `media-production/tests/helpers/booking-db.ts` for hourly orders (load `btree_gist` in PGlite) and write failing tests in `media-production/tests/integration/bookings/booking-engine.test.ts` and `anti-double-booking.test.ts`: the `002` amendment rules, deposit, grace period, rejection, receipt cancellation, backfill of one session per existing booking
- [X] T012 Create `media-production/supabase/migrations/009_hourly_multi_session.sql`: table with `data-model.md` `booking_sessions.id`, `booking_sessions.booking_id`, `booking_sessions.studio_id`, `booking_sessions.start_utc`, `booking_sessions.end_utc`, `booking_sessions.is_active`; the overlap rule and the automatic update of `is_active`; the meanings of `bookings.slot_start_utc`, `bookings.slot_end_utc`, `bookings.operating_day_date` and `bookings.deposit_amount_egp`; backfill; remove `idx_unique_active_studio_slot` and the old `booking_create`; update the booking functions (research R3, R5); row level security on; server-only access
- [X] T013 Create `media-production/supabase/rollbacks/009_hourly_multi_session_rollback.sql` and test apply, rollback, apply in `media-production/tests/integration/bookings/rollback-009.test.ts`
- [ ] T014 **(owner)** Repair the remote migration history to match the files, and write the steps used in `media-production/supabase/README.md`
- [X] T015 Write `media-production/tests/concurrency/booking-overlap.test.ts`: overlapping orders from two customers, two unpaid orders from one customer, and a decision racing expiry; run each many times
- [X] T016 Write failing tests in `media-production/tests/integration/email/email-log-schema.test.ts`, then create `media-production/supabase/migrations/010_email_log_alignment.sql` with `data-model.md` `notification_logs.recipient_email`, `notification_logs.subject`, `notification_logs.customer_locale`, `notification_logs.updated_at` and the retry index rebuilt for `failed` with `is_retry_eligible`
- [X] T017 [P] Create `media-production/supabase/rollbacks/010_email_log_alignment_rollback.sql`

### 2C. Move the app to the database (research R1, R2; the database starts empty)

Keep the exported function names and result shapes so that screens do not change. T018 to T028 are one switch: none is released alone.

- [X] T018 Create `media-production/src/lib/db/types.ts` (move the shared booking types out of `json-store.ts`) and `media-production/src/lib/db/queries.ts` (all server-side reads; errors are thrown, never replaced by empty data), with tests in `media-production/tests/unit/db/queries.test.ts`
- [X] T019 Make `media-production/src/lib/booking/rpc.ts` call the database functions, and update `create-booking.ts`, `cancel-booking.ts`, `src/lib/admin/confirm-booking.ts`, `reject-booking.ts` and `mark-refund-complete.ts` to the 009 and 007 inputs and results; update their tests in `media-production/tests/unit/`
- [X] T020 Store booking receipts in the private bucket in `media-production/src/lib/booking/upload-proof.ts` (same file checks; remove the file if the database refuses); update `media-production/tests/unit/booking/upload-proof.test.ts`
- [X] T021 Serve receipts with short-lived signed links after the admin check in `media-production/src/lib/admin/get-proof-signed-url.ts`, `proof-link.ts` and `src/app/api/admin/proofs/[fileName]/route.ts`, with refusal tests
- [X] T022 [P] Move availability to the database in `media-production/src/lib/slots/get-availability.ts` and update `tests/unit/slots/get-availability.test.ts`
- [X] T023 [P] Move the customer readers `get-booking.ts`, `get-customer-bookings.ts` and `get-cancellation-preview.ts` in `media-production/src/lib/booking/` and update their tests
- [X] T024 [P] Move the admin readers `get-admin-booking-queue.ts`, `get-admin-booking-detail.ts`, `get-admin-bookings.ts`, `get-dashboard-stats.ts` and `get-pending-refunds.ts` in `media-production/src/lib/admin/` and update their tests
- [X] T025 Use the database expiry in `media-production/src/lib/booking/hold-expiry.ts` and `src/app/api/cron/expire-bookings/route.ts`; update the expiry tests
- [X] T026 Move email records to the database in `media-production/src/lib/email/send-notification.ts`, `retry-notifications.ts` (claim a retry with one conditional update) and `notify-booking.ts`; update `tests/unit/email/`
- [X] T027 Remove `media-production/src/lib/db/json-store.ts` and its tests, point remaining type imports to `types.ts`, keep `data/` on disk as a backup, and check that nothing imports the old file
- [X] T028 Run tests, type check, lint and build for `media-production/`; update `media-production/CLAUDE.md` where it says there is no database or tests
- [X] T029 **(owner)** Run `009_hourly_multi_session.sql` and then `010_email_log_alignment.sql` in the SQL Editor, and set the studio's real InstaPay details in the database
- [X] T030 Try end to end on the Supabase project in both languages and record results in `specs/009-customer-wallet-balance/stage1-validation.md`: book, upload, reject, upload again, confirm, expire, cancel both ways, record a refund, emails to `EMAIL_OVERRIDE_RECIPIENT`

**Checkpoint (Stage 1)**: Today's features work on the database. Do not start 2D until T030 passes.

### 2D. Wallet core (plan Stage 2)

Rules: [data-model.md](./data-model.md) and [contracts/database-functions.md](./contracts/database-functions.md).

- [X] T031 Write failing tests in `media-production/tests/integration/wallet/schema.test.ts`: every limit and unique rule, the balance never below 0, no edit or delete of entries, no direct writes by the application role, row level security, balance equals history
- [X] T032 Create `media-production/supabase/migrations/011_wallet.sql` (tables part) with `data-model.md` `studios.hour_price_egp`; `bookings.payment_method`, `bookings.hour_price_egp`, `bookings.total_paid_egp`, `bookings.returned_egp`, `bookings.kept_egp`, `bookings.client_request_id`; `wallets.customer_id`, `wallets.balance_egp`, `wallets.updated_at`; the entry handling that sets the balance (research R4); row level security and closed direct writes
- [X] T033 Add history to `media-production/supabase/migrations/011_wallet.sql` with `data-model.md` `wallet_entries.id`, `wallet_entries.seq`, `wallet_entries.customer_id`, `wallet_entries.type`, `wallet_entries.amount_egp`, `wallet_entries.balance_after_egp`, `wallet_entries.actor_type`, `wallet_entries.actor_id`, `wallet_entries.topup_id`, `wallet_entries.booking_id`, `wallet_entries.transfer_reference`, `wallet_entries.reason`, `wallet_entries.request_id`, `wallet_entries.created_at` and its unique rules
- [X] T034 Add top-ups to `media-production/supabase/migrations/011_wallet.sql` with `data-model.md` `wallet_topups.id`, `wallet_topups.customer_id`, `wallet_topups.customer_name`, `wallet_topups.customer_email`, `wallet_topups.customer_locale`, `wallet_topups.declared_amount_egp`, `wallet_topups.storage_path`, `wallet_topups.file_name`, `wallet_topups.mime_type`, `wallet_topups.file_size_bytes`, `wallet_topups.status`, `wallet_topups.received_amount_egp`, `wallet_topups.transfer_reference`, `wallet_topups.rejection_reason`, `wallet_topups.decided_by`, `wallet_topups.decided_at`, `wallet_topups.created_at`, one waiting request per customer, and decided requests never changing
- [X] T035 Write failing tests for every success, refusal and repeat in the function contract, in `media-production/tests/integration/wallet/topups.test.ts`, `payments.test.ts`, `cancellation.test.ts` (including the exact deadline moment and no free window) and `pay-back.test.ts`
- [X] T036 Add `wallet_topup_request`, `wallet_topup_approve` and `wallet_topup_reject` to `media-production/supabase/migrations/011_wallet.sql`
- [X] T037 Add `booking_pay_with_balance` to `media-production/supabase/migrations/011_wallet.sql` (all booking rules of 009, price check, request ID, lock order)
- [X] T038 Add `booking_cancel_balance` to `media-production/supabase/migrations/011_wallet.sql`, and make `booking_cancel` refuse balance bookings with `NOT_RECEIPT_BOOKING`
- [X] T039 Add `wallet_pay_back` to `media-production/supabase/migrations/011_wallet.sql`, and allow only the server to run every new function
- [X] T040 Create `media-production/supabase/rollbacks/011_wallet_rollback.sql` (refuses when any wallet table has rows) with a test in `media-production/tests/integration/wallet/rollback-011.test.ts`
- [X] T041 Write `media-production/tests/concurrency/wallet.test.ts` with every race in [quickstart.md](./quickstart.md) "Concurrency", each run many times, ending with the balance-equals-history check
- [X] T042 Write failing tests in `media-production/tests/integration/email/wallet-notifications-schema.test.ts`, then create `media-production/supabase/migrations/012_wallet_notifications.sql` with `data-model.md` `notification_logs.booking_id` (now optional), `notification_logs.topup_id` and the three new types
- [X] T043 [P] Create `media-production/supabase/rollbacks/012_wallet_notifications_rollback.sql`
- [ ] T044 **(owner)** Run `011_wallet.sql` and then `012_wallet_notifications.sql` in the SQL Editor; then check row level security and the security advisors again (applied by the owner and checked through the API on 2026-11-30; the security advisors are still to be rechecked)
- [X] T045 Add wallet types in `media-production/src/lib/wallet/types.ts` and wallet reads in `media-production/src/lib/db/queries.ts`, and add the three new email types to `media-production/src/types/notifications.ts` and the email record code in `src/lib/email/send-notification.ts` (a record belongs to a booking or a top-up)
- [X] T046 Run `npx vitest run` and `npm run test:db` in `media-production/` and record the results in `specs/009-customer-wallet-balance/stage2-validation.md`

**Checkpoint (Stage 2)**: All database rules pass, including races. User stories can start.

---

## Phase 3: User Story 1 - Customer Tops Up (Priority: P1)

**Goal**: A customer sends a top-up request with a receipt. The balance does not change.

**Independent test**: Quickstart 1 and 2.

- [X] T047 [P] [US1] Write failing tests in `media-production/tests/unit/wallet/submit-top-up.test.ts` (signed out, bad amount, bad file, waiting request, file removed after a refusal, admin email) and `tests/unit/components/top-up-page.test.tsx` (terms shown before the transfer details, both languages)
- [X] T048 [US1] Implement `submitTopUp` in `media-production/src/lib/wallet/submit-top-up.ts` (receipt under `topups/`, research R8) and the waiting or latest request in `src/lib/wallet/get-my-wallet.ts`
- [X] T049 [US1] Build `media-production/src/app/[locale]/wallet/top-up/page.tsx` and `src/components/wallet/top-up-form.tsx` using the existing receipt uploader, InstaPay card and message files in `media-production/messages/`
- [X] T050 [US1] Build the first version of `media-production/src/app/[locale]/wallet/page.tsx` (balance, top-up button, waiting or rejected request with its reason)
- [X] T051 [P] [US1] Add the `admin_topup_requested` email to `media-production/src/lib/email/templates.ts` and its sender in `src/lib/email/notify-wallet.ts`, with tests that it holds no receipt or receipt link; make the retry job rebuild and resend it
- [X] T052 [US1] Add "My Balance" for signed-in users to `media-production/src/components/ui/navbar/Navbar.tsx` and `src/app/[locale]/page.tsx`, and update `tests/unit/components/home-page.test.tsx`

**Checkpoint**: Quickstart 1 and 2 pass.

**State (2026-11-30)**: Quickstart 1 and 2 are covered by automated tests only. A live run waits for T044. The wallet is closed unless `WALLET_ENABLED=true`.

---

## Phase 4: User Story 2 - Admin Reviews a Top-Up (Priority: P1)

**Goal**: Only an admin turns a request into money, once.

**Independent test**: Quickstart 3 and 4.

- [X] T053 [P] [US2] Write failing tests in `media-production/tests/unit/admin/top-up-review.test.ts`: non-admin refused for every action and receipt link, received amount differs from stated, used reference, already decided, blank reason, email failure changes nothing
- [X] T054 [US2] Implement `getTopUpQueue` (oldest first, signed receipt link), `approveTopUp` and `rejectTopUp` in `media-production/src/lib/admin/top-ups.ts`
- [X] T055 [US2] Build `media-production/src/app/[locale]/admin/top-ups/page.tsx` and `src/components/admin/top-up-actions.tsx` with the receipt viewer, a deliberate confirmation showing the amount to add, and both languages
- [X] T056 [P] [US2] Add the `customer_topup_approved` and `customer_topup_rejected` emails to `media-production/src/lib/email/templates.ts` and `notify-wallet.ts`, with tests in the customer's language; make the retry job rebuild and resend them
- [X] T057 [US2] Add the admin link to "Top-ups" in `media-production/src/app/[locale]/page.tsx` and `src/components/admin/admin-ui.tsx`

**Checkpoint**: Quickstart 3 and 4 pass.

**Changed on 2026-11-30 (owner)**: the admin no longer types the received amount; approval adds the amount on the request (FR-008). T053 to T055 describe the earlier screen.

**State (2026-11-30)**: Quickstart 3 and 4 are covered by automated tests. One real approval (Quickstart 3) ran later on the Supabase project, not by Claude; Quickstart 4 has not: [phase8-validation.md](./phase8-validation.md).

---

## Phase 5: User Story 3 - Book and Pay from the Balance (Priority: P1)

**Goal**: A customer with enough money gets a confirmed booking at once.

**Independent test**: Quickstart 5, 6 and 9.

- [X] T058 [P] [US3] Write failing tests in `media-production/tests/unit/wallet/pay-with-balance.test.ts` (quote amounts, missing amount, price changed, slot taken, double tap with one request ID, signed out) and `tests/unit/components/balance-payment.test.tsx` (what the summary shows before confirming, both languages)
- [X] T059 [US3] Implement `getBalanceQuote` in `media-production/src/lib/wallet/get-balance-quote.ts` and `payWithBalance` in `src/lib/wallet/pay-with-balance.ts`
- [X] T060 [US3] Add price, balance, balance after, deadline, late-cancellation cost, "Pay from balance", the missing amount with "Top up", and the note that a waiting top-up holds no hours to `media-production/src/components/ui/slot-calendar.tsx` and a new `src/components/wallet/balance-payment.tsx`; keep the receipt flow unchanged
- [X] T061 [US3] Extend the `customer_confirmed` email with the amount paid, new balance and cancellation terms in `media-production/src/lib/email/templates.ts` and `notify-booking.ts`, with tests
- [X] T062 [P] [US3] Show how each booking was paid in `media-production/src/app/[locale]/bookings/page.tsx` and `src/app/[locale]/admin/booking/[bookingId]/page.tsx`, and make the booking pages under `src/app/[locale]/booking/[bookingId]/` handle a balance booking (no receipt steps); label the `paid_from_balance` audit action
- [X] T063 [P] [US3] Separate or label deposits and balance payments in `media-production/src/lib/admin/get-dashboard-stats.ts` and `src/app/[locale]/admin/dashboard/page.tsx`, with tests

**Checkpoint**: Quickstart 5, 6 and 9 pass. **Not for real customers yet** (see Release rules).

**State (2026-11-30)**: Quickstart 5, 6 and 9 are covered by automated tests only. No payment has run on the Supabase project: [phase5-validation.md](./phase5-validation.md).

---

## Phase 6: User Story 5 - Balance and History (Priority: P2)

**Goal**: The customer can follow every pound.

**Independent test**: The history of one of each change adds up to the shown balance.

- [X] T064 [P] [US5] Write failing tests in `media-production/tests/unit/wallet/history.test.ts` (owner only, newest first, amounts add up) and `tests/unit/components/wallet-page.test.tsx` (four entry types, links to bookings, empty state, both languages)
- [X] T065 [US5] Add the history to `getMyWallet` in `media-production/src/lib/wallet/get-my-wallet.ts`
- [X] T066 [US5] Show the history with booking links in `media-production/src/app/[locale]/wallet/page.tsx` and a new `src/components/wallet/history-list.tsx`

**Checkpoint**: User Story 5 acceptance scenarios 1 to 3 pass.

**State (2026-11-30)**: the three scenarios are covered by automated tests. No real history entry exists on the Supabase project: [phase6-validation.md](./phase6-validation.md).

---

## Phase 7: User Story 4 - Cancel a Balance-Paid Booking (Priority: P2)

**Goal**: Exact amounts are shown first, and money returns at once, once.

**Independent test**: Quickstart 7 and 8.

- [X] T067 [P] [US4] Write failing tests in `media-production/tests/unit/booking/cancel-balance.test.ts` and `tests/unit/components/cancel-page.test.tsx`: both amounts, changed amounts need new acceptance, started session, another customer, no refund fields for balance bookings, receipt cancellation unchanged
- [X] T068 [US4] Extend `media-production/src/lib/booking/get-cancellation-preview.ts` and `cancel-booking.ts` to use `booking_cancel_balance` for balance bookings
- [X] T069 [US4] Review and update `media-production/src/app/[locale]/booking/[bookingId]/cancel/page.tsx` and `src/components/booking/cancel-booking-form.tsx` for both payment methods and multi-session orders, in both languages. Also remove the "cannot cancel a balance booking on the site yet" line added in Phase 5 (`wallet.pay.cancel-not-yet`, `balance-payment.tsx`, `balanceConfirmation` in `templates.ts`) and restore the cancel link (`canCancel`)
- [X] T070 [US4] Add the cancel link for confirmed bookings that have not started in `media-production/src/app/[locale]/bookings/page.tsx` (done 2026-11-26, before this phase, to fix a Stage 1 problem)
- [X] T071 [P] [US4] State the returned and kept amounts in the two cancellation emails in `media-production/src/lib/email/templates.ts`, with tests

**Checkpoint**: Quickstart 7 and 8 pass.

**State (2026-11-30)**: Quickstart 7 and 8 are covered by automated tests only. No balance booking exists on the Supabase project: [phase7-validation.md](./phase7-validation.md).

---

## Phase 8: User Story 6 - Admin Pays Balance Back (Priority: P3)

**Goal**: The studio can return unused money and record it.

**Independent test**: Quickstart 10 and 11.

- [X] T072 [P] [US6] Write failing tests in `media-production/tests/unit/admin/pay-back.test.ts`: non-admin, more than the balance, missing reference or reason, used reference, repeated request ID
- [X] T073 [US6] Implement `getCustomerWallet` and `payBackBalance` in `media-production/src/lib/admin/customer-wallet.ts`
- [X] T074 [US6] Build `media-production/src/app/[locale]/admin/wallets/[customerId]/page.tsx` and `src/components/admin/pay-back-form.tsx` with a deliberate confirmation, reachable from the top-up queue and booking detail, in both languages

**Checkpoint**: Quickstart 10 and 11 pass.

**State (2026-11-30)**: Quickstart 10 and 11 are covered by automated tests only. No payment back has been recorded on the Supabase project: [phase8-validation.md](./phase8-validation.md).

---

## Phase 9: Release Checks and Polish (plan Stage 6)

- [X] T075 [P] Add the new screens to `media-production/tests/unit/components/accessibility.test.tsx` and run `npm run i18n:check`
- [ ] T076 Run every scenario of [quickstart.md](./quickstart.md) on the Supabase project, including 12 and 13, and record results in `specs/009-customer-wallet-balance/release-validation.md`
- [ ] T077 Run a security review of all changes (access rules, direct database access, file links, repeats, secrets), fix findings, and record them in `specs/009-customer-wallet-balance/security-review.md`
- [ ] T078 **(owner)** Get the legal and accounting answer about holding customer money, and write it in `specs/009-customer-wallet-balance/release-validation.md`
- [ ] T079 **(owner)** Verify the email sending domain, set the production email variables, remove `EMAIL_OVERRIDE_RECIPIENT` there, replace the Resend key, set `WALLET_ENABLED=true` only after every other release task has passed, and schedule the expiry and retry jobs (`media-production/vercel.json` or the chosen host)
- [X] T080 [P] Add the amendment for wallet payment to `specs/002-booking-payment-lifecycle/spec.md` and `specs/005-cancellation-refund-policy/spec.md`
- [X] T081 [P] Fill or remove the outdated and placeholder files in `media-production/src/content/studio/` (the old payment instructions name another account, deposit and hold time)

**State (2026-11-30)**: T075, T080 and T081 are done. T076: only scenario 12 ran by Claude ([release-validation.md](./release-validation.md)). T077: reviewed; the High finding is fixed in code by migration 013, which the owner has not run yet ([security-review.md](./security-review.md)). T078 and T079 are the owner's.

---

## Dependencies

```text
Setup (T001-T006)
  └─> 2A remote database ─> 2B hourly orders ─> 2C move the app ─> Stage 1 check (T030)
        └─> 2D wallet core (T031-T046)
              └─> US1 ─> US2 ─> US3 ─┬─> US5
                                     ├─> US4
                                     └─> US6
                                            └─> Release checks
```

- 2B and 2C can be written and tested locally before the owner finishes 2A. T029 and T030 need 2A.
- US2 needs waiting requests from US1 for its screens. US3 needs money from US2 to be tried by hand; its tests can add money directly in the test database.
- US4, US5 and US6 do not depend on each other. US4 and US5 both edit pages that US3 touched.
- T032, T033, T034 and T036 to T039 edit the same file: do them in order. The remote database gets it only when complete (T044).

## Parallel examples

| Phase | Can run together |
|---|---|
| Setup | T002, T006 |
| 2C | T022, T023, T024 (after T018 and T019) |
| US1 | T047, T051 |
| US2 | T053, T056 |
| US3 | T058; later T062, T063 |
| US4 | T067, T071 |
| Release | T075, T080, T081 |

Tests marked `[P]` can be written while another person writes a different story's tests.

## Implementation strategy

1. **First delivery: Stage 1 (T001 to T030).** The current site on the database. It has value without the wallet: real overlap protection, and the database cancellation replaces the faulty local one.
2. **Second delivery: Stage 2 (T031 to T046).** Money rules proven before any screen.
3. **First wallet demo: US1, US2, US3.** Spec priority P1. For testing only.
4. **Complete wallet: US5, US4, US6**, then the release checks.

### Release rules

- Stop at each checkpoint. Do not continue past a failing one.
- **Real customers use the wallet only after Phase 9.** After US3 alone, customers pay money they cannot cancel or get back through the site.
- Commit after each task or small group, once T001 is done.

## Task count

| Phase | Tasks |
|---|---|
| Setup | 6 |
| Foundational (2A to 2D) | 40 |
| US1 | 6 |
| US2 | 5 |
| US3 | 6 |
| US5 | 3 |
| US4 | 5 |
| US6 | 3 |
| Release and polish | 7 |
| **Total** | **81** |
