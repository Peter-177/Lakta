# Phase 7 validation: cancelling a balance booking

**Date**: 2026-11-30. Covers T067 to T069 and T071 (User Story 4). The code is AI-authored (Claude Code) under the Principle I exception for feature 009. A security review is required before release (T077).

## What was built

- The cancel screen of a balance booking shows what was paid, what returns to the balance now, what is kept, and which window applies. It asks for no InstaPay account. The button names the amount.
- The amounts come from `booking_balance_cancellation`, the database function the cancellation itself uses.
- If the amounts change before the confirmation, nothing is cancelled; the new amounts appear and need a new confirmation.
- After a lost answer the saved booking is checked. No second email is written when the cancellation already has one. When the outcome cannot be known, the customer is sent to My Bookings.
- A cancelled balance booking is no longer labelled "refundable" or "non-refundable". My Bookings and the booking page show both amounts. The admin booking page says not to send anything by InstaPay.
- The two cancellation emails of a balance booking state the returned and kept amounts.
- The "cannot cancel on the site yet" lines are gone, and My Bookings offers the cancel link.
- Receipt cancellation is unchanged.

## Automated checks

| Check | Result |
|---|---|
| Unit and component tests (`npx vitest run`) | 894 passed |
| Concurrency tests (`npm run test:db`), including two cancellations of one booking | 31 passed |
| Type check; ESLint on the changed files | Passed |
| Production build | Passed |

`tests/unit/booking/cancel-balance.test.ts` uses the real database functions. It runs Quickstart 7 and 8 with the balances written there (900, then 700, with no InstaPay refund record) and covers the five acceptance scenarios of User Story 4.

## Review

A separate read-only review: no critical issue, 2 important (a second email after a lost answer; refusals with no next step), 5 minor. Both important ones were fixed with tests that failed first. One minor was wrong: it said the new email lost a booking link that the receipt cancellation email has, and that email has none. The reviewer ran four of the test files only, and did not read the new tests line by line.

## Checks against the development database (read only)

- `booking_balance_cancellation` answered through the real API with the app's arguments: full return before and at the deadline; 300 of 600 returned 1 ms after it and with no window.
- The new read of email records answered (no rows for an unknown booking).
- `booking_cancel_balance` was **not** called. Its argument names were accepted by the real API in the checks of 011 (`stage2-validation.md`).
- Local server, Playwright Chromium, Clerk test session of the test customer: My Bookings in both languages showed the four old receipt bookings with their old labels and no cancel link (none is confirmed and ahead); the cancel page of an unknown booking said "not found". No browser error; no POST.
- **With made-up screen markup put into the open page in the browser only**: the balance cancel screen read correctly in Arabic at 390 px (window closed) and in English (inside the window), with no sideways scrolling. This was a still picture: no button worked.

## Not proven

- **No balance booking exists on the Supabase project**, so no real cancellation has run and the screen has not been seen with real data. This needs a top-up, an approval and a payment first, and their rows are permanent.
- The receipt cancel screen in a browser (no confirmed booking is ahead); it is covered by tests.
- The cancellation emails in an inbox.
- Browsers other than Chromium.

## Decisions made while building

| Decision | Cost if it is wrong |
|---|---|
| Cancelling an existing balance booking ignores `WALLET_ENABLED` (link, page and action alike): it only returns money already paid and frees the hours | With the wallet closed, the money returns to a balance whose page is hidden |
| The cancel screen asks the database for the amounts instead of repeating the rule in the app | One more database call per view |
| Labels and amounts changed on every screen showing a cancelled balance booking, beyond the files T069 names: the old labels were false, and "refundable" could lead the studio to pay twice | More changed than asked |
| The email and the cancel screen state returned and kept, not the new balance (the contract asks for those two) | The customer opens "My Balance" to see the total |
| Receipt cancellation stays as it was (T067), including its weak handling of a lost answer | That older weakness stays |
| No email to the studio about a cancellation: no requirement asks for one, and receipt cancellation sends none | The studio learns of freed hours from its screens only |

## Small findings left open

- Whether the cancellation was inside the window is worked out from "nothing kept". It holds while a late cancellation always keeps something.
- Customer status "ملغي" and admin label "ملغى" are spelled differently.
- The My Bookings badge says only "Cancelled"; the line below it gives the amounts.
- The preview trusts that a balance booking has a paid total (the database sets it).
- The balance cancellation email has no link to the booking and no new balance (the receipt cancellation email has no link either).
- The check for an existing email can run before the first request has saved its record, so a second copy is still possible in that short moment.
- A receipt cancellation whose answer is lost shows a general error and sends no email (older behaviour).
