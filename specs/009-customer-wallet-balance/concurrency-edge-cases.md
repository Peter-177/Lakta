# Concurrency edge cases: bookings, sessions and balance

**Date**: 2026-11-30. AI-authored (Claude Code). No person has reviewed it.

**Short answer**: two customers asking for the same hours cannot both get them. Three gaps were proven, none of which books an hour twice or loses balance money. **Gap 3 is fixed** (`af2d5e4`, approved by the owner later the same day). Gaps 1 and 2 are not: each fix touches booking logic and waits for approval.

**Where it ran**: a temporary local PostgreSQL 19.0 and an in-process test database, both built from the migration files, **with 013 applied**. Nothing ran on Supabase, which is recorded as having 001 to 012 only.

**Load assumed**: one studio and few customers. Making bookings of one studio wait for each other is acceptable.

## Proven gaps

### Gap 3 (Medium), fixed in `af2d5e4`: a lost answer left the customer without the email

Before the fix, if the database saved a change and its answer never reached the app:

| Step | The person sees | On a second try | Email to the customer |
|---|---|---|---|
| Admin confirms a booking | "Error confirming booking" | "already processed by another administrator" (untrue) | Never written |
| Admin rejects a receipt | "Error rejecting booking" | "the booking or its receipt has changed" | Never written |
| Customer cancels a receipt booking | "An error occurred while cancelling" | The same general error (refused as not confirmed) | Never written. The refund is saved as pending |

- **Worst case**: the rejection. The customer is not told to upload again; if they do not open their bookings page, the 12-hour hold ends and they lose the hours after sending a deposit.
- The retry job cannot help: it resends only emails that were written to the log.
- **Handled elsewhere**, read in the code: paying from the balance (finds the saved booking by its request id and writes the email), cancelling a balance booking, both top-up decisions, asking for a top-up and uploading a receipt (each reads what was saved), and reserving by InstaPay (the second try shows the saved order). Recording money paid back reads the saved entry; it and recording a refund send no email, so none is lost (a second try on a refund says it is already recorded).
- **The limit of that handling**: if the follow-up read fails too, the result stays unknown. For a balance payment, only sending the same request again then writes the email; opening "My Bookings" does not.
- **How likely**: it needs a network or gateway failure after the save. Not measured.
- **Approval**: on 2026-11-30 the owner approved this fix and a Principle I exception for it. Confirming, rejecting and cancelling a receipt booking come from features 004 and 005. App code only; no SQL.

**What the app does now**: with no answer, it reads what was saved. It reports success and writes the email only when the saved change is what this request asked for:

| Step | It must find |
|---|---|
| Confirm | Confirmed, by this admin, with the receipt they reviewed |
| Reject | Waiting for payment, the same reason, and no newer receipt than the rejected one. A booking does not keep who rejected |
| Cancel a receipt booking | This customer's receipt booking, in the cancelled state they accepted, and any refund going to the number they typed now |

A second email is not written when one is already logged. For a rejection, only an email logged after the rejected receipt was uploaded counts, because an order can be rejected several times.

**Still possible after the fix**:

- If the follow-up read also fails, or the change is saved only after that read (a request still running when the connection gave up), the result stays unknown and the email is not written. A second try then shows the same messages as in the table, including the untrue "another administrator".
- If the state moves on before the read (the customer uploads again, or cancels), the result is also unknown.
- The change and the email are still two separate steps: an app that stops between them sends nothing.
- Two requests at the same moment could still both write the email, because the log row is written after the check.

**Proof**: `tests/unit/booking/lost-answers.test.ts` (25 tests). Before the fix, the 9 tests that need the new behaviour failed. Afterwards, each of the 11 match and send-once conditions was removed from the code one at a time, and a test failed every time. The two new read shapes were also tried on the development database, read only, with an id that does not exist. No lost answer was produced on Supabase, and nothing was tried in a browser. No independent review.

