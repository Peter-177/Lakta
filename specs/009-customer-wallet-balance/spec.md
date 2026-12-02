# Feature Specification: Customer Wallet Balance

**Feature Branch**: `009-customer-wallet-balance`

**Created**: 2026-11-26

**Status**: Draft

**Input**: User description: "A signed-in customer can add any amount to a personal balance and then pay for studio sessions from it, without a new payment each time."

**Builds on**: `001` (availability and double-booking prevention), `002` with its 2026-11-26 amendment (hourly, multi-session orders), `003` (private receipts), `004` (admin review), `005` (cancellation window), `006` (email) and `007` (Arabic and English).

> **Amendment 2026-12-02: the deposit is 50 EGP per hour.** Decided by the owner. **Where this conflicts with the text below, this section wins.** Every "100 EGP per hour" below that means the deposit is now **50 EGP per hour** (FR-020 included: a late cancellation of a balance booking keeps 50 EGP per booked hour, so 600 paid for 3 hours keeps 150 and returns 450). The full price per hour is unchanged (200 EGP) and still cannot be below 100 EGP (the check of migration 011 stays). Bookings made before keep the deposit stored on them. Migration `015_deposit_50.sql`.

**What does not change**: Booking by InstaPay receipt (deposit of 100 EGP per hour, 12-hour hold, admin review) and its cancellation and refund rules stay as they are. The wallet is a second way to pay.

## Clarifications

### Session 2026-11-30

- Q: Does the admin type the amount when approving a top-up? → A: No. Confirming adds the amount the customer wrote on the request. The admin first checks that exactly this amount arrived; if another amount arrived, they reject the request. This replaces the answer of 2026-11-26 that the admin records the amount that arrived.

### Session 2026-11-26

- Q: How is money added? → A: By manual InstaPay transfer with a receipt. An admin records the amount that actually arrived. (The amount part was replaced on 2026-11-30, above.)
- Q: What is deducted when booking from the balance? → A: The full session price, not only the deposit.
- Q: What is the full price per hour? → A: 200 EGP, the same for every day and hour. The receipt flow's deposit (100 EGP per hour) is half of it.
- Q: Is a balance-paid booking reviewed by an admin? → A: No. It is confirmed immediately.
- Q: What if the balance is too low? → A: No partial payment. The customer tops up first, or uses the receipt flow without touching the balance.
- Q: Where does the money go when a balance-paid booking is cancelled in time? → A: Back to the balance, immediately.
- Q: What is lost when it is cancelled late? → A: The deposit part only (100 EGP per hour). The rest returns to the balance.
- Q: Who writes the balance, payment and cancellation logic? → A: AI (Claude Code). The project lead recorded an explicit exception to Constitution Principle I for feature 009, all stages of the plan, including the booking and cancellation changes those stages need. A security review before release is required, and pull requests must say the code is AI-authored.
- Q: Are the existing local records imported into the database? → A: No. The database starts empty.
- Q: Can unused balance be paid back? → A: Only on request to the studio. An admin sends it by InstaPay and records the deduction. There is no customer withdraw button.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Customer Tops Up the Balance (Priority: P1)

A customer opens "My Balance", enters the amount they want to add, sees the studio's InstaPay details, transfers the money and uploads the receipt. The page shows the request as waiting for review. The balance does not change yet.

**Why this priority**: Nothing else works until money can get into a balance.

**Independent Test**: Submit a top-up with a valid receipt and check that one waiting request exists, the balance is unchanged and the admin is notified.

**Acceptance Scenarios**:

1. **Given** a signed-in customer with no waiting top-up, **When** they enter a whole amount of at least 1 EGP and upload a valid receipt, **Then** one top-up request waiting for review is created and the balance does not change.
2. **Given** the top-up screen, **When** it is shown, **Then** it states before any transfer that the balance is for bookings and that money comes back only by asking the studio.
3. **Given** a waiting top-up, **When** the customer tries to start another, **Then** they are shown the waiting one and no second request is created.
4. **Given** an amount that is empty, zero, negative or has fractions of a pound, **When** submitted, **Then** it is refused with a clear message.
5. **Given** a signed-out visitor, **When** they open the balance page, **Then** they are asked to sign in.

---

### User Story 2 - Admin Reviews a Top-Up (Priority: P1)

An admin sees waiting top-ups, opens the receipt, checks that exactly the stated amount arrived in the studio's InstaPay account, enters the transfer reference and confirms. The balance increases by the stated amount. If no money, or another amount, arrived, the admin rejects the request with a reason.

