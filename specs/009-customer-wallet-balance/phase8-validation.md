# Phase 8 validation: the admin pays balance back

**Date**: 2026-11-30. Covers T072 to T074 (User Story 6). The code is AI-authored (Claude Code) under the Principle I exception for feature 009. A security review is required before release (T077).

## What was built

- `/[locale]/admin/wallets/[customerId]`: the customer's name and email, the balance, the history (with admin booking links, the reference of each payment back and who recorded each admin change) and the pay-back form.
- The form says to send the money by InstaPay first and that the site sends nothing. It says the customer reads the reason. It records only from a confirmation step that repeats the customer (name and email), the amount, the balance now and after, the reference and the reason, and says the record cannot be changed on the site.
- If the balance changes while the confirmation is open and the page is read again, the record button goes away.
- After an unknown outcome the whole form is locked. A retry is the same request, so it cannot be recorded twice.
- The page is reached from each waiting top-up, from a booking, and from a new list of customers with money on the top-ups page.
- `payBackBalance`, `getCustomerWallet` and `getCustomerBalances` check the admin role. They work with the wallet closed.
- The customer's pages are unchanged and still offer no way to take money out.

## Automated checks

| Check | Result |
|---|---|
| Unit and component tests (`npx vitest run`) | 978 passed |
| Concurrency tests (`npm run test:db`), including a pay-back against a payment | 31 passed |
| Type check; ESLint on the changed files | Passed |
| Production build | Passed |
| Message keys, all levels, Arabic against English | 259 each, none missing |

The concurrency tests, type check and ESLint ran before the last change (the position of the email on the confirmation); after it, all unit and component tests, the build, and the type check and ESLint of that file ran again. `npm run i18n:check` compares top-level keys only, so the nested keys were compared separately.

`tests/unit/admin/pay-back.test.ts` uses the real database functions. It runs Quickstart 10 and 11 and covers the three scenarios of User Story 6 (the third together with a test of the customer page).

## Review

A separate read-only review: no critical issue, 3 important, 5 minor. It ran the two new test files only, did not read them closely and did not reopen the specification.

- Important 1 said the customer types the name shown to the admin. That is wrong: the server takes it from the Clerk account. It is still only the first name, so the email was added to the confirmation.
- Important 2 (old balance on an open confirmation) and 3 ("the balance is now" after a repeated request) were fixed.
- One minor was wrong: it said the tests of the actions mock the database. `pay-back.test.ts` runs the real functions.

## Real use of the wallet on the development database

**Not run by Claude.** While this phase was being built, the wallet was used on the development database from an account that is neither the Clerk test customer nor the admin: one top-up of 600 was sent (15:48 UTC) and approved by the studio admin account (15:50 UTC). Read only afterwards: one approved request, one history entry, a balance of 600, and the two top-up emails recorded as sent. That is the first real run of Quickstart 1 and 3 on Supabase. How the screens behaved while it was done was not observed, and the inbox was not checked.

## Checks against the development database (read only)

- The three new reads answered through the real API: customers with money (1), names on approved requests (1), the entry of an unused request id (none).
- Local server, Playwright Chromium, Clerk test session of the studio admin, with every POST to the app blocked in the browser (none was attempted):
  - the top-ups page listed the one customer with money; their page showed 600 and the real history entry, in Arabic at 390 px and in English, with no sideways scrolling and no browser error;
  - the form was taken to its confirmation step, which runs in the browser only; the record button was never pressed;
  - the admin page of a booking of the test customer linked to their balance page, which said there is none; an unknown address said the same.
- Names, emails and account ids were replaced before text or pictures were taken. The first run missed the name on the confirmation step; that picture was deleted and the run repeated with the fix.
- After the checks the wallet rows were the same as before them.
- `wallet_pay_back` was **not** called. Its argument names were accepted by the real API in the checks of 011 (`stage2-validation.md`).

## Not proven

- **No real payment back has been recorded**, so recording, the success and locked screens, and the customer seeing the entry are covered by tests only.
- The customer's own history page with a real entry.
- The sign-in redirect of the new page in a browser for a customer or a visitor (covered by a test).
- Browsers other than Chromium.

## A limit of the process

The studio sends the money first and records it afterwards (FR-023). Nothing holds the balance in between. If the customer books from the balance during that time and less is left than was sent, the database refuses the record. The studio has then sent money the site cannot record in full. No requirement asks for a hold; this is for the owner to decide before release.

## Decisions made while building

| Decision | Cost if it is wrong |
|---|---|
| A list of customers with a balance was added to the top-ups page, beyond the two links of T074: without it a customer who added money and never booked could not be found (FR-024) | One extra list |
| Paying back ignores `WALLET_ENABLED`, like the admin top-up decisions | An admin can record a payment back while the customer side is closed |
| No email about a payment back: the contract lists none, and a new email type needs a remote migration | The customer learns of it from the InstaPay transfer and "My Balance" only |
| The admin history is its own component, with its own wording, admin links, references and who recorded each change | A second list to keep |
| One request id for each amount and reference, as the database compares a repeat; the form is locked after an unknown outcome because the reason is not compared | The admin must reload the page to change anything then |
| The name and email come from the customer's latest top-up; an id with no top-up and no history is shown as having no balance | A mistyped address and a customer who never added money get the same message |
| Review, set aside: whether a payment back needs a notice to the customer. No requirement asks for one (the emails are listed in FR-025) | As for the email decision above |
| Review, set aside: the admin history's own wording | As for the history decision above |
| Review, set aside: the database function, which was not changed | None from this phase |
| Review, set aside: phones and browsers (checked here with Chromium at 390 px and desktop) | A layout problem is found late |

## Small findings left open

- The new list shows only customers with money. After everything is paid back to a customer who never booked, their history can be reached only by typing the address (FR-024 says any customer).
- "Recorded by another admin" shows the account id, not a name.
- In the locked state, "Reload the history" refreshes the list but the form stays locked until the whole page is reloaded (the message says so).
- The list header takes the name from approved requests and the customer page from the latest request, so they could differ if the account name changed between two requests.
- The customer page and the list read every history entry or approved request, with no paging.
- If the page cannot be read when the history is reloaded, the form and its locked request are lost. The same reference is then still refused if it was recorded.
