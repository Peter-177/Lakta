# Stage 1 validation (T030)

**Date**: 2026-11-26. **Run by**: Claude Code, at the owner's request.

## Setup

- The app ran with `npm run dev` on `localhost:3000`, against the development Supabase project with migrations 001 to 010.
- Browser: the project's Playwright Chromium, headless, 1280 x 900, Cairo time zone.
- Users: a new test customer in the Clerk development instance (first name `E2E`), and the studio's existing admin account. Both signed in with Clerk test sessions, so **the sign-in and sign-up screens were not tested**.
- Receipts were generated images marked "TEST IMAGE". No money was sent.
- Emails went to `EMAIL_OVERRIDE_RECIPIENT`.

## Results

| Check | Arabic | English |
|---|---|---|
| Calendar reads availability; hours already started today are not offered | Passed | Passed |
| Book, with the correct deposit (100 EGP per hour) | Passed: 2 sessions on 2 days, 500 EGP | Passed: 1 session, 200 EGP |
| Phone typed with Arabic digits is saved with Western digits | Passed | Not tried |
| Payment page shows the InstaPay destination, recipient name and 12-hour countdown | Passed | Passed |
| Upload a receipt | Passed | Passed |
| Admin queue and review page show the receipt from private storage | Passed | Passed |
| Reject with a reason; the customer sees it; upload again | Passed | Not tried |
| Confirm | Passed | Passed |
| Cancel before the free deadline, with an InstaPay account for the refund | Passed | Not tried |
| Cancel after the free deadline, deposit kept, no account asked for | Not tried | Passed |
| A second order while one is unpaid is refused | Not tried | Passed |
| Held hours are not offered again | Not tried | Passed |
| Admin dashboard lists the 3 test orders with the right states | Passed | Not tried |

**Expiry**: the deadline of one unpaid test order was moved into the past with SQL, and no page was opened afterwards. The job inside Supabase (008) expired it 2 seconds later, released its session and wrote a `system` audit record. The real 12-hour wait was not run.

**Refund record**: the pending refund appeared on the admin refunds page with the amount and the customer's account. **That page has no button to record it**, so Claude called `refund_complete` over the Supabase MCP tool with the reference `TEST - NO MONEY SENT`. The page then showed no pending refund, and the booking history showed the record. The app's `markRefundComplete` action is covered by automated tests only.

**Emails**: 8 of 8 were accepted by Resend (`sent`): admin upload notice x3, rejection x1, confirmation x2, refundable cancellation x1, forfeited cancellation x1, each in the language of its booking. **Delivery to the inbox and the look of the emails were not checked.**

**Access rules**

- The admin opened a receipt: 200, `private, no-store`. The same link with an altered signature: 403.
- The same valid link opened by the customer: 403. Signed out: 401.
- The customer asking for the admin queue, dashboard, refunds and booking pages was sent to the home page and saw no booking data.
- Signed out, the payment page led to sign-in and showed no booking data.
- Both cron addresses answered 401 without the secret.

No browser console errors, page errors or failed requests to the app were recorded in the steps that completed. A few script steps first failed because the script looked for the wrong button names; they were corrected and run again. The server log had no errors.

## Problems found (they were there before the move to the database)

1. **The customer has no way to reach the cancel page.** "My bookings" has no cancel link; the page opens only by its address.
2. The admin refunds page cannot record a completed refund.
3. On the Arabic cancel page, the deadline names the time zone as Eastern European Standard Time followed by Cairo, which is confusing, and the deposit line uses Western digits while the rest of the page uses Arabic digits.

## Fixes to these problems (2026-11-26)

Code written by Claude Code at the owner's request. No database function, migration or server action changed.

1. "My bookings" links to the cancel page for a confirmed booking whose first session has not started (T070).
2. The refunds page has a "Record refund" form on each pending refund. It warns that it sends no money and cannot be undone, requires the transfer reference, and calls the existing `markRefundComplete` action.
3. The deadline names only Cairo time, in the app and in the emails that use the same formatter. The Arabic deposit line uses Arabic digits.
4. Found while reviewing the cancel form: its example and error message asked for `name@instapay`, which the rule in `005` FR-008 refuses. The wording now asks for a mobile number or the username without `@instapay`. The rule did not change.

**Browser run** (booking `LK-DA0EDB`): book, upload, confirm; the cancel link appeared on "My bookings"; `someone@instapay` was refused; the cancellation with a mobile number succeeded; the admin recorded the refund from the page with the reference `TEST - NO MONEY SENT`. In the database the booking is `cancelled_refundable`, its session is released, the refund is `completed` and the 3 emails are `sent`. At 390 px wide, "My bookings" (Arabic) and the open refund form (English) had no horizontal scrolling.

After that run, two details were corrected and checked by automated tests only: the "enter the reference" message now clears when the admin types and has no "Refresh" link, and `@instapay` is isolated to display left to right in Arabic.

Automated checks: 347 of 347 tests, type check, lint of the changed files and production build passed.

The cancel page was reviewed for receipt-paid orders only. T069 stays open until balance payment exists.

## Test data left in the development project

4 bookings of the test customer (`LK-DD2C1B` and `LK-DA0EDB` cancelled and refund recorded, `LK-937AB2` cancelled and forfeited, `LK-A51454` expired), 4 receipt files, their audit and email records. No session is active, so no hours are blocked, and no refund is pending. Clear this data before real customers use the project.

## Not covered

- Sign-in and sign-up screens, phone-sized screens, and browsers other than Chromium.
- Two people acting at the same moment on Supabase (concurrency is tested on a local PostgreSQL only).
- The email retry job and the expiry address called with a real `CRON_SECRET` (it is not set).
- The security review required before release.
