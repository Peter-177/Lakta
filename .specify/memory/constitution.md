<!--
SYNC IMPACT REPORT (remove before commit)
=========================================
Version change: 1.0.0 → 1.1.0
Bump type: MINOR — new principle (VII) and new section (Technology Stack) added.
Added sections:
  - Technology Stack (new: mandated libraries, Clerk/Supabase constraints, private storage rule)
Added principles:
  - VII. Internationalization via next-intl with Logical CSS (new)
Modified sections:
  - Security Requirements: added Clerk+Supabase RLS third-party auth rule
  - Development Workflow: added i18n checklist item (Principle VII compliance)
Removed sections: none
Follow-up TODOs: none — all placeholders resolved
-->

# Media Production Constitution

## Core Principles

### I. Human-Authored Sensitive Logic
All booking, cancellation, and payment logic MUST be written by a human developer.
AI tools (including Claude Code) are permitted for review and suggestion only; they MUST NOT
author the implementation of these critical flows. This boundary exists because errors in
financial or booking logic carry direct user-facing and financial consequences that require
human accountability and deliberate review.

### II. Database-Level Data Integrity
Any constraint designed to prevent data conflicts — including but not limited to double bookings —
MUST be enforced at the database level (e.g., via unique constraints, exclusion constraints, or
transactions with appropriate isolation). Frontend-only validation is insufficient and MUST NOT
be the sole guard against conflicting writes.

### III. UTC Timestamps with Localized Display
All timestamps MUST be stored in UTC using the `timestamptz` type (or the equivalent in the
chosen data store). Conversion to the `Africa/Cairo` time zone MUST be applied exclusively at
the display/presentation layer. Time zone logic MUST NOT bleed into storage, business logic,
or API contracts.

### IV. Server-Side Authorization and Mutations
Any operation that modifies a booking status or financial transaction MUST be executed on the
server via a Next.js Server Action or API route. Authorization checks — including Clerk-based
admin access verification — MUST be performed server-side on every privileged action. Client-side
checks (e.g., hiding UI elements by role) are permitted as UX enhancements only and MUST NOT be
treated as security boundaries.

### V. Test Coverage for Time and State Logic
All logic involving time calculations and all state machine transition logic MUST have unit
test coverage before the implementing PR is merged. Tests MUST be written and passing for the
affected paths; partial coverage of a new state transition is not sufficient to merge.

### VI. Secret Exclusion from Client Code
No API keys, secrets, tokens, or credentials of any kind MUST be included in client-side code,
bundled JavaScript, or any artifact delivered to the browser. Secrets MUST be accessed
exclusively via server-side environment variables and MUST NOT be exposed in client bundles,
source maps, or API responses. Environment variables containing secrets MUST NOT use the
`NEXT_PUBLIC_` prefix, as that prefix causes Next.js to embed the value in the client bundle.

### VII. Internationalization via next-intl with Logical CSS
The project MUST use **next-intl** as the internationalization library for Arabic (RTL) and
English (LTR) support. RTL layout MUST be implemented using CSS logical properties
(e.g., `margin-inline-start`, `padding-inline-end`, `border-inline-start`) rather than separate
LTR/RTL stylesheets or direction-specific physical overrides. Tailwind CSS logical property
utilities (e.g., `ps-*`, `pe-*`, `ms-*`, `me-*`) MUST be preferred over their physical
equivalents (`pl-*`, `pr-*`, `ml-*`, `mr-*`) in all layout and spacing contexts. A single code
path MUST handle both directions; duplication between LTR and RTL variants is a violation of
this principle.

## Technology Stack

The following technologies are mandated for this project. Deviations require a constitution
amendment.

| Concern | Mandated Technology |
|---|---|
| Framework | Next.js (App Router), TypeScript |
| Styling | Tailwind CSS |
| Auth | Clerk — role-based admin access stored in Clerk user metadata, checked server-side |
| Database | Supabase (Postgres) |
| File Storage | Supabase Storage — private buckets, signed URLs only |
| Email | Resend — admin notifications on booking/proof-upload events, server-side only |
| Server Logic | Next.js API routes and Server Actions — no separate backend service |
| i18n | next-intl — Arabic (RTL) + English (LTR) |

**Clerk user ID type constraint**: Clerk user IDs are strings, not UUIDs. Any Supabase column
that references a Clerk user MUST be typed `text`, not `uuid`. Applying a `uuid` column type to
a Clerk user ID is a silent data integrity failure that will cause FK lookups to fail at runtime.

**Supabase RLS + Clerk integration**: Row Level Security policies that reference the authenticated
Clerk user MUST use Supabase's third-party auth (JWT) integration. The deprecated JWT template
approach MUST NOT be used. This is the only supported integration path for Clerk + Supabase RLS.

**Private storage access**: Payment-proof uploads and any other sensitive files MUST be stored in
private Supabase Storage buckets and accessed exclusively via server-generated signed URLs.
Direct public bucket URLs to sensitive uploads MUST NOT be generated or served to clients.

## Security Requirements

Principles IV and VI define the security floor. Additional requirements:

- Server Actions and API routes MUST validate the caller's Clerk identity and role authorization
  before performing any mutation.
- Security-relevant changes (auth logic, payment integration, booking mutations) MUST receive
  a dedicated security-focused review pass before merge.
- Supabase RLS policies that check user identity MUST reference claims populated by Clerk's
  third-party auth (JWT) integration. The deprecated JWT template integration MUST NOT be used.
- Resend email calls MUST be made exclusively from server-side code (Server Actions or API
  routes). Email dispatch logic MUST NOT exist in client components or be callable from the
  browser.

## Development Workflow

- PRs that touch booking, cancellation, or payment logic MUST state in the PR description that
  the implementation was authored by a human developer (Principle I compliance).
- Unit tests for time calculation and state machine logic (Principle V scope) MUST be present
  and passing in CI before merge.
- Database migrations that add or modify integrity constraints MUST include a rollback
  migration.
- Code review MUST verify compliance with this constitution for every PR that touches booking,
  payment, or authorization flows.
- PRs that add or modify internationalized UI MUST verify correct layout in both Arabic (RTL)
  and English (LTR) locales and MUST use only logical CSS properties for directional spacing
  (Principle VII compliance).

## Governance

This constitution supersedes all other development guidelines for this project. Amendments
require:

1. A written proposal describing the change and its rationale.
2. Approval from the project lead before the change takes effect.
3. A version bump per the semantic versioning policy below.

**Versioning Policy**:
- MAJOR: Removal or redefinition of an existing principle.
- MINOR: Addition of a new principle or materially expanded guidance in an existing section.
- PATCH: Clarifications, wording improvements, or non-semantic refinements.

All PRs that touch flows governed by this constitution MUST include a checklist item confirming
compliance with the relevant principles.

**Version**: 1.1.0 | **Ratified**: 2026-11-24 | **Last Amended**: 2026-11-25
