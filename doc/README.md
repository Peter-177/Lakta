# Lakta Media Production — Master Project Documentation

**Project**: Photography Studio Booking Website ("Lakta Media Production")  
**Repository Root**: `media-Production/`  
**Specification Framework**: GitHub SpecKit (`.specify/`)  
**Status**: Specification Complete / Ready for Implementation  
**Created**: 2026-11-24  

---

## 1. Executive Summary & Architecture Overview

Lakta Media Production is a bespoke web application engineered for booking professional photography studio sessions in Cairo, Egypt. The platform replaces manual social media messaging and informal scheduling with an automated, state-machine-driven reservation engine backed by manual InstaPay transfer verification.

### Technology Stack

| Layer | Technology | Rationale & Architectural Constraints |
| :--- | :--- | :--- |
| **Framework** | Next.js 16 (App Router) | Server Components, Server Actions, modern Turbopack compilation. |
| **Language** | TypeScript (Strict Mode) | Zero implicit `any`, complete compile-time type safety across models and APIs. |
| **Database** | Supabase (PostgreSQL 15+) | Enforces concurrency control, unique constraints, and UTC `timestamptz` storage. |
| **Object Storage** | Supabase Storage | Private bucket for payment receipts; time-limited signed URL generation. |
| **Authentication** | Clerk Auth | Multi-channel customer authentication and server-side RBAC admin roles. |
| **Email Dispatch** | Resend | Server-side transactional email dispatch with non-blocking error handling. |
| **Styling** | Tailwind CSS v4 (CSS-first) | Configured via `@theme` in `globals.css`; native RTL/LTR mirroring. |
| **Localization** | Bilingual i18n (Arabic RTL / English LTR) | Dynamic `dir` switching, Cairo time zone rendering, localized typography. |

---

## 2. Booking Lifecycle State Machine

The entire booking workflow is managed by a deterministic server-side finite state machine (FSM). Client input is never trusted to alter state.

```mermaid
stateDiagram-v2
    [*] --> pending_payment: Customer selects available slot
    
    pending_payment --> expired: 12 hours elapse with no proof uploaded
    expired --> [*]: Slot freed to available inventory
    
    pending_payment --> proof_uploaded: Customer uploads InstaPay receipt before expiry
    note right of proof_uploaded
        Auto-expiry stops.
        Waits indefinitely for admin.
    end note
    
    proof_uploaded --> confirmed: Admin verifies receipt and confirms
    proof_uploaded --> pending_payment: Admin rejects receipt (needs re-upload window)
    
    confirmed --> cancelled_refundable: Cancelled within free window\nmin(confirmed_at + 24h, session_start - 24h)
    confirmed --> cancelled_forfeited: Cancelled after free window
    
    cancelled_refundable --> [*]: Slot freed; Admin manually refunds 200 EGP via InstaPay
    cancelled_forfeited --> [*]: Slot freed; Deposit forfeited
```

### State Definitions

1. `pending_payment`: Initial reservation state. The slot is held exclusively. Has `expires_at = created_at + 12 hours`.
2. `expired`: Terminal state triggered when 12 hours elapse without receipt upload. Slot immediately reverts to available inventory.
3. `proof_uploaded`: Customer submitted receipt screenshot to private storage. Auto-expiry timer stops; booking waits indefinitely for admin action.
4. `confirmed`: Admin validated payment proof. `confirmed_at` is stamped. Customer UI updates and confirmation email is dispatched.
5. `cancelled_refundable`: Booking cancelled within the free cancellation window: `min(confirmed_at + 24h, session_start - 24h)`. Studio manually refunds 200 EGP via InstaPay.
6. `cancelled_forfeited`: Booking cancelled after the free window expires. Deposit is retained by studio.

---

## 3. Database Architecture & Concurrency Control

In strict compliance with the **Media Production Constitution (Principle II)**, data integrity and double-booking prevention are enforced at the database layer.

