# Phase 5 validation: book and pay from the balance

**Date**: 2026-11-30. Covers T058 to T063. The code is AI-authored (Claude Code) under the Principle I exception for feature 009. A security review is required before release (T077).

## What was built

- `getBalanceQuote` and `payWithBalance`. The owner comes from the signed-in session. The browser's total is only compared with the database's price.
- A balance box inside the booking dialog, shown only while `WALLET_ENABLED=true`. With the wallet closed the dialog is unchanged.
- The confirmation email of a balance booking: amount paid, balance right after the payment, what a cancellation returns.
- Every screen that shows a booking says how it was paid. A balance booking has no deposit or receipt wording.
- Until Phase 7 the site cannot cancel a balance booking: no cancel link, and the cancel page, the dialog and the email say so. T069 removes this. They tell the customer to contact the studio, but the studio has no screen for it either: until Phases 7 and 8, nobody can reverse a balance payment through the site. Only the owner can, by hand in the SQL Editor.

## Decisions made while building

| Decision | Cost if it is wrong |
|---|---|
| No cancel link for a balance booking, and the cancel page says it is not available. The old screen would promise an InstaPay refund the database refuses | A customer cannot cancel such a booking on the site yet |
| Reading the chosen hours and the customer's contact details is shared by both ways of paying (`booking/order-input.ts`) | The receipt flow shares code that wallet work changes |
| After a lost answer the booking is looked up by request id, and reported as paid only for the same customer, hours and total | "Unknown" is shown where it succeeded |
| The dialog's "Deposit" and "12 hours" rows stay; the box says "full price" and a divider marks the InstaPay way. With the wallet closed the dialog is unchanged | A customer may read the deposit row as part of paying from the balance |
| The server sends only the text templates and the browser fills them. No balance is rendered on the server, because the booking page can be cached | Placeholders are filled by the app's own helper, not by next-intl |
| One field, `paidFromBalanceEgp` (empty for a receipt booking), tells every screen how a booking was paid | A third way of paying would need a new field |
| Dashboard counts are unchanged; the cards say which bookings they count and list rows label the amount | No money totals are split; the dashboard shows none |
| Review, set aside: the email is not awaited (older pattern, left for Phase 9) | An email can be lost on a serverless host |
| Review, set aside: email delivery and look (already an open owner item) | A broken layout is found late |
| Review, set aside: the quoted price against the database's price (the database checks again) | No money effect |
| Review, set aside: the tone of the Arabic texts (for the owner to read) | Wording to change |
| Review, set aside: the new test files were not read line by line by the reviewer. Each was seen failing first; two guards were checked by removing them | A weak test goes unnoticed |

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