**Why this priority**: This is the only way money is created inside the system, so it is where mistakes and fraud must be stopped.

**Independent Test**: Approve a request and check that the balance increases by the stated amount, once, with a permanent record.

**Acceptance Scenarios**:

1. **Given** a waiting top-up, **When** an admin confirms it with a transfer reference, **Then** the balance increases by exactly the amount on the request, and the record shows the amount, the reference, the admin and the time.
2. **Given** a transfer reference that was already used to add money, **When** an admin tries to use it again, **Then** the approval is refused and nothing changes.
3. **Given** a waiting top-up, **When** an admin rejects it with a reason, **Then** the balance is unchanged, the customer sees the reason and may submit a new request.
4. **Given** a request that was already approved or rejected, **When** anyone acts on it again, **Then** the action is refused and nothing changes.
5. **Given** two admins approving the same request at the same moment, **When** both finish, **Then** the money is added exactly once.
6. **Given** a non-admin, **When** they try to view or decide top-ups, **Then** they are refused and see nothing.

---

### User Story 3 - Customer Books and Pays from the Balance (Priority: P1)

A customer chooses their hours as today. The booking summary shows the full price and their balance. If the balance covers it, they choose "Pay from balance". The booking is confirmed at once and the price leaves the balance.

**Why this priority**: This is the value of the feature: booking without a new transfer or waiting.

**Independent Test**: With a balance of 1,000 EGP, book 2 hours and check that the booking is confirmed, the balance falls by the full price, and the hours become unavailable.

**Acceptance Scenarios**:

1. **Given** a balance that covers the full price of the chosen hours, **When** the customer confirms payment from the balance, **Then** the booking is confirmed immediately, the full price is deducted, and no receipt or admin review is asked for.
2. **Given** that summary, **When** it is shown, **Then** it states the hours, the full price, the current balance, the balance after paying, the free-cancellation deadline or its absence, and what a late cancellation costs, and nothing changes until the customer confirms.
3. **Given** a balance lower than the full price, **When** the summary is shown, **Then** paying from the balance is not possible, the missing amount is shown, and the customer can top up or continue with the receipt flow.
4. **Given** a hour that another customer takes first, **When** the customer confirms, **Then** no booking is made, no money is deducted and they are told the time is gone.
5. **Given** two devices paying from the same balance at once, **When** the balance covers only one booking, **Then** exactly one succeeds and the balance never goes below zero.
6. **Given** a price that changed after the summary was shown, **When** the customer confirms, **Then** nothing is deducted and the new price is shown for a new confirmation.
7. **Given** a double tap on confirm, **When** processed, **Then** there is one booking and one deduction.

---

### User Story 4 - Customer Cancels a Balance-Paid Booking (Priority: P2)

A customer cancels a booking they paid from the balance. The screen says exactly how much will return to the balance. The money returns at once.

**Why this priority**: Customers who pay the full price in advance need a predictable way to get it back.

**Independent Test**: Cancel one balance-paid booking before its deadline and one after, and compare the returned amounts.

**Acceptance Scenarios**:

1. **Given** a balance-paid booking whose free-cancellation deadline has not passed, **When** the customer confirms cancellation, **Then** the full price returns to the balance immediately, the hours are released and no InstaPay refund is created.
2. **Given** a balance-paid 3-hour booking that cost 600 EGP, after the deadline or with no free window, **When** the customer confirms cancellation, **Then** 300 EGP is kept as the deposit, 300 EGP returns to the balance and the hours are released.
3. **Given** the screen showed a full return but the deadline passed before confirming, **When** the customer confirms, **Then** nothing is cancelled and the new amounts are shown for a new confirmation.
4. **Given** a booking whose first session has started, **When** the customer tries to cancel, **Then** it is refused.
5. **Given** repeated or simultaneous cancellations, **When** processed, **Then** money returns at most once.

---

### User Story 5 - Customer Sees Balance and History (Priority: P2)

"My Balance" shows the current balance and every change, newest first: top-ups, bookings, returns and payments back, each with its date, amount, reason and resulting balance.

**Why this priority**: Customers must be able to check where their money went without asking the studio.

**Independent Test**: Perform one of each kind of change and check that the history adds up to the shown balance.

**Acceptance Scenarios**:

1. **Given** any history, **When** the customer views it, **Then** the entries add up exactly to the current balance.
2. **Given** a booking entry, **When** the customer selects it, **Then** they reach that booking.
3. **Given** another customer, **When** they try to see this balance or history, **Then** they are refused.

