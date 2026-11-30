# Stage 2 validation: wallet core (T046)

**Date**: 2026-11-26. **Run by**: Claude Code. All code in this stage is AI-authored under the Principle I exception for feature 009; a security review is required before release (T077).

## Results

| Check | Result |
|---|---|
| `npx vitest run` | 543 of 543 passed (45 files) |
| `npm run test:db` | 31 of 31 passed on a temporary local PostgreSQL 19; no temporary server left behind |
| Type check | Passed |
| ESLint on the 22 changed TypeScript files | Passed |
| Production build | Passed |

In each phase the new tests were run first and failed before the code existed.

## What the tests show

- **Tables** (`wallet/schema.test.ts`): the balance cannot be written directly, even by the database owner; history cannot be edited or removed; a balance cannot go below zero; the application role can only read the three wallet tables; the browser keys can read and run nothing.
- **Functions** (`wallet/topups`, `payments`, `cancellation`, `pay-back`): every success and refusal in the contract; a refusal leaves wallets, requests, bookings, refunds and the audit log unchanged. They are called with the application's rights.
- **After every function test and every race**: each balance equals the sum of its history, and each entry's resulting balance equals the sum up to it. No difference was found.
- **Races** (`concurrency/wallet.test.ts`): every race in the quickstart, plus a pay-back sent twice, two top-up requests at once, and a customer cancelling while paying for the same hours. Each runs 25 times (the last 100 times); most also run once in a fixed order with the second side made to wait.
- **The deadlock test can fail**: with the wallet lock moved after the status change, and a 50 ms pause to widen the gap, it reported `deadlock detected`. With the real order it passed.
- **Before T044** (`db/before-wallet-migrations.test.ts`): with 011 and 012 rolled back, the studio and bookings are still read, and booking emails and their retries are still recorded.
- **Rollbacks**: 011 and 012 apply, roll back and apply again. 011 refuses while 012 is applied or while the wallet holds anything. Apart from one added refusal, `booking_cancel` in 011 is the text of 007.

## Applied to Supabase, 2026-11-30

The owner ran 011 and 012. Claude checked through the API, without changing any row (calls that are refused before any write, reads, and updates that match nothing): 27 of 27 checks passed.

- With the server key, `wallet_topup_request`, `wallet_topup_approve`, `wallet_topup_reject`, `booking_pay_with_balance`, `booking_cancel_balance`, `wallet_pay_back` and `booking_cancel` accept the argument names and answer with their own refusal. `booking_balance_cancellation` returns everything at the deadline moment.
- The public key is refused (`42501`) on those 7 functions and on reading the 3 wallet tables; it reads no studio row.
- The server key reads the 3 wallet tables and is refused (`42501`) on updating them. All 3 had 0 rows. The hourly price is 200. Email records have `topup_id`.
- **Not checked**: the security advisors and function bodies (the Supabase MCP tool needs signing in), and no successful money action has run on Supabase.

## Phase 3 and 4 screens on the real database, 2026-11-30 (read only)

Nothing was submitted; the 3 wallet tables still had 0 rows afterwards. Local server, Playwright Chromium, Clerk test sessions.

- `/ar/wallet` and `/en/wallet` as the test customer: balance 0, the 3 terms before the InstaPay number, the number, the amount field and the receipt field; no "unavailable" message, no browser error; no horizontal scrolling at 390 px. `/en/wallet/top-up` led to `/en/wallet`.
- `/en/admin/top-ups` as the studio admin: the empty state, the "Top-ups" tab marked current, no horizontal scrolling at 390 px.
- The new receipt route through the running app: 401 signed out, 403 for the admin without a signature. An existing booking receipt still answered 200, `private, no-store`.
- The 7 new query shapes answered through the real API for ids that do not exist.
- **Not run**: submitting a top-up, approving or rejecting one, its emails, and a real top-up receipt.

## Not done when this stage was written

- **T044**: 011 and 012 are not on Supabase. Nothing in this stage was tried there. The new functions have not been called through the real API.
- No screen or server action uses the wallet yet (Phase 3 onwards).
- Plain PostgreSQL 19 and PGlite stand in for Supabase's PostgreSQL 17.12.

## Left for later phases

- The retry job leaves a rate-limited top-up email waiting; T051 and T056 must rebuild and resend it.
- The admin booking page has no label for the new audit action `paid_from_balance` (T062).
- `cancelBooking` has no message for `NOT_RECEIPT_BOOKING`; no balance booking can exist before US3, and T068 sends it to `booking_cancel_balance`.
- Reference numbers are cleaned by the database. The screens must show the stored value back to the admin.
