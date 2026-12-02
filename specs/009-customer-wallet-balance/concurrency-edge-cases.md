# Concurrency edge cases: bookings, sessions and balance

**Date**: 2026-11-30. AI-authored (Claude Code). No person has reviewed it.

**Short answer**: two customers asking for the same hours cannot both get them. Three gaps were proven, none of which books an hour twice or loses balance money. The owner then approved each fix, later the same day. **Gap 3 is fixed** (`af2d5e4`, app code). **Gaps 1 and 2 are fixed in the code** (migration 014, `0d4bdde`) **and stay open on Supabase until the owner runs 013 and then 014.**

**Where it ran**: a temporary local PostgreSQL 19.0 and an in-process test database, both built from the migration files. The gaps were found with migrations up to 013; their fixes were tested with 014 too. Neither 013 nor 014 has run on Supabase, which is recorded as having 001 to 012 only.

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

### Gap 1 (Low), fixed in 014: "deadlock detected" around an overdue hold

A deadlock is two transactions waiting for each other; PostgreSQL stops one with an error (SQLSTATE `40P01`).

- **Cause**: `booking_create` and `booking_pay_with_balance` call `booking_expire_overdue()` **before** their locks. The first changes the old hold and has not saved it, then waits for the studio lock. The second holds the studio lock, then waits for that unsaved change when it inserts the same hours.
- **Reproduce**: an unpaid order past its deadline that nothing has expired. A third connection holds the first customer's lock; start both reservations of those hours; release. All four pairs (InstaPay and balance) deadlock.
- **Without forcing**, 1000 free races on such a hold: 998 normal, **2 deadlocks**. In one the other side booked. In the other **neither booked**: one side got the error and the other was told the hours were taken. The likely reason, not checked: the stopped side was the one expiring the hold, so the expiry was undone.
- **What the customer sees** (from the code, not seen in a browser): InstaPay shows the general error; paying from the balance says the result is unknown and links to "My Bookings". No data or balance was wrong in any run.
- **Why it is rare in real use**: the calendar expires overdue holds **before** it reads them (`lib/slots/get-availability.ts`), and the scheduled job (migration 008, if it runs) does so every minute. To ask for such hours, a customer's screen must be older than the hold itself, about 12 hours. The 1000 races above built that state directly; they do not say how often customers reach it.
- **Fix (migration 014)**: in both functions `PERFORM booking_expire_overdue();` now comes after the two advisory locks, so no reservation holds a changed row while it waits for a lock. In `booking_create` it stays above the check for an open order: below it, a customer whose own hold ran out could be refused (tried: a test failed).
- **Proof**: `tests/concurrency/edge-cases.test.ts`, "two customers booking the hours of an overdue hold". Before 014, six of these tests failed: the four forced pairs deadlocked, and in two more a reservation waiting for the studio lock held an unsaved change to the old hold. With 014 they pass. The 1000 free races, repeated with 014: all 1000 normal, no broken data. Because the deadlock was rare, the forced tests are the stronger proof.
- **Limit**: the expiry covers every studio, while the lock covers one. With a second studio, two reservations in different studios could meet this deadlock again. There is one studio.

### Gap 2 (Low), fixed in 014: InstaPay could reserve an hour that started while the request waited

- **Cause**: `booking_create` checks the start time before it waits for its locks, with `now()`, which stays at the time the transaction began. `booking_pay_with_balance` checks again after the locks with `clock_timestamp()`.
- **Reproduce**: the database clock cannot be moved, so on the temporary server both functions were changed to read the time from a table. The InstaPay request passed its check, waited, the hour "started", and it was reserved. Paying from the balance was refused. **This proves where the check is, not how often a real wait crosses the hour.**
- **How likely**: the request must arrive just before the hour and wait past it. Waits are normally milliseconds.
- **Fix (migration 014)**: after the locks, `booking_create` refuses with `SLOT_IN_PAST` when the first start is not after `clock_timestamp()`, as migration 011 does. The test that reserved the started hour failed before 014 and passes with it.
- **Not changed**: `booking_reject` also compares the session start with `now()` after waiting for a row lock. It was not tested and is not part of 014.

### Running 013 and 014 on Supabase (owner)

`supabase/migrations/014_reservation_races.sql` rewrites `booking_create` from the 013 text and `booking_pay_with_balance` from the 011 text. It first compares a fingerprint of both functions on the database (spacing ignored) and **stops, changing nothing, unless both are exactly those**: 013 was not run, 014 already is, or the database differs from the files (T014). Tests cover the three cases. The app works with or without 013 and 014.

All steps are in the SQL Editor. This query only reads, and returns one fingerprint for each of the two functions:

```sql
SELECT proname, md5(regexp_replace(prosrc, '\s+', '', 'g')) AS body
FROM pg_proc
WHERE pronamespace = 'public'::regnamespace
  AND proname IN ('booking_create', 'booking_pay_with_balance')
ORDER BY proname;
```