---

### User Story 6 - Admin Pays Balance Back (Priority: P3)

A customer asks the studio for their unused money. The admin sends it by InstaPay, then records the amount, the transfer reference and a reason. The balance falls by that amount.

**Why this priority**: It is needed for fairness, but it is rare and handled by staff.

**Independent Test**: Record a payment back and check the balance, the history entry and the refusal of an amount larger than the balance.

**Acceptance Scenarios**:

1. **Given** a customer with a balance, **When** an admin records a payment back with an amount, reference and reason, **Then** the balance falls by that amount and the customer sees the entry.
2. **Given** an amount larger than the balance, or a missing reference or reason, **When** submitted, **Then** it is refused.
3. **Given** a customer, **When** they use the site, **Then** no control lets them withdraw money themselves.

---

### Edge Cases

- **Same receipt used twice**: The transfer reference blocks adding the same transfer twice as a top-up. Receipts for booking deposits record no reference today, so the admin must check by hand that a transfer was not already used for a booking.
- **Customer amount differs from the transfer**: The admin's amount is the one that counts, and both are kept.
- **Top-up approved by mistake**: History entries are never edited or deleted. A mistake is corrected by a new payment-back entry with a reason. If the money was already spent, the studio resolves it outside the system.
- **Balance too low while a top-up waits**: A waiting top-up gives no spending power and does not hold any hours.
- **Unpaid receipt booking exists**: It does not block paying for different hours from the balance. Its hours stay unavailable to others and to this payment.
- **Partial failure**: If the booking, the deduction and their records cannot all be saved, none of them happens. The same applies to cancellation and its return of money.
- **Email failure**: It never fails or undoes a top-up decision, payment or cancellation.
- **Account removed**: A balance belonging to a removed account stays on record for the studio to settle.

## Requirements *(mandatory)*

### Functional Requirements

**Balance and history**

- **FR-001**: Each customer MUST have one balance in whole Egyptian pounds that is never below zero.
- **FR-002**: Every change MUST be a permanent history entry with type, signed amount, resulting balance, time, who caused it, and the related top-up, booking or transfer reference. Entries MUST NOT be edited or deleted.
- **FR-003**: The balance MUST always equal the sum of its history entries.
- **FR-004**: A balance MUST NOT be transferable between customers and does not expire.
- **FR-005**: Only the owner and admins MUST be able to see a balance, its history and its receipts. Every check MUST happen on the server.

**Top-up**

- **FR-006**: Top-up MUST be by manual InstaPay transfer with a receipt. No automated payment gateway is used.
- **FR-007**: A request MUST hold the customer's stated amount (whole pounds, at least 1) and one receipt that meets the file rules of `003`. A customer MUST have at most one waiting request.
- **FR-008**: A balance MUST increase only when an admin approves a request, by the amount on that request. The admin enters no amount, and the amount is read from the stored request, never from the browser. Before approving, the screen MUST tell the admin to check that exactly this amount arrived, and to reject the request otherwise. The customer MUST be told that the amount they write is what is added. (Changed 2026-11-30.)
- **FR-009**: Approval MUST require a transfer reference that has not been used for another approval.
- **FR-010**: Rejection MUST require a reason. A request MUST be decided at most once.
- **FR-011**: Before the customer transfers money, the system MUST show that the balance is used for bookings and that it is paid back only on request to the studio.

**Price and payment**

- **FR-012**: The full price MUST be the number of booked hours times the hourly price. The hourly price is 200 EGP, the same for every day and hour. It MUST be changeable without changing the program, and MUST NOT be lower than the 100 EGP hourly deposit.
- **FR-013**: The price and all amounts MUST be calculated by the server. A booking MUST keep the price it was made with; later price changes MUST NOT change it.
- **FR-014**: Paying from the balance MUST be offered only when the balance covers the full price. There MUST be no partial payment.
- **FR-015**: A successful payment MUST create a confirmed booking, with no payment hold and no admin review, and deduct the full price. The booking, the deduction and their records MUST succeed or fail together.
- **FR-016**: Booking rules of `001` and `002` (hourly, at least 2 hours per session, several sessions per order, 20-hour limit, closed days, no overlap) MUST apply unchanged.
- **FR-017**: Simultaneous requests MUST NOT double-book an hour, spend the same money twice or take a balance below zero.
- **FR-018**: The booking MUST record that it was paid from the balance. The free-cancellation deadline MUST be calculated as in `005`, using the payment time as the confirmation time.

