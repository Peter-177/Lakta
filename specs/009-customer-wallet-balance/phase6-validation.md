# Phase 6 validation: balance history

**Date**: 2026-11-30. Covers T064 to T066 (User Story 5). The code is AI-authored (Claude Code) under the Principle I exception for feature 009. A security review is required before release (T077).

## What was built

- "My Balance" lists every change, newest first: what it was, "Added" or "Taken" with the amount, the balance after it, the Cairo time, the reason of a payment back, and a link to the booking of a payment or a return.
- The list is below the top-up form; a link in the balance box leads to it. With no changes it says so.
- The customer gets no account id and no studio transfer reference.

## Automated checks

| Check | Result |
|---|---|
| Unit and component tests (`npx vitest run`) | 818 passed |
| Concurrency tests (`npm run test:db`) | 31 passed |
| Type check; ESLint on the changed files | Passed |
| Production build | Passed (run before the last change, which touched one test file only) |

The history tests make every entry with the real database functions. The three acceptance scenarios of User Story 5 are covered by these tests: the entries add up to the shown balance; a payment or return links to its booking; another customer's money and bookings never appear.

One full run had 1 failure in an older test (waiting-queue order, from Phase 2D). The test database gave two requests the same time in 2 of 100 probed pairs, and a tie is ordered by random id. The test was fixed in its own commit.

## Review

A separate read-only review: no critical and no important issue, 4 minor. It read the new history tests only in part.

## Checks against the development database (read only)

- The two reads behind the history answered through the real API: the booking references of the test customer (4 rows, 4 with a code) and of an unknown customer (none); the history (no rows).
- Local server, Playwright Chromium, Clerk test session of the test customer: `/ar/wallet` at 390 px and `/en/wallet` showed the empty history in both languages, no "see your history" link, no browser error. Nothing was submitted.
- **With made-up entries put into the open page in the browser only** (nothing written anywhere): the four kinds of entry read correctly in Arabic at 390 px and in English, booking references stayed left to right, no horizontal scrolling.

## Not proven

- **No real history entry has been seen**: the wallet tables have no rows. This needs a top-up and an approval first, and their rows are permanent.
- Following a booking link from a real entry.
- Browsers other than Chromium.

## Decisions made while building

| Decision | Cost if it is wrong |
|---|---|
| The balance shown is the balance after the newest entry, from the same read as the list, so the two cannot disagree. `getMyWallet` no longer reads `wallets`; the payment quote and the payment still do | If the stored balance ever differed from the history (the database prevents it), this page would show the history's number |
| The customer sees no studio transfer reference, also for a payment back. User Story 5 lists date, amount, reason and resulting balance | The customer cannot find a payment back in their InstaPay app by its reference |
| Booking reference codes come from a second plain read, not from a new embedded query | All of a customer's bookings are read to name a few |
| The history is below the top-up form, with a link to it | It is far down on a phone |
| A word gives the direction, with no plus or minus sign, because a sign can move in right-to-left text | Less compact |
| Review, set aside: showing the payment-back reason to the customer (User Story 5 asks for the reason; the admin screen that writes it, Phase 8, must say the customer reads it) | The studio writes something meant to stay internal |
| Review, set aside: limits on a very long history (the specification sets none) | A very long page |
| Review, set aside: the flaky-test fix was outside its range (cause proven with a probe; the full run passed after it) | None to the app |
| Review, set aside: phones and browsers (checked here with Chromium, with made-up entries) | A layout problem is found late |

## Small findings left open

- A history of more than 1000 entries that gains one while it is being read would repeat a row.
- An entry type with no message would fail the page. The database allows only the four types that have one.
- All of a customer's bookings are read to find a few reference codes.
- Nothing near the two balance reads says that the database keeps them equal.
