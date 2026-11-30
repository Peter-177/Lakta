# Phase 5 validation: book and pay from the balance

**Date**: 2026-11-30. Covers T058 to T063. The code is AI-authored (Claude Code) under the Principle I exception for feature 009. A security review is required before release (T077).

## What was built

- `getBalanceQuote` and `payWithBalance`. The owner comes from the signed-in session. The browser's total is only compared with the database's price.
- A balance box inside the booking dialog, shown only while `WALLET_ENABLED=true`. With the wallet closed the dialog is unchanged.
- The confirmation email of a balance booking: amount paid, balance right after the payment, what a cancellation returns.
- Every screen that shows a booking says how it was paid. A balance booking has no deposit or receipt wording.
- Until Phase 7 the site cannot cancel a balance booking: no cancel link, and the cancel page, the dialog and the email say so. T069 removes this.

## Automated checks

| Check | Result |
|---|---|
| Unit and component tests (`npx vitest run`) | 795 passed |
| Concurrency tests (`npm run test:db`) | 31 passed (run before the last commit, which changed only screen and email text) |
| Type check, production build | Passed |
| ESLint on the files changed in this phase | Passed. A run on all of `src` and `tests` still reports 11 errors and 4 warnings in files this phase did not change |

Quickstart 5, 6 and 9 and the payment races are covered by these tests only.

## Review

A separate read-only review of the first four commits: no critical issue, 1 important, 3 minor. It did not read the new test files line by line.

- **Important, fixed**: the dialog and the email stated what a cancellation returns, while the site cannot cancel a balance booking yet. Both now say so. Seen failing first.

## Read-only check in a browser, on the development database

Local server, Playwright Chromium, Clerk test session of the test customer (balance 0). Nothing was paid, booked or submitted.

- The booking dialog for 3 hours in Arabic, English, and Arabic at 390 px: full price 600, balance 0, 600 missing, no pay button, a link to "My Balance", the InstaPay button below. Correct direction, no horizontal scrolling, no browser error.
- This was run before the review fix. The line the fix added appears only when the balance covers the price.

## Not proven

- **No payment has run on Supabase.** The pay button, the balance-after numbers, the confirmation page, the email and the admin screens of a real balance booking have never been seen with real data. This needs a top-up and an approval first, and their rows are permanent.
- The confirmation email has not been sent or looked at in an inbox.
- Browsers other than Chromium.

## Small findings left open

- Pressing Enter in the phone field sends the InstaPay form, also when the balance button is shown.
- The hint under the phone field mentions the InstaPay receipt also when paying from the balance.
- The dialog's "Deposit" and "12 hours" rows stay above the balance box; they belong to the InstaPay way only.
- Sending the same payment request again sends the confirmation email again. No money moves.
- If the confirmation email cannot be built right after a payment, nothing is logged, so it is not retried (the receipt flow does the same).
- The email is sent without being awaited, so a serverless host could lose it (older pattern).
- `getBalanceQuote` does not check the studio id format; a bad id reads as "could not check your balance".
- The balance email takes the kept amount from `deposit_amount_egp` with a fallback of 0. The column cannot be empty today.