### Gap 1 (Low): "deadlock detected" around an overdue hold

A deadlock is two transactions waiting for each other; PostgreSQL stops one with an error (SQLSTATE `40P01`).

- **Cause**: `booking_create` and `booking_pay_with_balance` call `booking_expire_overdue()` **before** their locks. The first changes the old hold and has not saved it, then waits for the studio lock. The second holds the studio lock, then waits for that unsaved change when it inserts the same hours.
- **Reproduce**: an unpaid order past its deadline that nothing has expired. A third connection holds the first customer's lock; start both reservations of those hours; release. All four pairs (InstaPay and balance) deadlock.
- **Without forcing**, 1000 free races on such a hold: 998 normal, **2 deadlocks**. In one the other side booked. In the other **neither booked**: one side got the error and the other was told the hours were taken. The likely reason, not checked: the stopped side was the one expiring the hold, so the expiry was undone.
- **What the customer sees** (from the code, not seen in a browser): InstaPay shows the general error; paying from the balance says the result is unknown and links to "My Bookings". No data or balance was wrong in any run.
- **Why it is rare in real use**: the calendar expires overdue holds **before** it reads them (`lib/slots/get-availability.ts`), and the scheduled job (migration 008, if it runs) does so every minute. To ask for such hours, a customer's screen must be older than the hold itself, about 12 hours. The 1000 races above built that state directly; they do not say how often customers reach it.
- **Proof**: `tests/concurrency/edge-cases.test.ts`, "KNOWN GAP".
- **Smallest fix (not tried)**: in both functions, move `PERFORM booking_expire_overdue();` below the two advisory locks, so no reservation holds a changed row while it waits for a lock. New migration with a rollback, built on the 013 text of `booking_create`.

### Gap 2 (Low): InstaPay can reserve an hour that started while the request waited

- **Cause**: `booking_create` checks the start time before it waits for its locks, with `now()`, which stays at the time the transaction began. `booking_pay_with_balance` checks again after the locks with `clock_timestamp()`.
- **Reproduce**: the database clock cannot be moved, so on the temporary server both functions were changed to read the time from a table. The InstaPay request passed its check, waited, the hour "started", and it was reserved. Paying from the balance was refused. **This proves where the check is, not how often a real wait crosses the hour.**
- **How likely**: the request must arrive just before the hour and wait past it. Waits are normally milliseconds.
- **Smallest fix (not tried)**: after the locks in `booking_create`, refuse with `SLOT_IN_PAST` when the first start is not after `clock_timestamp()`, as migration 011 does. It can share the migration of Gap 1.

**Order of migrations for Gaps 1 and 2**: a new migration would rewrite `booking_create` from the 013 text, so running it also applies the 013 rule. Run 013 first, with the backup and comparison in `security-review.md`, and have the new file's header say it depends on 013.

## Who writes bookings, sessions and balance

Locks are listed in the order they are taken. "Row" means `FOR UPDATE`.

| # | Operation | Who | Locks, in order |
|---|---|---|---|
| W1 | `booking_expire_overdue` (job, page reads, and inside W2 and W3) | System | Overdue booking rows, skipping locked ones; then their sessions by trigger |
| W2 | `booking_create` | Customer | **W1** → customer → studio → new rows (indexes and the overlap rule can wait) |
| W3 | `booking_pay_with_balance` | Customer | **W1** → customer → studio → price row (shared) → wallet row → new rows |
| W4 | `booking_submit_proof` | Customer | Booking row → its sessions |
| W5 | `booking_confirm` | Admin | Booking row → its sessions |
| W6 | `booking_reject` | Admin | Booking row → its sessions |
| W7 | `booking_cancel` | Customer | Booking row → its sessions |
| W8 | `booking_cancel_balance` | Customer | Booking row → wallet row → its sessions |
| W9 | `refund_complete` | Admin | Refund row |
| W10 | `wallet_topup_request` | Customer | Top-up lock of the customer |
| W11 | `wallet_topup_approve` | Admin | Request row → wallet row (by the entry trigger) |
| W12 | `wallet_topup_reject` | Admin | Request row |
| W13 | `wallet_pay_back` | Admin | Wallet row |

