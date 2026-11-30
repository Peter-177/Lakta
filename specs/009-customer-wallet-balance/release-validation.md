# Release validation (T076, T078)

**Date**: 2026-11-30. **State: not complete.** Most quickstart scenarios have not run on the Supabase project, and there is no legal or accounting answer yet.

## Quickstart scenarios on the Supabase project (T076)

Scenarios are in [quickstart.md](./quickstart.md). All 13 are covered by automated tests on a test database, except the live layout part of 13. This table is about the Supabase project only.

| # | Scenario | On Supabase |
|---|---|---|
| 1 | Send a top-up | **Ran by the owner** (see below): one request with a receipt, 600 and not the 900 written in the scenario; the studio email is recorded as sent |
| 2 | A second top-up while one waits | Not run |
| 3 | Approve with a reference | **Ran by the owner, on the earlier screen** that asked for the amount (600, as stated): one history entry, balance 600, customer email recorded as sent. The screen without an amount has not run there |
| 4 | Reuse a reference | Not run |
| 5 | Pay for 2 hours from the balance | Not run |
| 6 | Balance too small | Not run |
| 7 | Cancel inside the free window | Not run |
| 8 | Cancel with no free window | Not run |
| 9 | Price changes while the summary is open | Not run. It also needs the studio's price changed for a moment |
| 10 | Pay back more than the balance | Not run |
| 11 | Pay back the balance | Not run |
| 12 | Open another customer's data as a customer | **Run by Claude, passed** (below) |
| 13 | 1 to 8 in Arabic | Not run. Screens were looked at in Arabic during each phase, some with made-up data: see the phase records |

**Why 2, 4 to 11 and 13 have not run**: they write money rows that nobody can remove from the site, so they need the owner's permission, which asking to start this phase did not give.

### The real top-up

The owner confirmed on 2026-11-30 that this was their own test. Read only: a request sent at 15:48 UTC, approved by the studio admin account at 15:50 UTC. How the screens behaved was not observed, and the inbox was not checked.

### Scenario 12

Local server, Playwright Chromium, every POST to the app blocked (none was attempted). Ids were read with the server key and not printed. Signed in as the Clerk test customer, then signed out.

| Tried | Customer | Visitor |
|---|---|---|
| Another account's booking: payment, upload and "sent" pages | Sent to the home page; its reference never shown | Sent to sign in |
| Its cancel page | "Not authorized" | Sent to sign in |
| Admin top-ups, another customer's balance page, admin booking page, dashboard, refunds, review queue | Sent to the home page; no email shown | Sent to the home page; no email shown |
| "My Balance" | Own page (it takes no customer id) | Sent to sign in |
| A top-up receipt and a booking receipt, without a signature | 403, empty | 401, empty |
| The same two **with a correctly signed admin link**, as if it had leaked | 403, empty | 401, empty |
| The two scheduled jobs without their secret | 401 | 401 |

Server actions cannot be called by hand from a browser in the same way; their refusals are covered by tests.

## Other release checks

| Check | Result |
|---|---|
| Unit and component tests | 1027 passed (2026-11-30, with migrations 013 and 014 on the test database) |
| Concurrency tests (`npm run test:db`) | 63 passed |
| Type check; ESLint on the changed files | Passed. ESLint on all of `src` and `tests` was not run again; older files had errors on 2026-11-30 |
| Production build | Passed after the last change to the app code (`af2d5e4`); migration 014 changed none |
| Message keys at every level, Arabic against English (`npm run i18n:check`) | 256 in each |
| Accessibility (axe, critical and serious) on the wallet screens | No violation. jsdom does not judge contrast or layout |
| Security review | [security-review.md](./security-review.md): the High finding is fixed in code and **open until migration 013 runs on Supabase**. Migration 014 has not run there either ([concurrency-edge-cases.md](./concurrency-edge-cases.md)). No independent review has run |

## Legal and accounting answer about holding customer money (T078, owner)

No answer yet. Write it here when there is one.
