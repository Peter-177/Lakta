# Feature Specification: Customer Booking, InstaPay Deposit & Booking Lifecycle

> ## Amendment 2026-11-26: hourly, multi-session orders
>
> Approved by the user. **Where this conflicts with the text below, this section wins.**
>
> - Time is booked by the hour on the operating day (08:00 to 04:00 Cairo), replacing the fixed 2-hour slots.
> - Each continuous session is at least 2 hours.
> - One order may hold several separate sessions, on the same or different days. It has one reference code, one hold, one receipt and one admin decision.
> - The deposit is 200 EGP per 2 hours (100 EGP per hour) over all sessions, computed on the server.
> - **From 2026-12-02 the deposit is 50 EGP per hour** (owner's decision; migration 015 of feature 009), replacing the 100 EGP per hour above. Bookings made before keep the deposit stored on them.
> - One order holds at most 20 hours. This limit is an implementation default and can be changed.
> - A customer has at most one order waiting for payment or review (changed 2026-11-30, security finding H1 of feature 009): an order under review counts while any of its times is still ahead. No two active orders may overlap in any hour.
> - Cancellation applies to the whole order. The free-cancellation deadline and the "session started" rules use the first session.
> - The Supabase schema and SQL functions (migrations 001 to 008) do NOT implement this amendment yet. A new migration with a database-level overlap constraint is required before moving to Supabase (Constitution Principle II).

> ## Amendment 2026-11-30: paying from a customer balance
>
> Added with feature [009](../009-customer-wallet-balance/spec.md). **It adds a second way to pay. The receipt way below does not change.**
>
> - A booking is paid either by receipt (as below) or from the customer's balance. The booking records which (009 FR-018).
> - A balance booking costs the full price, hours times the hourly price, with no partial payment (009 FR-012 to FR-014).
> - It is confirmed at once: no payment hold, no receipt and no admin review. So the states "awaiting payment", "proof uploaded" and "expired" never apply to it (009 FR-015).
> - The slot, hours and overlap rules are the same (009 FR-016, FR-017).
> - Its confirmation email states the amount paid and the new balance (009 FR-025).
> - Booking, cancellation and payment code of feature 009 is AI-authored under a recorded exception to Constitution Principle I (009 plan).


**Feature Branch**: `002-booking-payment-lifecycle`

**Created**: 2026-11-24

**Status**: Draft

**Input**: User description: "Create a specification for the features described in doc/002-customer-booking-instapay.md, 003-payment-proof-storage.md, 004-admin-dashboard-review.md, 005-cancellation-refund-policy.md, 006-email-notifications-resend.md, 007-bilingual-i18n-rtl.md and 008-design-system-ui.md" — the end-to-end customer booking journey (sign-in, reserve, pay a 200 EGP deposit by manual InstaPay transfer, upload proof, admin verification, expiry, cancellation and manual refund), plus the email notifications, Arabic/English experience and visual design that support it.

**Builds on**: `001-slot-scheduling-availability` (slot grid, Friday closure, double-booking prevention, UTC storage). This feature uses that slot availability and does not redefine it.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Customer Reserves a Slot and Gets Payment Instructions (Priority: P1)

A signed-in customer picks an open 2-hour slot (e.g. Saturday 14:00–16:00) and taps "Reserve". The system holds the slot, records a booking awaiting payment, and takes the customer to a checkout page. The page shows the session date and time in Cairo time, the 200 EGP deposit, the studio's InstaPay transfer details with a unique booking reference code, and a countdown showing how long the hold lasts (12 hours).

**Why this priority**: This is the conversion step where a visitor becomes a provisional booking. Nothing else in the journey can happen without it.

**Independent Test**: Sign in as a test customer, reserve an open slot, and verify the booking is awaiting payment, the deposit is 200 EGP, the hold lasts exactly 12 hours from creation, and the checkout page shows all required details.

**Acceptance Scenarios**:

1. **Given** a signed-in customer, **When** they reserve an open slot, **Then** a booking is created as "awaiting payment" with a 200 EGP deposit and a hold deadline exactly 12 hours after creation, and the slot becomes unavailable to others.
2. **Given** the booking was just created, **When** the checkout page loads, **Then** it shows the session date and time (Cairo time), the 200 EGP deposit, the studio's InstaPay details (handle, account holder name, mobile number), a unique transfer reference code, and a live countdown.
3. **Given** a customer already holds one booking awaiting payment, **When** they try to reserve a second slot, **Then** they are told to finish or let expire the existing one first.
4. **Given** a customer on the checkout page, **When** they copy the InstaPay details, **Then** each value can be copied with a single tap.

---

### User Story 2 - Visitor Signs In Without Losing Their Slot Choice (Priority: P2)

A visitor who is not signed in taps an available slot. They are asked to sign in or sign up (Google, phone, or email). After signing in they return to the booking flow with the same date and slot still selected and can complete the reservation.

**Why this priority**: Bookings must be tied to a verified identity for notifications and refunds, but this gate must not cause customers to abandon the flow.

**Independent Test**: In a signed-out browser, select a slot, sign in, and confirm the reservation resumes with the same slot.

**Acceptance Scenarios**:

1. **Given** a signed-out visitor, **When** they tap an available slot and try to reserve, **Then** they are prompted to sign in and their selection is remembered.
2. **Given** the visitor completes sign-in, **When** they return, **Then** the reservation resumes with the same slot, tied to their verified account name, email and contact details.
3. **Given** a visitor who is not signed in, **When** they browse the calendar, **Then** they can see availability but cannot create a booking.

---

### User Story 3 - Customer Uploads Payment Proof Before the Hold Expires (Priority: P1)

After paying 200 EGP through InstaPay, the customer takes a screenshot of the receipt and uploads it on the checkout page (JPEG, PNG or WEBP image). On success the booking moves to "proof uploaded", the countdown stops, and the page shows "Payment Proof Received — Awaiting Studio Confirmation". The studio admin is notified by email.

**Why this priority**: Uploading proof is what stops the slot from being lost and puts the customer's payment claim in front of the studio.

**Independent Test**: Reserve a slot, upload a valid receipt image, and verify the booking status, that the countdown no longer runs, that the file is stored privately, and that an admin email is attempted.

**Acceptance Scenarios**:

1. **Given** a booking awaiting payment with time remaining, **When** the customer uploads a valid image of up to 10 MB, **Then** the booking moves to "proof uploaded" and the page shows the awaiting-confirmation state, including after a refresh.
2. **Given** a file that is not a real JPEG, PNG or WEBP image (e.g. an executable, script-bearing image, or PDF, even if renamed), **When** the customer uploads it, **Then** it is rejected with a clear localized message and the booking stays awaiting payment.
3. **Given** a file larger than 10 MB, **When** uploaded, **Then** it is rejected with a clear message.
4. **Given** a booking whose hold has already expired, **When** the customer tries to upload, **Then** the upload is refused and they are invited to choose a new slot.
5. **Given** an upload fails due to a network problem, **When** the customer sees the message, **Then** they can retry without losing their held slot.
6. **Given** the customer began uploading just before the deadline, **When** the upload finishes within a 60-second grace period after the deadline and the booking has not yet been expired, **Then** the upload is accepted.

---

### User Story 4 - Admin Reviews Proof and Confirms or Rejects (Priority: P1)

A studio admin opens the admin dashboard and sees the queue of bookings with uploaded proof, oldest first, showing customer name, session time in Cairo, and deposit amount. They open a booking, view the receipt image through a temporary private link, check their InstaPay account, and either confirm or reject.

- **Confirm**: the booking becomes "confirmed", the confirmation time is recorded, the customer is emailed, and the customer's booking page shows a green "Confirmed" state with studio directions and preparation guidelines.
- **Reject**: the admin gives a reason; the booking returns to "awaiting payment" with a fresh 12-hour hold, the customer sees the reason and can upload a corrected receipt.

**Why this priority**: Manual verification is the only way money is confirmed, so nothing becomes a firm booking without it.

**Independent Test**: With an admin account, confirm one proof-uploaded booking and reject another; verify statuses, timestamps, the rejection reason, the fresh 12-hour hold, the customer-facing update, audit entries, and that a non-admin is refused.

**Acceptance Scenarios**:

1. **Given** a booking with proof uploaded, **When** an admin confirms it, **Then** it becomes confirmed, the confirmation time and the admin's identity are recorded, and the customer is emailed.
2. **Given** the customer has the booking page open, **When** the admin confirms, **Then** the page shows the confirmed state on its next update or refresh.
3. **Given** a booking with proof uploaded, **When** the admin rejects it with a reason, **Then** it returns to awaiting payment with a new 12-hour hold counted from the rejection, the reason is saved, and the customer can re-upload.
4. **Given** the customer views a rejected booking, **When** the page loads, **Then** it shows the reason, a re-upload option and the new countdown.
5. **Given** a signed-in customer who is not an admin, **When** they attempt any admin action or open the admin area, **Then** the action is refused and nothing changes.
6. **Given** two admins have the same booking open, **When** one confirms and the other then rejects, **Then** the second sees "Booking was already processed by another administrator" and nothing changes.
7. **Given** an admin requests to view a receipt, **When** access is granted, **Then** the link works for only 15 minutes and only for that file.

---

### User Story 5 - Unpaid Bookings Expire and Release the Slot (Priority: P1)

If a customer never uploads proof within 12 hours, the booking automatically becomes "expired" and the slot returns to the calendar for others. Once proof has been uploaded, the booking never expires automatically — it waits for an admin decision, however long that takes.

**Why this priority**: Without automatic expiry, abandoned checkouts would block studio inventory; without the proof-uploaded exemption, customers who paid could lose their slot because staff were slow.

**Independent Test**: Create an unpaid booking past its deadline and a proof-uploaded booking past its original deadline, run the expiry process, and verify the first expires and frees its slot while the second stays untouched.

**Acceptance Scenarios**:

1. **Given** a booking awaiting payment past its deadline, **When** the expiry process runs, **Then** it becomes expired, an audit entry is written, and the slot shows as available.
2. **Given** a booking with proof uploaded and a deadline in the past, **When** the expiry process runs, **Then** it is not expired and its slot stays held.
3. **Given** a customer is looking at the countdown, **When** it reaches zero, **Then** the upload option is disabled, an "expired" message is shown, and they are invited back to the calendar.
4. **Given** a booking is rejected and returned to awaiting payment, **When** the new 12-hour hold passes without a new upload, **Then** it expires like any other unpaid booking.

---

### User Story 6 - Countdown Is Accurate on Any Device (Priority: P2)

A customer reserves on their phone, leaves to open their banking app, and later opens the booking on a desktop. The countdown shows the true time remaining, based on the studio's records rather than the device's clock or anything stored on the device.

**Why this priority**: Customers must leave the site to pay, so the timer must survive switching apps and devices.

**Independent Test**: Reserve a booking, change the device clock, and open the booking on a second device; both show the same remaining time.

**Acceptance Scenarios**:

1. **Given** a hold created at 10:00 UTC with a deadline of 22:00 UTC, **When** the page is opened at 14:00 UTC on any device, **Then** it shows 08:00:00 remaining.
2. **Given** a device clock that is wrong by two hours, **When** the page renders, **Then** the remaining time is still correct and does not expire early or late.

---

### User Story 7 - Customer Cancels a Confirmed Booking (Priority: P1)

A customer opens a confirmed booking and taps "Cancel". Before confirming, they see the policy, their free-cancellation deadline in Cairo time, and whether this cancellation will be refundable.

- Inside the free window: the booking is cancelled as refundable, the slot is released, and the customer is told their 200 EGP will be refunded to their InstaPay account within 24–48 hours.
- Outside it: a clear late-cancellation warning appears; if they proceed, the booking is cancelled as forfeited, the slot is released, and the deposit is not returned.

The free window ends at the **earlier** of (24 hours after confirmation) and (24 hours before the session starts). Cancellation is not possible once the session has started.

**Why this priority**: Fair, predictable cancellation rules protect customer trust and the studio's revenue.

**Independent Test**: Cancel bookings at various times relative to confirmation and session start (including the boundary second and sessions booked under 24 hours ahead) and verify the outcome, slot release and messaging each time.

**Acceptance Scenarios**:

1. **Given** a confirmed booking, **When** it is cancelled at or before the free deadline, **Then** it becomes "cancelled — refundable", the slot is released immediately, and a pending refund is created.
2. **Given** a confirmed booking, **When** it is cancelled after the free deadline, **Then** it becomes "cancelled — forfeited", the slot is released, no refund is created, and the customer is emailed a cancellation notice.
3. **Given** a session booked and confirmed less than 24 hours before it starts, **When** confirmation occurs, **Then** the customer is clearly told there is no free cancellation window.
4. **Given** the exact moment equals the deadline, **When** the customer cancels, **Then** the cancellation counts as refundable.
5. **Given** the session start time has passed, **When** the customer tries to cancel, **Then** the cancellation is refused.
6. **Given** a refundable cancellation, **When** the customer confirms, **Then** they are asked for the InstaPay phone number or handle for the refund.
7. **Given** a customer and an admin act on the same booking at the same moment, **When** both are processed, **Then** one succeeds and the other is told the action is no longer valid.

---

### User Story 8 - Admin Pays Out Manual Refunds (Priority: P2)

Every refundable cancellation appears in a "Pending Refunds" list with the customer's name, mobile number, InstaPay details, original receipt reference and the 200 EGP amount. After sending the money through InstaPay, the admin enters the transfer reference and marks the refund as done.

**Why this priority**: With no automated refunds, a reliable worklist ensures no eligible customer goes unpaid.

**Independent Test**: Cancel a booking as refundable, find it in Pending Refunds, mark it refunded with a reference, and verify the time and admin identity are recorded.

**Acceptance Scenarios**:

1. **Given** a refundable cancellation, **When** the admin opens Pending Refunds, **Then** a refund entry with the customer's details and 200 EGP is listed.
2. **Given** a pending refund, **When** the admin marks it refunded with a transfer reference, **Then** the entry becomes completed with the time, reference and admin identity recorded and leaves the pending list.
3. **Given** a forfeited cancellation, **When** the admin views Pending Refunds, **Then** no entry exists for it.

---

### User Story 9 - Admin Dashboard Overview and Filters (Priority: P2)

The studio manager opens the admin dashboard to see the week ahead: metric cards (confirmed this week, pending proofs, today's sessions), a date-range picker, and status filters (All, Pending Review, Confirmed, Cancelled, Expired). "Pending Review" lists only bookings with proof uploaded, oldest first.

**Why this priority**: Gives staff operational visibility, but the core workflow works without it.

**Independent Test**: Open the dashboard with a mix of bookings, apply each filter and a date range, and verify the lists and metric counts match.

**Acceptance Scenarios**:

1. **Given** bookings in several statuses, **When** the admin selects "Pending Review", **Then** only proof-uploaded bookings appear, oldest first.
2. **Given** a date range is chosen, **When** applied, **Then** only bookings with sessions in that range appear and the metrics reflect it.

---

### User Story 10 - Email Notifications That Never Block Bookings (Priority: P1)

The system sends emails at key moments: to the studio admin when a proof is uploaded, and to the customer when a booking is confirmed, rejected or cancelled. Customer emails follow the customer's chosen language (Arabic right-to-left or English) and show times in Cairo time. If email delivery fails for any reason, the booking action still completes normally and the failure is recorded.

**Why this priority**: Timely alerts keep staff responsive and customers informed, and an email outage must never lose a booking or payment step.

**Independent Test**: Trigger each event with email working and with email deliberately failing; verify the booking actions succeed both times and every attempt is recorded.

**Acceptance Scenarios**:

1. **Given** a customer uploads proof, **When** the upload completes, **Then** an email goes to the studio admin address with subject "[Lakta Media] New Payment Proof Uploaded - Booking #<ref>", customer name and phone, session time in Cairo time, the deposit, and a direct link to that booking's review screen.
2. **Given** an admin confirms a booking, **When** the confirmation completes, **Then** the customer gets an email confirming the session, with location directions, preparation guidelines and a summary of the free-cancellation policy.
3. **Given** a rejection or a cancellation, **When** it completes, **Then** the customer receives a corresponding email.
4. **Given** the customer chose Arabic, **When** the email arrives, **Then** it is in Arabic, right-to-left, with times in Cairo time.
5. **Given** the email service is down, times out, rejects the address or rate-limits, **When** any triggering action occurs, **Then** the action completes, the customer sees no error, and the failure is recorded with its reason; rate-limited messages are flagged for retry.
6. **Given** any email attempt, **When** it finishes, **Then** a record of recipient, type, outcome and any error is kept.

---

### User Story 11 - Arabic (RTL) and English (LTR) Experience (Priority: P1)

The whole customer and admin experience works in Arabic (default) and English. Arabic shows right-to-left with Arabic typography and navigation arrows that point the right way; English shows left-to-right. The language switcher is in the main navigation, remembers the choice across visits, and keeps the customer's in-progress selection when switched. Session times always appear in Cairo time, labelled as such (e.g. "2:00 PM (Cairo Time)" / "٢:٠٠ م (توقيت القاهرة)"), whatever the visitor's device timezone is.

**Why this priority**: Most customers are Arabic speakers, and visitors from abroad must not misread session times.

**Independent Test**: Load every page in both languages and with device timezones set elsewhere (e.g. London, New York); verify direction, text, time display, and preserved selection.

**Acceptance Scenarios**:

1. **Given** Arabic is active, **When** any page loads, **Then** it is right-to-left, uses Arabic text throughout, and AM/PM appears as "ص"/"م".
2. **Given** English is active, **When** any page loads, **Then** it is left-to-right with English text.
3. **Given** a customer has chosen a date and slot, **When** they switch language, **Then** the selection is preserved.
4. **Given** a booking at 12:00 UTC on 5 December, **When** viewed from any device timezone, **Then** it reads 2:00 PM Cairo time.
5. **Given** Arabic mode, **When** the customer enters an email, phone number or reference code, **Then** the entry stays left-to-right and is not scrambled.
6. **Given** the customer returns later, **When** the site opens, **Then** their last language choice is used.

---

### User Story 12 - Cohesive Dark Cinematic Visual Design (Priority: P2)

The site has a dark, cinematic studio look: dark neutral surfaces dominate (about 60%), brand violet/purple/magenta accents and glows give atmosphere (about 30%), and a dedicated red is reserved for primary action buttons (about 10%) such as "Reserve Studio Slot" and "Upload Receipt". Errors, warnings, success and information use separate semantic colors, never the action red. Decorative glows stay in a fixed position when the language direction flips; only content (icons, arrows, card order) mirrors. Key components: slot picker with Available/Selected/Pending/Reserved states, countdown timer, proof uploader with preview and progress, status badge, copyable InstaPay card (handle, phone, QR code), and the admin review modal.

**Why this priority**: Brand and clear calls to action drive conversion, but the booking flow works without polish.

**Independent Test**: Review all screens in both directions and at phone sizes against the color rules, contrast, touch targets and glow positions.

**Acceptance Scenarios**:

1. **Given** any booking page, **When** reviewed, **Then** the action red appears only on primary forward actions, and error, warning, success and info states use their own colors.
2. **Given** a form error or rejection notice, **When** shown, **Then** it uses the error color with an icon, not the action red; "Awaiting Review" uses the warning color.
3. **Given** destructive admin actions (Reject Proof, Cancel Booking), **When** shown, **Then** they use a muted outlined style, not the solid action red.
4. **Given** the language switches between left-to-right and right-to-left, **When** the page re-renders, **Then** background glows stay in the same screen position while arrows and card order mirror.
5. **Given** body text on the dark surfaces, **When** measured, **Then** contrast meets at least WCAG AA (4.5:1 body, 3:1 large text).
6. **Given** a phone, **When** using buttons, slot cards and inputs, **Then** each touch target is at least 44×44 pixels.

---

### Edge Cases

- **Expiry while viewing**: Handled as in User Story 5 scenario 3.
- **Upload near the deadline**: Accepted only if it finishes within the 60-second grace period and the booking has not yet been expired (User Story 3).
- **Hoarding**: A customer may hold only one booking awaiting payment at a time.
- **Repeated rejections**: A booking can be rejected and re-uploaded repeatedly; each rejection is counted and logged, and each starts a fresh 12-hour hold.
- **Customer cannot access others' data**: A customer can see and act only on their own bookings and receipts.
- **Invalid or unverified customer email**: Confirmation proceeds; the email failure is recorded.
- **Cancellation of bookings not yet confirmed**: Out of scope for cancellation rules; an unpaid booking simply expires, and a proof-uploaded booking is resolved by admin action.
- **Friday and slot rules**: As defined in `001-slot-scheduling-availability`.
- **Arabic and Western numerals**: Amounts and times are shown in clear, legible numerals in each language (e.g. "200 EGP" / "٢٠٠ ج.م").
- **Missing translation**: No raw translation keys may ever appear to users.

## Requirements *(mandatory)*

### Functional Requirements

**Reservation and checkout**

- **FR-001**: Customers MUST be signed in to create a booking; signed-out visitors can view availability only.
- **FR-002**: The system MUST preserve a signed-out visitor's selected date and slot through sign-in and resume the reservation afterward.
- **FR-003**: Creating a booking MUST be performed and authorized on the server, never trusting client-supplied status, price, deposit or deadline (Constitution Principle IV).
- **FR-004**: A new booking MUST start as "awaiting payment" with a fixed 200 EGP deposit and a hold deadline exactly 12 hours after creation.
- **FR-005**: A customer MUST NOT hold more than one booking awaiting payment at a time.
- **FR-006**: Payment MUST be by manual InstaPay transfer only; the system MUST NOT use any automated payment gateway.
- **FR-007**: The checkout page MUST show session date and time (Cairo time), the 200 EGP deposit, the studio's InstaPay handle, account holder name and mobile number, a unique booking reference code, and a live countdown. Each payment detail MUST be copyable.
- **FR-008**: The countdown MUST be derived from the server-recorded deadline and current server time, never from device time or device storage.
- **FR-009**: Every booking is a uniform 2-hour session with a 200 EGP deposit; no package or tier selection is offered.
- **FR-010**: The booking MUST record the customer's name, email and phone from their account or from a required checkout field.

**Payment proof**

- **FR-011**: Payment proofs MUST be stored privately; they MUST NOT be reachable by any public address.
- **FR-012**: A customer MAY upload proof only for their own booking while it is awaiting payment and the hold is active (subject to the 60-second grace period in User Story 3).
- **FR-013**: The system MUST accept only genuine JPEG, PNG or WEBP images, verified by inspecting file content rather than file name or declared type, up to 10 MB.
- **FR-014**: On a successful upload the booking MUST move from "awaiting payment" to "proof uploaded", recording the upload time, the file's details and the uploader.
- **FR-015**: A booking in "proof uploaded" MUST NOT be expired automatically and MUST remain held until an admin acts.
- **FR-016**: Storage actions and status changes MUST happen on the server; no storage credentials with write access may reach the browser (Constitution Principle VI).
- **FR-017**: Admin access to a receipt MUST be through a temporary link valid for exactly 15 minutes, issued only after a server-side admin check, covering only that file.
- **FR-018**: Failed uploads MUST show a localized retry message without releasing the held slot.

**Admin review and lifecycle**

- **FR-019**: All admin pages and actions MUST be authorized on the server by admin role; interface hiding is a convenience only (Constitution Principle IV).
- **FR-020**: The admin dashboard MUST show a queue of "proof uploaded" bookings, oldest first, with customer name, Cairo session time and deposit amount.
- **FR-021**: Confirming MUST set status to confirmed, record the confirmation time and the admin's identity, and notify the customer.
- **FR-022**: Rejecting MUST require a reason, return the booking to "awaiting payment", record the reason, increase the rejection count, and start a fresh 12-hour hold from the moment of rejection.
- **FR-023**: Admin status changes MUST only apply if the booking is still in the expected state; otherwise they MUST fail with a clear "already processed" notice and change nothing.
- **FR-024**: An automatic expiry process MUST run at least every 5 minutes and expire every "awaiting payment" booking past its deadline, releasing its slot.
- **FR-025**: Every status change (confirm, reject, expire, cancel, upload) MUST create a permanent, unalterable audit record with actor, actor type, time, previous status, new status and any reason.
- **FR-026**: The dashboard MUST provide metric cards (confirmed this week, pending proofs, today's sessions), a date-range picker, and status filters: All, Pending Review, Confirmed, Cancelled, Expired.
- **FR-027**: A booking MUST NOT expire from "confirmed" or any later state.

**Cancellation and refunds**

- **FR-028**: Only the booking's own customer MAY cancel it, only while it is confirmed and the session has not started.
- **FR-029**: The free-cancellation deadline MUST equal the earlier of (confirmation time + 24 hours) and (session start − 24 hours), calculated on the server.
- **FR-030**: Cancelling at or before the deadline MUST result in "cancelled — refundable"; cancelling after it MUST result in "cancelled — forfeited".
- **FR-031**: Both cancellation outcomes MUST release the slot immediately.
- **FR-032**: Before the customer confirms cancellation, the interface MUST show the policy, the deadline in Cairo time, and whether this cancellation is refundable. At booking confirmation, a customer with no free window MUST be told so.
- **FR-033**: For refundable cancellations the system MUST collect the customer's InstaPay phone or handle and create a pending refund of 200 EGP; no automated refund may ever be attempted.
- **FR-034**: The admin area MUST list pending refunds and let an admin mark one complete with an InstaPay transfer reference, recording the time and admin identity.
- **FR-035**: Cancellation records MUST store who cancelled, when, any reason, and the deadline that applied.

**Notifications**

- **FR-036**: The system MUST email the studio admin address on every successful proof upload, and the customer on confirmation, rejection and cancellation.
- **FR-037**: Email MUST be the only notification channel; messaging apps are out of scope.
- **FR-038**: Email sending MUST occur only on the server and MUST NOT expose any secret to the browser (Constitution Principle VI).
- **FR-039**: Email failures MUST NOT block, delay or roll back any booking action, nor show an error to the customer.
- **FR-040**: Customer emails MUST follow the customer's language (Arabic right-to-left or English) with times in Cairo time.
- **FR-041**: Every email attempt MUST be recorded with booking, recipient, type, subject, outcome, provider message ID or error, and time; rate-limited sends MUST be flagged for retry.
- **FR-042**: The sender address and admin recipient address MUST be configurable without code changes.

**Language and time display**

- **FR-043**: The system MUST support Arabic (default) and English, setting page language and direction accordingly.
- **FR-044**: Content layout, navigation order and directional icons MUST mirror with the language direction; decorative glows and lighting MUST NOT.
- **FR-045**: Arabic pages MUST use an Arabic typeface and English pages a Latin typeface.
- **FR-046**: Email, phone and reference-code inputs MUST stay left-to-right in both languages.
- **FR-047**: The language switcher MUST be in the main navigation and its choice MUST persist across reloads and sessions.
- **FR-048**: All times are stored in UTC and displayed only in Cairo time, labelled as Cairo time, regardless of device timezone (Constitution Principle III).
- **FR-049**: All user-visible text MUST be available in both languages.

**Visual design**

- **FR-050**: The visual design MUST follow the 60/30/10 balance: dark neutrals about 60%, brand violet/purple/magenta about 30%, action red about 10%.
- **FR-051**: Action red MUST be used only on primary forward actions; error, warning, success and info states MUST use their own distinct colors, and destructive actions a muted outlined style.
- **FR-052**: The site MUST be dark-themed only in this version.
- **FR-053**: The design MUST provide the components listed in User Story 12 with their stated states.
- **FR-054**: Text MUST meet WCAG AA contrast and interactive targets MUST be at least 44×44 pixels.

**Quality**

- **FR-055**: Time calculations, the cancellation window and all status transitions MUST have automated test coverage before release (Constitution Principle V); booking, payment and cancellation logic MUST be written by a human developer (Constitution Principle I).

### Key Entities *(include if feature involves data)*

- **Booking** *(extends the booking from 001)*: Customer identity, name, email, phone; session start and end; fixed 200 EGP deposit; status (awaiting payment, proof uploaded, confirmed, expired, cancelled refundable, cancelled forfeited); hold deadline; confirmation time; rejection count and last rejection reason; cancellation time, canceller, reason and applied free-cancellation deadline; unique booking reference code — a short, system-generated uppercase alphanumeric code of 6–8 characters with a studio prefix (e.g. "LK-A7F3C2"), readable in an email subject line and suitable for use as an InstaPay transfer description.
- **Payment Proof**: One receipt image per booking: private storage location, original file name, size, type, uploader and upload time. Re-uploading after a rejection replaces the earlier proof while keeping a record of it.
- **Audit Log Entry**: Permanent record of every status change: booking, actor type (customer, admin, system), actor identity, previous and new status, reason, extra details, time.
- **Refund Record**: One per refundable cancellation: booking, customer, 200 EGP amount, customer's InstaPay phone/handle, status (pending, completed, rejected), refunding admin, InstaPay reference, refund time.
- **Notification Log Entry**: One per email attempt: booking, recipient, type (admin proof uploaded, customer confirmed, customer rejected, customer cancelled), subject, status (pending, sent, failed), provider message ID, error, time.
- **Studio Payment Details**: The studio's InstaPay handle, account holder name and mobile number (and QR code) shown at checkout, maintained by the studio.
- **Translation Content**: All user-visible text in Arabic and English, grouped by area (common, booking, checkout, admin, cancellation).

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: 100% of new bookings carry a 200 EGP deposit and a hold deadline exactly 12 hours after creation.
- **SC-002**: After tapping Reserve, customers see payment instructions in under 1 second.
- **SC-003**: 95% of test customers find the InstaPay details and reference code without help.
- **SC-004**: 0 successful attempts to alter the deposit, price, status or deadline from the browser, verified by security testing.
- **SC-005**: Receipt upload, validation and status change complete in under 3 seconds on a typical mobile connection.
- **SC-006**: 100% of non-image or oversize uploads are rejected; 0 receipts reachable without admin authorization; 100% of temporary receipt links stop working after 15 minutes.
- **SC-007**: 100% of "proof uploaded" bookings are left untouched by automatic expiry.
- **SC-008**: 100% of unpaid expired holds are released within 5 minutes of their deadline.
- **SC-009**: 100% of admin actions by non-admin users are refused with no data change.
- **SC-010**: 100% of status changes produce an audit record.
- **SC-011**: 100% of cancellation outcomes match the free-window rule across all boundary tests, and cancelled slots are bookable again within 1 second.
- **SC-012**: 100% of refundable cancellations appear in the Pending Refunds list; 0 automated refund attempts occur.
- **SC-013**: 0 booking actions fail because of email problems; 99% of admin proof-upload emails are sent within 3 seconds; 100% of email attempts are recorded.
- **SC-014**: 100% of user-visible text is available in Arabic and English with no raw translation keys shown; 100% of session times display in Cairo time regardless of device timezone.
- **SC-015**: No clipped text, horizontal scrolling or misaligned layout at any supported screen size in either direction; switching language loses no entered data.
- **SC-016**: 100% of primary action buttons use the action red and 0% of error, warning or info elements do; all text passes WCAG AA; all touch targets are at least 44×44 pixels.
- **SC-017**: The admin dashboard shows the 100 most recent bookings in under 1 second.

## Assumptions

- Customers have access to InstaPay on their phones, and verification of payments is done manually by studio staff checking their InstaPay account.
- Studio admins have accounts with the admin role assigned.
- The customer pays 200 EGP only; there is no additional package price. The original notes mention package options and a total price, but source document 001 states a uniform 2-hour session with a 200 EGP deposit for all bookings, so no package selection is included in this version.
- The studio's InstaPay handle, account holder name, mobile number and QR code are not yet confirmed; they are held as studio-maintained settings, with placeholder values until supplied, and must be provided before launch.
- The studio's verified email sending domain is not yet confirmed; development uses a placeholder sender, and the sender and admin addresses are configurable. Production sending requires the studio domain to be verified first.
- An unlimited number of rejections is allowed per booking; each starts a new 12-hour hold. Each rejection is logged so staff can spot abuse.
- The rejection hold of 12 hours is confirmed (source 004 sets it explicitly), settling the earlier "unconfirmed" note.
- Only confirmed bookings can be cancelled by customers; a booking with proof uploaded awaits admin action, and customers wanting out of an unpaid booking let it expire.
- Staff complete manual refunds within 48 hours of a refundable cancellation.
- Customers receive confirmation, rejection and cancellation emails in the language they were using on the site; the admin email is in English.
- Arabic is the default language; the dark theme is the only theme in this version.
- Slot definitions, Friday closure, double-booking prevention and UTC storage come from `001-slot-scheduling-availability`.
- Sign-in uses the project's existing identity provider with Google, phone and email options, and customer profile data can be read from it.

## Clarifications

### Session 2026-11-25

- Q: Should the booking reference code that customers copy into their InstaPay transfer description be short and human-readable, or is a machine-generated identifier acceptable? (Key Entities — Booking) → A: Short uppercase alphanumeric code, 6–8 characters with a studio prefix (e.g. "LK-A7F3C2") — readable in email subjects and in InstaPay reference fields.