**Cancellation**

- **FR-019**: Cancelling a balance-paid booking at or before its free-cancellation deadline MUST return the full price to the balance immediately.
- **FR-020**: Every other permitted cancellation MUST keep 100 EGP per booked hour and return the rest to the balance immediately.
- **FR-021**: The customer MUST see the exact amounts returned and kept before confirming. If they change before confirmation, nothing is cancelled until the new amounts are accepted.
- **FR-022**: A cancellation of a balance-paid booking MUST NOT create a pending InstaPay refund. The status change, the return of money and the audit record MUST succeed or fail together, at most once.

**Paying money back**

- **FR-023**: Only an admin MUST be able to record a payment back, with an amount no larger than the balance, an InstaPay transfer reference and a reason. The system does not send money.

**Admin, messages and presentation**

- **FR-024**: The admin area MUST list waiting top-ups oldest first, and show any customer's balance and history.
- **FR-025**: The system MUST email the studio admin about each new top-up request, and the customer about its approval (with the amount added) or rejection (with the reason). A balance-paid booking MUST send the confirmation email, stating the amount paid and the new balance. Cancellation emails MUST state the amounts returned and kept. Email rules of `006` apply.
- **FR-026**: All new screens and messages MUST be available in Arabic and English, with times in Cairo time and amounts, references and phone numbers readable in Arabic.
- **FR-027**: The signed-in customer MUST be able to see their balance on the booking summary and reach "My Balance" from the main navigation.

**Governance**

- **FR-028**: Balance, payment and cancellation logic is subject to Constitution Principle I (human-authored; AI review and suggestion only) unless the project lead records an explicit exception or amendment before implementation.
- **FR-029**: The rules in FR-001, FR-009, FR-015 and FR-017 MUST be enforced where the data is stored, not only in the screens (Constitution Principle II).
- **FR-030**: Every amount calculation and every change of top-up, booking and balance state MUST have passing automated tests before merge (Principle V), and the feature MUST receive a security-focused review before release.

### Key Entities *(include if feature involves data)*

- **Wallet**: One per customer. Its balance is the sum of its history.
- **Wallet Entry**: One permanent change: type (top-up, booking payment, cancellation return, payment back), signed amount, resulting balance, time, actor, reason and the related record.
- **Top-Up Request**: Customer, stated amount, private receipt, status (waiting, approved, rejected), and once decided: admin, time, received amount and transfer reference, or the rejection reason.
- **Booking** *(extended)*: How it was paid (receipt or balance); for balance payments, the hourly price used and the total paid; on cancellation, the amounts returned and kept.
- **Price Setting**: The current full price per hour.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: A customer with enough balance completes a booking in under 1 minute after choosing the hours, with no wait for review.
- **SC-002**: In all tests, 100% of balances equal the sum of their history, and 0 balances go below zero.
- **SC-003**: In all repeated and simultaneous-action tests, 0 top-ups are added twice, 0 payments are taken twice, 0 returns are made twice and 0 hours are double-booked.
- **SC-004**: 100% of balance increases trace to one admin approval with a unique transfer reference, or to one cancellation of a balance-paid booking.
- **SC-005**: 95% of test customers correctly say, before confirming, how much they will pay and how much returns if they cancel now.
- **SC-006**: 0 customers can see another customer's balance, history or receipts.

## Assumptions

- Amounts are whole Egyptian pounds. There is no minimum top-up above 1 EGP and no maximum.
- A waiting top-up does not hold any hours. A customer chooses hours again after approval; another customer may have taken them.
- An existing unpaid receipt booking cannot be switched to balance payment in this version.
- An admin cannot add money without a top-up request, and cannot cancel a customer's booking from this feature.
- Admins do not get an email for each balance-paid booking; they see it in the dashboard.
- Gifts, discounts, bonus credit, promo codes, invoices, tax documents and moving old refunds into balances are out of scope.
- The studio confirms that holding customer money in advance is acceptable for its business and legal position. This has not been checked.

## Dependencies and Risks

- **Data store**: The current local file store does not meet FR-029 and is safe only with a single server. Principle II and the constitution's mandated database require the wallet to live in the database, with the hourly multi-session rules migrated too (see the `002` amendment), before real customer money is accepted.
- **Cancellation**: The current cancellation screens and rules for hourly multi-session orders have not been reviewed, and no cancel button is linked. User Story 4 depends on that work.
- **Email**: Real delivery needs a verified sending domain, and retries need a scheduled job.