1. Run the query. **Go on only if it shows** `3c9b0df53f4274c0830ef27ed31dc970` for `booking_create` and `cdbf8c9976909f0c3dc0eeb167e11a7c` for `booking_pay_with_balance` (the functions of 009 and 011). If either differs, run nothing and keep the output. This replaces comparing the text of `booking_create` by eye before 013.
2. Back up both functions with the two `SELECT pg_get_functiondef` lines at the top of 014, and keep the output.
3. Run all of the 013 file.
4. Run all of the 014 file. If it says "Stopped, nothing changed", run nothing else and keep the message.
5. Run the query again. It should show `3bca8a8f6581d609933e88c8ae38c40d` for `booking_create` and `821b0b033af6aa5f03e07e300fd99a56` for `booking_pay_with_balance`.

The values were checked on the in-process database at 012, 013 and 014. `supabase/checks/compare_definitions.sql` compares everything else.

**To undo**: `supabase/rollbacks/014_reservation_races_rollback.sql`. To undo 013 too, run the 014 rollback first: the 013 rollback puts back the `booking_create` of 009 and would remove part of 014 without saying so. Do not use `supabase db push` (T014). If 015 is applied, its rollback comes before both (see below).

### Running 015 on Supabase (owner), after 013 and 014

Migration `015_deposit_50.sql` (owner's decision of 2026-12-02): **the deposit is 50 EGP for every hour, it was 100**. The deposit is stored by the database, not by the app, so this file replaces `booking_create` and `booking_pay_with_balance` as 014 made them and changes two lines: `c_deposit_per_hour` from 100 to 50. Nothing else in them changes (a test compares them line by line). No row changes: bookings already made keep the deposit stored on them, so a late cancellation of one of them keeps what it was made with.

It also sets what a late cancellation of a balance booking keeps (009 FR-020): that part is the deposit, so it is now 50 an hour as well.

Like 014, it compares a fingerprint of both functions first and **stops, changing nothing, unless both are exactly those of 014**: 013 or 014 not run, 015 already run, or the database differs from the files (T014).

1. Run the fingerprint query above. **Go on only if it shows** `3bca8a8f6581d609933e88c8ae38c40d` for `booking_create` and `821b0b033af6aa5f03e07e300fd99a56` for `booking_pay_with_balance` (the functions of 014). Otherwise run nothing and keep the output.
2. Back up both functions with the two `SELECT pg_get_functiondef` lines at the top of 015, and keep the output.
3. Run all of the 015 file. If it says "Stopped, nothing changed", run nothing else and keep the message.
4. Run the query again. It should show `85a4b111f5c94a602933ab0117600de8` for `booking_create` and `2966e66f43ac63bb11f9928c720760ac` for `booking_pay_with_balance`.

**Order matters for the screens.** The site shows 50 an hour in the calendar and on the studio page from the moment the new app code runs. Until 015 is applied, the database still stores 100 an hour, so a customer would see 50 and then be asked for 100. Run 015 before the new app code serves real customers (today: the development database only).

**To undo**: `supabase/rollbacks/015_deposit_50_rollback.sql` puts back the functions of 014. Run it before the 014 rollback, which is before the 013 rollback. Then set `HOURLY_DEPOSIT_EGP` in `src/lib/booking/sessions.ts` back to 100.

Left as they are, on purpose: the check of 011 that an hour price is at least 100 (it only stops a price below 100, and nobody asked for one) and the old column `studios.deposit_egp` (nothing reads it).

## Who writes bookings, sessions and balance

Locks are listed in the order they are taken. "Row" means `FOR UPDATE`.

| # | Operation | Who | Locks, in order |
|---|---|---|---|
| W1 | `booking_expire_overdue` (job, page reads, and inside W2 and W3) | System | Overdue booking rows, skipping locked ones; then their sessions by trigger |
| W2 | `booking_create` | Customer | Customer → studio → **W1** → new rows (indexes and the overlap rule can wait). Before 014, W1 came first |
| W3 | `booking_pay_with_balance` | Customer | Customer → studio → **W1** → price row (shared) → wallet row → new rows. Before 014, W1 came first |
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
| W2/W3 + W2/W3 over an overdue hold | Both answered, one booking | E (Gap 1, with 014) |
| W2 or W3 waiting for the studio lock while a hold is overdue | It holds no unsaved change to that hold | E (with 014) |
| W2 or W3 waiting across the hour's start | Refused: hour in the past | E (Gap 2, with 014) |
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

`scripts/mutation-check.ts` removes one guard from the temporary server and runs the race tests until one fails. Two test groups are left out of the check of the older guards, because they use a booking lock to force the order: removing that lock would fail them without showing any harm. With a guard removed, a call that no longer waits goes on, so the test judges what it did.

**Latest full run, with migration 014 and all the tests: 24 of 33 guards make a test fail when removed; 9 do not.** With nothing removed, every test passed.

- **30 older guards: 21 caught, 9 not.** An earlier full run gave 18 and 12. Three of the 12 were locks with a job no test checked: both locks of the balance cancellation, and the wallet lock of the entry trigger. A forced-order test was added for each (the last also showed a missing pair, W11 with W3).
- **3 guards of 014: all caught**, by the two groups left out above, whose locks these changes do not touch:

| Change taken back | What happened |
|---|---|
| `booking_create`: expiry above the locks again | Deadlock |
| Payment: expiry above the locks again | Deadlock |
| `booking_create`: no second check of the start | The started hour was reserved |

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

That list is for 001 to 012. After 013, 014 and 015, only the two function lines named in "Running 013 and 014" and "Running 015" differ from it (checked on the in-process database up to 014; 015 changes the same two functions).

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