The app writes these tables only through these functions (searched in `src/`; its other direct writes are the email log).

## Pairs that can run together

Test files: **O** `booking-overlap.test.ts`, **W** `wallet.test.ts`, **E** `edge-cases.test.ts` (new), all in `tests/concurrency/`.

| Pair | Expected, and what each sees | Test |
|---|---|---|
| W2 + W2, two customers, same hours | One order. The other: slot taken, the calendar handles it | O |
| W2 + W2, same customer | One open order; the other is sent to it | O |
| W2 + W3, same hours | One booking; the loser pays nothing | W |
| W3 + W3, two customers, same hours | One booking; the other keeps their balance | W |
| W3 + W3, same balance, too little for both | One paid; the other: not enough balance | W |
| W3 + W3, same request sent twice | Same answer twice, one payment | W |
| W3 + W3, one request id, two customers | One pays; the other: request already used | E |
| W2/W3 + W2/W3 over an overdue hold | Both answered, one booking | E: **Gap 1** |
| W2 or W3 waiting across the hour's start | Refused: hour in the past | E: **Gap 2** for W2 |
| W2 + W4 of the same customer's first order | New order refused before and after the upload (013) | O |
| W3 + the studio's price changing | Refused: price changed; nothing taken | E |
| W2 + W4, W5 or W6 on the booking holding the hours | The newcomer: slot taken. No database error in 100 free races each | E |
| W2 + W7 freeing the hours | The newcomer waits, then gets them | E |
| W3 + W8 freeing the hours | The newcomer waits, then gets them; no deadlock in 100 races | W |
| W1 + W4 | Either the receipt is saved or "hold expired" | O (both orders) |
| W1 + W1 | Expired and logged once | E |
| W1 (the job) + W2 taking the freed hours | The reservation waits, then gets them. W3 has the same shape, not tested | E (W2) |
| W4 + W4, same order | One receipt saved; the other: not awaiting payment | E |
| W5 + W5 | The second: already decided | E |
| W5 + W6 | One decision | O (confirm first), E (reject first) |
| W6 + W6 | One rejection counted | E |
| W7 + W7 | One refund | O |
| W8 + W8 | Money returned once; the other: not confirmed | W (free races), E (forced order) |
| W8 + W3, same wallet, same hours, payment first in the queue | The payment: slot taken. The cancellation goes through; no deadlock | E |
| W11 + W3, same customer | Both saved, the balance right | E |
| W9 + W9 | One recorded; the other: already completed | E |
| W10 + W10 | One waiting request | W |
| W11 + W11, one request | Added once | W |
| W11 + W11, one transfer reference | The second: reference used | W |
| W11 + W12 | One decision | E (both orders) |
| W13 + W3 | The balance never goes below zero | W |
| W13 + W13, same request | Recorded once | W |
| W13 + W13, one reference, two customers | The second: reference used | E |

Pairs that cannot happen because of the status: a customer cancels (needs confirmed) while an admin decides (needs under review); a receipt is uploaded (needs awaiting payment) while an admin decides.

Not tested: W8 with W13, and W11 with W8 or W13, on one wallet; W6 waiting across the session start (it also compares with `now()`).

After every race in O, W and E, `tests/helpers/db-invariants.ts` checks: no overlapping active sessions; sessions follow the booking status; one current receipt under review; at most one refund, only for a refundable receipt booking; each balance booking paid exactly once; no negative balance; each balance equal to its history.

## What the database does when a call fails

`lib/booking/rpc.ts` turns every database error (deadlock, time limit, an unhandled constraint) into `INTERNAL`. A function is one transaction, so a database error saves nothing. The unsafe case is the other one: saved, and the answer lost (Gap 3, now handled within the limits above).