### Anti-Double-Booking Constraint
Application-level locks and transaction checks can fail under extreme concurrency. To guarantee zero double-bookings:
```sql
-- Partial unique index preventing overlapping active bookings for the same studio slot
CREATE UNIQUE INDEX idx_unique_active_studio_slot ON bookings (
    studio_id,
    slot_start_utc
) WHERE status IN ('pending_payment', 'proof_uploaded', 'confirmed');
```
*Note: Any concurrent booking attempt on the same slot encounters a Postgres unique constraint violation error, ensuring exactly one reservation succeeds.*

### Timezone Representation (Principle III)
All dates and timestamps (`slot_start_utc`, `slot_end_utc`, `created_at`, `expires_at`, `confirmed_at`) MUST be stored in UTC as `timestamptz`. Rendering conversion to `Africa/Cairo` occurs exclusively at the client or presentation boundary.

---

## 4. SpecKit Specification Index

The project is decomposed into standalone, fully specified feature documents located in this `doc/` directory, structured for immediate execution by SpecKit:

| Spec File | Feature Name | Description |
| :--- | :--- | :--- |
| [`001-slot-scheduling-availability.md`](./001-slot-scheduling-availability.md) | Slot Scheduling & Concurrency | Operating hours (Sat-Thu), 2-hour slots, Friday closure, anti-double-booking. |
| [`002-customer-booking-instapay.md`](./002-customer-booking-instapay.md) | Customer Booking & InstaPay Flow | Clerk authentication, 200 EGP deposit, 12h countdown timer, payment instructions. |
| [`003-payment-proof-storage.md`](./003-payment-proof-storage.md) | Payment Proof Upload & Storage | Private Supabase bucket, signed URL inspection, file validation, state transition. |
| [`004-admin-dashboard-review.md`](./004-admin-dashboard-review.md) | Admin Dashboard & Verification | Role-based approval/rejection, auto-expiry cron worker, audit logging. |
| [`005-cancellation-refund-policy.md`](./005-cancellation-refund-policy.md) | Cancellation & Refund Engine | Mathematical cancellation window, refundable/forfeited transitions, manual refund log. |
| [`006-email-notifications-resend.md`](./006-email-notifications-resend.md) | Resend Email Notifications | Non-blocking server dispatch, proof-uploaded & confirmed events, bilingual copy. |
| [`007-bilingual-i18n-rtl.md`](./007-bilingual-i18n-rtl.md) | Bilingual Arabic RTL & English LTR | Next.js App Router i18n, Cairo timezone formatting, directional mirroring rules. |
| [`008-design-system-ui.md`](./008-design-system-ui.md) | Design System & 60/30/10 Palette | Brand palette, dedicated CTA red, isolated error colors, fixed-coordinate glow. |

---

## 5. Unresolved Specifications & Clarification Register

The table below records the status of project specifications and stakeholder decisions:

| ID | Topic | Resolution / Confirmed Specification | Status |
| :--- | :--- | :--- | :--- |
| **UNC-01** | Last Daily Slot Start Time | **Confirmed: 2:00 AM** (Final session runs from 02:00 AM to 04:00 AM Cairo time). | **Resolved** |
| **UNC-02** | Service Packages & Duration | **Confirmed: Uniform 2-hour duration** across all sessions with fixed 200 EGP deposit. | **Resolved** |
| **UNC-03** | Rejected Proof Re-upload Expiry | **Confirmed: Fresh 12-hour countdown** starting from the moment the admin marks rejection. | **Resolved** |
| **UNC-04** | Studio Capacity / Rooms | **Confirmed: Single studio, single resource** (one booking queue, zero parallel bookings). | **Resolved** |
| **UNC-05** | Resend Sender Email Domain | Development uses placeholder sender (`onboarding@resend.dev` / `notifications@laktamedia.com`); production domain DNS records pending studio domain acquisition. | In Progress (Placeholder Active) |
| **UNC-06** | Overall Delivery Deadline | Development proceeding milestone by milestone; formal launch date pending stakeholder timeline. | Pending Stakeholder Input |
