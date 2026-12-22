# Data Model: Customer Wallet Balance

**Spec**: [spec.md](./spec.md) | **Research**: [research.md](./research.md)

All times are `timestamptz` in UTC. All amounts are whole Egyptian pounds (`integer`). Clerk user IDs are `text`. Every new table has row level security enabled with no policies: only the server reaches it.

## Foundation: hourly, multi-session orders (migration 009)

### `booking_sessions` (new)

| Field | Rule |
|---|---|
| `id` | uuid, primary key |
| `booking_id` | required, belongs to `bookings` |
| `studio_id` | required |
| `start_utc`, `end_utc` | end after start; whole hours; at least 2 hours |
| `is_active` | true while the booking is `awaiting_payment`, `proof_uploaded` or `confirmed` |

- **Overlap rule**: no two active sessions of one studio may overlap. Ranges include the start and exclude the end, so back-to-back sessions are allowed.
- `is_active` follows the booking status automatically in the database, so no function can forget it.

### `bookings` (changed)

- `slot_start_utc` is the first session's start, `slot_end_utc` the last session's end, `operating_day_date` the first session's operating day.
- `deposit_amount_egp` is 50 per booked hour (100 before migration 015, 2026-12-02; older bookings keep 100).
- `idx_unique_active_studio_slot` is removed, replaced by the overlap rule.
- Each existing row gets one session during the migration.

The booking functions of 007 change to take a list of hour starts and to apply the `002` amendment: 20-hour limit, at least 2 hours per session, one unpaid order per customer, unlimited rejections.

## Email log alignment (migration 010)

Needed in Stage 1, when the email records move to the database.

- `notification_logs`: add `recipient_email`, `subject`, `customer_locale`, `updated_at`.
- Statuses used by the code are `pending`, `sent`, `failed` with `is_retry_eligible`. The retry index is rebuilt to match.

## Wallet (migration 011)

### `studios` (changed)

| Field | Rule |
|---|---|
| `hour_price_egp` | required, starts at 200, never below 100 |

### `bookings` (changed)

| Field | Rule |
|---|---|
| `payment_method` | `receipt` (default) or `balance` |
| `hour_price_egp` | required for `balance`; the price used |
| `total_paid_egp` | required for `balance`; hours times price |
| `returned_egp`, `kept_egp` | set when a `balance` booking is cancelled; together equal `total_paid_egp` |
| `client_request_id` | unique when present |

### `wallets`

| Field | Rule |
|---|---|
| `customer_id` | text, primary key |
| `balance_egp` | required, starts at 0, never below 0 |
| `updated_at` | time of the last entry |

Only the database's own entry handling may change `balance_egp`. The application role cannot insert, update or delete wallet rows.

### `wallet_entries` (append-only)

| Field | Rule |
|---|---|
| `id` | uuid, primary key |
| `seq` | increasing number; gives the history order |
| `customer_id` | required, belongs to `wallets` |
| `type` | `top_up`, `booking_payment`, `cancellation_return`, `pay_back` |
| `amount_egp` | not zero. Positive for `top_up` and `cancellation_return`; negative for the others |
| `balance_after_egp` | set by the database; never below 0 |
| `actor_type`, `actor_id` | `customer` or `admin`, with the Clerk ID |
| `topup_id` | required for `top_up` only |
| `booking_id` | required for `booking_payment` and `cancellation_return` only |
| `transfer_reference`, `reason` | both required for `pay_back` |
| `request_id` | unique when present (pay-back repeats) |
| `created_at` | set by the database |

- At most one `top_up` entry per top-up, one `booking_payment` per booking and one `cancellation_return` per booking.
- Pay-back references are unique after trimming and ignoring case.
- No update, delete or truncate by any application role.
- A `cancellation_return` of zero is not written; the booking's `returned_egp` records it.

**Invariant** (FR-003): for every customer, `wallets.balance_egp` equals the sum of `amount_egp`.

### `wallet_topups`

| Field | Rule |
|---|---|
| `id` | uuid, primary key |
| `customer_id`, `customer_name`, `customer_email` | from the signed-in account |
| `customer_locale` | `ar` or `en` |
| `declared_amount_egp` | at least 1 |
| `storage_path`, `file_name`, `mime_type`, `file_size_bytes` | the private receipt |
| `status` | `pending`, `approved`, `rejected` |
| `received_amount_egp` | at least 1; required only when approved. Since 2026-11-30 the app always sends the stated amount (FR-008); the database does not require the two to be equal |
| `transfer_reference` | required only when approved; unique among approved, after trimming and ignoring case |
| `rejection_reason` | not blank; required only when rejected |
| `decided_by`, `decided_at` | required once decided |
| `created_at` | set by the database |

- At most one `pending` request per customer.
- A decided request never changes.

## State changes

```text
Top-up:   pending ──approve──> approved   (adds one top_up entry)
          pending ──reject───> rejected   (no entry)

Balance booking:
          (none) ──pay──> confirmed                         (booking_payment: -total)
          confirmed ──cancel, in the free window──> cancelled_refundable
                                                            (cancellation_return: +total)
          confirmed ──cancel, otherwise───────────> cancelled_forfeited
                                                            (cancellation_return: +(total - deposit_amount_egp))
```

A late cancellation keeps the deposit stored on the booking: 50 x hours since migration 015, 100 x hours for a booking made before it.

A balance booking never has the states `awaiting_payment`, `proof_uploaded` or `expired`, and never creates a `refund_records` row. The free-cancellation deadline is the earlier of payment time + 24 hours and first start - 24 hours; there is none if that is not after the payment time. Cancelling exactly at the deadline is inside the window. A started first session cannot be cancelled.

**Lock order**: booking, then wallet. Paying locks the wallet and then creates a new booking, so no two actions wait on each other in a circle.

## Wallet notifications (migration 012)

`notification_logs` changes:

- `booking_id` becomes optional; add `topup_id`. Exactly one of the two is set.
- New types: `admin_topup_requested`, `customer_topup_approved`, `customer_topup_rejected`. New enum values are added in their own migration step before anything uses them.

## Rollback

Each migration has a file in `supabase/rollbacks/`. Rolling back 011 removes money records, so it is allowed only while the wallet tables are empty. After real use, fix forward.
