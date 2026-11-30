# Contract: Screens, Server Actions and Emails

Every server action checks the signed-in user on the server. Admin actions also check the admin role. No action accepts a price, balance or customer id that decides money from the browser; the expected total and accepted return are only compared.

## Server actions

| Action | Who | Purpose |
|---|---|---|
| `getMyWallet` | customer | Balance, history (newest first), waiting or latest decided top-up |
| `submitTopUp` | customer | Amount and receipt file. Checks the file, stores it privately, then calls the database. Removes the file if the call is refused |
| `getBalanceQuote` | customer | For chosen hours: hourly price, total, balance, balance after, missing amount, deadline if paid now, late-cancellation cost |
| `payWithBalance` | customer | Chosen hours, expected total, request id |
| `getCancellationPreview` (extended) | owner | For balance bookings: amounts returned and kept now |
| `cancelBooking` (extended) | owner | For balance bookings: accepted return amount; no refund destination |
| `getTopUpQueue` | admin | Waiting requests, oldest first, with a short-lived receipt link |
| `approveTopUp`, `rejectTopUp` | admin | Decide one request |
| `getCustomerWallet` | admin | One customer's balance and history |
| `payBackBalance` | admin | Amount, transfer reference, reason, request id |

## Screens (Arabic RTL and English LTR, logical CSS only)

| Route | Content |
|---|---|
| `/[locale]/wallet` | Balance; the waiting or latest decided request; and, with no request waiting, the top-up form: the balance terms first (FR-011), then InstaPay details, amount and receipt upload (owner request, 2026-11-30). History with links to bookings (US5) |
| `/[locale]/wallet/top-up` | Sends old links to `/[locale]/wallet` |
| Booking summary dialog (existing) | Price, balance and balance after. "Pay from balance" when it covers the total; otherwise the missing amount, "Top up" and the receipt flow. A note that a waiting top-up holds no hours |
| `/[locale]/booking/[bookingId]/cancel` (existing) | For balance bookings: returned and kept amounts, no refund fields |
| `/[locale]/bookings` (existing) | Shows how each booking was paid, and the cancel link |
| `/[locale]/admin/top-ups` | Queue, receipt viewer, approve with the transfer reference (the amount is the request's own, FR-008), reject with reason |
| `/[locale]/admin/wallets/[customerId]` | Balance, history, pay back |
| Navigation and home hub | "My Balance" for signed-in users; "Top-ups" for admins |

Admin dashboard figures must say whether they count deposits, balance payments or both.

## Emails

| Type | To | When | Must state |
|---|---|---|---|
| `admin_topup_requested` | studio admin (English) | Request created | Customer, stated amount, link to the queue. No receipt or receipt link |
| `customer_topup_approved` | customer | Approved | Amount added, new balance |
| `customer_topup_rejected` | customer | Rejected | Reason, link to top up again |
| `customer_confirmed` (extended) | customer | Balance payment | Amount paid, new balance, cancellation terms |
| `customer_cancelled_refundable` / `_forfeited` (extended) | customer | Balance booking cancelled | Amounts returned to the balance and kept |

Email rules of `006` apply: sending never fails or undoes an action.
