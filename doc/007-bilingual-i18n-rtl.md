# Feature Specification: Bilingual Arabic (RTL) & English (LTR) Localization

**Feature Branch**: `007-bilingual-i18n-rtl`

**Created**: 2026-11-24

**Status**: Draft

**Input**: User description: "Bilingual: Arabic (RTL) + English (LTR). Decorative gradients/glows stay direction-fixed in both RTL and LTR; only content-direction elements (icons, card order) mirror. All timestamps stored as UTC (timestamptz); display conversion to Africa/Cairo happens at render time only."

---

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Egyptian Customer Experiences Native Arabic RTL Interface (Priority: P1)

An Egyptian customer opens the Lakta Media booking platform on their mobile device. The system defaults to Arabic (`ar-EG`), rendering an authentic right-to-left layout. Headings and interface elements utilize a high-quality Arabic typeface (e.g. Cairo or Tajawal), with natural right-aligned text flow, flipped navigation arrows (e.g., forward arrows pointing left), and localized date displays ("السبت، ٥ ديسمبر - الساعة ٢:٠٠ ظهراً بتوقيت القاهرة"). Ambient background violet glows and decorative lighting gradients maintain their fixed spatial orientation, creating a consistent cinematic brand aesthetic that does not unnaturally invert.

**Why this priority**: The primary demographic in Cairo interacts with mobile services primarily in Arabic. A native RTL experience is critical for usability and trust.

**Independent Test**: Can be tested by loading the application under `locale=ar`, validating that `html[dir="rtl"]` and `html[lang="ar"]` are set, inspecting layout mirroring, and verifying all text and dates are rendered in Arabic.

**Acceptance Scenarios**:

1. **Given** the customer requests the Arabic site, **When** the root layout renders, **Then** `<html>` has `dir="rtl"` and `lang="ar"`, with body typography using Arabic font styling.
2. **Given** an Arabic customer views slot times, **When** slots are displayed, **Then** timestamps are rendered in Cairo local time with Arabic AM/PM indicators ("ص" / "م").
3. **Given** decorative background glow effects, **When** the page switches from LTR to RTL, **Then** the ambient glow coordinates remain direction-fixed (do NOT mirror).

---

### User Story 2 - International Customer Switches to English LTR (Priority: P1)

An English-speaking customer or commercial agency in Cairo visits the site. They click the language switcher in the header ("English"). The interface smoothly shifts to English (`en`), applying `dir="ltr"`. Typography switches to the clean Latin font (Geist/Inter). Content elements, navigation order, and form layouts adapt to left-to-right alignment, while studio dates and times remain accurately localized to `Africa/Cairo` time zone ("Saturday, Dec 5 at 2:00 PM Cairo Time").

**Why this priority**: Lakta Media serves international clients and agencies requiring full English functionality.

**Independent Test**: Can be tested by toggling between Arabic and English, verifying that path/cookie locale updates, UI strings switch instantly, and active booking state is preserved.

**Acceptance Scenarios**:

1. **Given** a customer toggles language to English, **When** updated, **Then** `<html>` has `dir="ltr"` and `lang="en"`, and all UI labels switch to English.
2. **Given** a customer is midway through selecting a slot, **When** they switch languages, **Then** their selected date and slot are preserved in state.

---

### User Story 3 - Render-Time UTC to Africa/Cairo Timezone Localization (Priority: P2)

A customer living in London or Dubai accesses the booking website to book a photo session for an upcoming trip to Cairo. The customer's device clock is set to GMT or Gulf Standard Time. Because the system strictly converts UTC timestamps to `Africa/Cairo` at render time, the customer is shown session times in Cairo studio time rather than their device's local timezone, preventing accidental off-hour reservations.

**Why this priority**: Prevents scheduling misunderstandings for cross-border or travelling customers booking sessions in Cairo.

**Independent Test**: Can be tested by mocking browser timezone to `America/New_York` or `Europe/London` and verifying that rendered slot times display in `Africa/Cairo`.

**Acceptance Scenarios**:

1. **Given** a booking stored at `2026-12-05T12:00:00Z`, **When** rendered for a user in any device timezone, **Then** the UI explicitly displays `2:00 PM (Cairo Time)` / `٢:٠٠ م (توقيت القاهرة)`.

---

### Edge Cases

- **Mixed-Direction Form Inputs (Bidi)**: An Arabic customer types an English email address, phone number (`+20 ...`), or InstaPay reference code. How does the form handle this? Inputs for emails, phone numbers, and codes specify `dir="ltr"` or use unicode isolation (`dir="auto"`) to prevent reversed punctuation or mangled phone number formats.
- **Direction-Fixed Ambient Lighting vs Content Icons**: Chevrons pointing to the "next" step must point left in RTL and right in LTR. In contrast, the violet studio logo and ambient atmospheric backdrop glows must NOT flip. The styling architecture isolates decorative glow components from layout flex/grid transformers.
- **Arabic Numbers vs Western Arabic Numerals**: How are numbers rendered? The system supports both Arabic-Indic numerals (`١٢٣`) and Western Arabic numerals (`123`), standardizing on clear, legible numeric displays for financial amounts (200 EGP / ٢٠٠ ج.م).

---

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The system MUST support two primary locales: Arabic (`ar`, default/primary) and English (`en`).
- **FR-002**: The root layout MUST dynamically set the `dir` attribute (`dir="rtl"` for Arabic, `dir="ltr"` for English) and `lang` attribute.
- **FR-003**: The typography system MUST load and apply an optimized Arabic typeface (e.g. Cairo or Tajawal) for Arabic routes and a modern Latin font (Geist/Inter) for English routes.
- **FR-004**: Content layouts, navigation hierarchies, flex/grid directions, and directional icons (chevrons, back/forward arrows) MUST mirror according to the active locale direction.
- **FR-005**: Decorative elements, including ambient background glows, violet lighting gradients, and fixed atmospheric effects, MUST remain direction-fixed in both RTL and LTR.
- **FR-006**: All timestamps MUST be stored in UTC in the database (Constitution Principle III).
- **FR-007**: Timestamp conversion to `Africa/Cairo` MUST occur exclusively at presentation/render time using `Intl.DateTimeFormat` with explicit timezone `Africa/Cairo` (Constitution Principle III).
- **FR-008**: Form inputs for phone numbers, email addresses, and payment reference numbers MUST maintain left-to-right text entry (`dir="ltr"`) to prevent character reordering in Arabic mode.
- **FR-009**: The language switcher MUST be accessible from the global navigation bar and MUST persist user locale preference across page reloads and sessions.

---

### Key Entities *(include if feature involves data)*

- **`i18n Dictionaries`** (JSON / TypeScript structured objects):
  - `common`: Navigation, language names, buttons, common labels.
  - `booking`: Calendar labels, slot status indicators, session details.
  - `checkout`: InstaPay instructions, deposit explanation, countdown timer labels.
  - `admin`: Verification status labels, rejection prompts, audit logs.
  - `cancellation`: Policy terms, deadline countdown, refund notifications.

---

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: 100% of user-facing UI strings are translated and localized; zero raw translation keys displayed in production.
- **SC-002**: Zero layout clipping, horizontal scroll leaks, or broken alignments across all responsive breakpoints in both RTL and LTR.
- **SC-003**: 100% of rendered session times display in `Africa/Cairo` time zone regardless of client device time zone settings.
- **SC-004**: Switching languages executes seamlessly with zero lost input state or page errors.

---

## Assumptions

- Arabic is the primary default language for local Egyptian clients, with English readily accessible for international clients and agency teams.
- All studio operational hours and communication adhere to Cairo standard wall-clock time.