## Mutation check: is each guard proven by a test?

`scripts/mutation-check.ts` removes one guard from the temporary server and runs the race tests until one fails. Two test groups are left out of this check, because they use a booking lock to force the order: removing that lock would fail them without showing any harm. With a guard removed, a call that no longer waits goes on, so the test judges what it did.

**21 of 30 guards: a test fails without them. 9: no test noticed.** The full run (with nothing removed, all passed) gave 18 and 12. Three of the 12 were locks with a job no test checked: both locks of the balance cancellation, and the wallet lock of the entry trigger. A forced-order test was added for each (the last also showed a missing pair, W11 with W3), and those three guards were run again. A test for a missing pair (the scheduled job and a reservation) was added at the same time. The other 27 guards were not run again after these four tests were added; the 9 that no test noticed come from the full run.

**Without the guard, a call gave a wrong answer or wrong data (9):**

| Guard | What happened |
|---|---|
| Overlap constraint | Overlapping hours were accepted |
| Upload, confirm, reject and refund row locks (4) | Both of two copies were accepted |
| Top-up reference index; pay-back reference index (2) | One transfer reference was accepted twice |
| Payment: second repeat check | The second copy of one request was refused instead of getting the first answer |
| Payment: price row lock | A payment finished at the old price while a price change was unsaved. This shows the order only, not lost money |

**Without the guard, the database stopped the call with an error (11).** Either the guard is what prevents the error, or a second guard caught the harm:

| Guard | Error that appeared |
|---|---|
| Studio lock, in `booking_create` and in payment (2) | Deadlock |
| Balance cancellation: wallet lock taken first | Deadlock |
| Wallet entry trigger: wallet lock | "Write one wallet entry at a time" |
| Payment and pay-back: wallet row locks (2) | The balance check on `wallet_entries` |
| Receipt cancellation: row lock | The one-pending-refund index |
| Balance cancellation: booking row lock | The one-entry-per-booking index |
| Top-up approve and reject: row locks (2) | "A decided top-up request never changes" |
| Top-up request: customer lock | The one-waiting-request index |

**One guard shows only waiting:** without `SKIP LOCKED` in the expiry function, a second expiry run waits for the first, and the test ran out of time. No wrong data was shown.

**No test noticed when removed alone (9):**

- Seen acting as the second layer in the table above (3): the one-waiting-request index, the one-pending-refund index and the one-entry-per-booking index.
- **Not proven by any run (6)**: the customer lock in `booking_create` and the one in payment (probably covered by the studio lock while there is one studio; not checked), and the indexes for the payment request id, the pay-back request id, one entry per top-up, and one unpaid order per customer. This does not mean they are useless; no test shows what they add.

Not removed in this check: check constraints, foreign keys and the guard triggers.

## Compare with Supabase (owner, read only)

The tests are built from the files, and the remote migration history does not match them (T014). To compare:

1. In the Supabase SQL Editor, run all of `media-production/supabase/checks/compare_definitions.sql`. It only reads.
2. Export the result, or copy the `line` column, and compare it with `supabase/checks/expected_001_012.txt` (159 lines).

A different `body=` value, a missing line, or `anon=true` is a real difference. The expected file came from PostgreSQL 19; another version may write a constraint or an index in other words with the same meaning. The scheduled job (008) is not in this list.

## How to repeat

From `media-production/`, in PowerShell, with `PG_BIN` set:

- `npm run test:db`
- `npx vitest run tests/unit/booking/lost-answers`
- `npx tsx scripts/mutation-check.ts` (long: it runs the race tests once for each guard)

## Not checked

- Supabase itself, its PostgreSQL version, its API time limits and its scheduled job.
- A browser, and two real accounts.
- Email sending and the email retry job running twice at once.
- Many users at once; each race here has two sides.
- A review by a person.
