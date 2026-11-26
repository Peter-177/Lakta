# Contract: Database Functions

Server only: no public or signed-in database role may run them. Each runs in one transaction and returns `{ ok: true, ... }` or `{ ok: false, error }`. A refusal changes nothing. Identity and admin role are checked by the server before the call; the function still checks ownership.

| Function | Inputs | Success | Refusals |
|---|---|---|---|
| `wallet_topup_request` | customer (id, name, email, language), declared amount, receipt file facts | `topup_id` | `INVALID_AMOUNT`, `TOPUP_PENDING` (+ `existing_topup_id`) |
| `wallet_topup_approve` | top-up id, admin id, received amount, transfer reference | `balance_egp` | `NOT_FOUND`, `ALREADY_DECIDED`, `INVALID_AMOUNT`, `REFERENCE_REQUIRED`, `REFERENCE_USED` |
| `wallet_topup_reject` | top-up id, admin id, reason | none | `NOT_FOUND`, `ALREADY_DECIDED`, `REASON_REQUIRED` |
| `booking_pay_with_balance` | studio, customer (id, name, email, phone, language), hour starts, expected total, request id | `booking_id`, `reference_code`, `total_paid_egp`, `balance_egp` | `STUDIO_NOT_FOUND`, `FRIDAY_CLOSED`, `INVALID_SLOT_TIME`, `SLOT_IN_PAST`, `SESSION_TOO_SHORT`, `TOO_MANY_HOURS`, `MISSING_PHONE`, `SLOT_CONFLICT`, `PRICE_CHANGED` (+ `total_egp`), `INSUFFICIENT_BALANCE` (+ `balance_egp`, `total_egp`) |
| `booking_cancel_balance` | booking id, customer id, accepted return amount, reason (optional) | `returned_egp`, `kept_egp`, `balance_egp` | `BOOKING_NOT_FOUND`, `NOT_AUTHORIZED`, `BOOKING_NOT_CONFIRMED`, `NOT_BALANCE_BOOKING`, `SESSION_STARTED`, `AMOUNTS_CHANGED` (+ new amounts) |
| `wallet_pay_back` | customer id, admin id, amount, transfer reference, reason, request id | `balance_egp` | `INVALID_AMOUNT`, `INSUFFICIENT_BALANCE`, `REFERENCE_REQUIRED`, `REFERENCE_USED`, `REASON_REQUIRED` |

`booking_pay_with_balance` and `wallet_pay_back` also refuse with `INVALID_REQUEST` (no request id) and `REQUEST_ALREADY_USED`.

**Repeats**: `booking_pay_with_balance` and `wallet_pay_back` called again with the same request id by the same person return the first result and change nothing. "The same" means the same hours and total for a payment, and the same customer, admin, amount and reference for a pay-back. Anything else with a used request id is refused with `REQUEST_ALREADY_USED` (a payment adds `booking_id` only for the customer who owns it).

**Helpers** (server only):

| Function | Returns |
|---|---|
| `booking_balance_cancellation(total, kept if late, deadline, at)` | `outcome`, `returned_egp`, `kept_egp` at the moment `at` |
| `booking_free_cancellation_deadline(paid at, first start)` | The deadline, or NULL when there is no window |
| `wallet_clean_reference(text)` | The reference as it is stored and compared, or NULL when blank |

**Required change to an existing function**: `booking_cancel` (receipt bookings) must refuse a balance booking with `NOT_RECEIPT_BOOKING`. Without this it would create an InstaPay refund for money that belongs in the balance.

**Direct writes**: the application role has no insert, update or delete on `wallets`, `wallet_entries` or `wallet_topups`. Only these functions write them.
