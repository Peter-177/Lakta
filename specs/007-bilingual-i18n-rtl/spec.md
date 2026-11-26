# Feature Specification: Bilingual Arabic (RTL) & English (LTR) Experience

**Feature Branch**: `007-bilingual-i18n-rtl`

**Created**: 2026-11-25

**Status**: Draft

**Input**: User description: "Create a specification for the feature described in doc/007-bilingual-i18n-rtl.md" — the site works in Arabic (right to left) and English (left to right). Decorative gradients and glows stay fixed in both directions, while directional content such as icons and card order mirrors. Times are stored in UTC and converted to Cairo time only when displayed.

**Builds on**: `001-slot-scheduling-availability` (slots and operating days) and `002-booking-payment-lifecycle` (customer and admin journeys). The language rules here apply to the screens and messages defined in `001`–`006`. Email events and delivery are defined in `006-email-notifications`.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Customer Uses a Natural Arabic Right-to-Left Site (Priority: P1)

An Egyptian customer opens the booking site on a phone for the first time. It appears in Arabic: text and layout flow right to left, Arabic type is easy to read, forward arrows point left, and dates and times read naturally in Arabic. The background violet glows stay where the design placed them.

**Why this priority**: Most customers use Arabic, so the booking journey must feel natural and trustworthy in it.

**Independent Test**: As a first-time visitor, complete the booking journey in Arabic on a phone and check language, direction, text, typography, icons, dates and decorative positions on every screen.

**Acceptance Scenarios**:

1. **Given** a visitor with no saved language choice and no language-specific link, **When** they open the site, **Then** it appears in Arabic, even if their device uses another language.
2. **Given** Arabic is active, **When** any page loads, **Then** the page is identified as Arabic and right to left, including to screen readers, and uses an Arabic typeface.
3. **Given** a customer views slot times, **When** they are shown, **Then** they are Cairo times with Arabic dates and "ص"/"م" indicators.
4. **Given** the same screen in both languages, **When** compared, **Then** content order and directional arrows mirror, but decorative glows stay at the same screen positions.

---

### User Story 2 - Customer Switches Language Without Losing Progress (Priority: P1)

An English-speaking customer selects "English" in the main navigation. The same page changes to English, left to right, with Latin type. Their selected date and slot and anything already entered remain. Later visits open in English.

**Why this priority**: International clients and agencies need the full English journey, and changing language must not make anyone start again.

**Independent Test**: Partly complete each interactive journey, switch language both ways, and verify the page, entries, selection, booking state and saved preference.

**Acceptance Scenarios**:

1. **Given** the Arabic site, **When** a customer selects "English" in the main navigation, **Then** the current page and all interface text change to English and left to right.
2. **Given** a selected date and slot, **When** the language changes, **Then** both remain selected.
3. **Given** entered form text or a chosen receipt file that has not been submitted, **When** the language changes, **Then** it remains.
4. **Given** a booking with a running countdown, **When** the language changes, **Then** the booking status and deadline do not change.
5. **Given** a customer chose a language, **When** they reload or return on the same browser, **Then** that language is used.
6. **Given** the English site, **When** the customer selects "العربية", **Then** the same preservation rules apply and the site changes to Arabic.

---

### User Story 3 - Session Times Are Always Shown in Cairo Time (Priority: P1)

A customer in London, Dubai or New York books for a trip to Cairo. Whatever timezone their device uses, session dates and times are shown in the studio's Cairo time and clearly labelled.

**Why this priority**: A time shown in the wrong zone could make a customer book or arrive at the wrong hour.

**Independent Test**: View the same sessions with several device timezones, in both languages, including overnight and daylight saving dates.

**Acceptance Scenarios**:

1. **Given** a session starting at 12:00 UTC on 5 December 2026, **When** viewed in any device timezone, **Then** it shows Saturday 5 December at "2:00 PM (Cairo Time)" in English or "٢:٠٠ م (توقيت القاهرة)" in Arabic.
2. **Given** an overnight slot, **When** viewed from another timezone, **Then** its Cairo calendar date and operating-day attribution follow `001`.
3. **Given** a date during Cairo daylight saving time, **When** a session is displayed, **Then** the Cairo time matches the slot the customer selected.
4. **Given** a language change, **When** the same session is displayed, **Then** only its language and format change, not the moment it represents.

---

### User Story 4 - Mixed Arabic and English Details Stay Readable (Priority: P1)

An Arabic-language customer types an English email address and a phone number beginning "+20", then copies a booking reference and InstaPay details. Characters stay in the correct order, and numbers can be entered with either an Arabic or English keyboard.

**Why this priority**: A reordered phone number or reference can break contact, payment checking or refunds.

**Independent Test**: In Arabic, enter and display representative emails, phone numbers, references, InstaPay details and mixed-language names and reasons, then copy and submit them.

**Acceptance Scenarios**:

1. **Given** Arabic is active, **When** a customer types or edits an email, phone number, InstaPay detail or reference code, **Then** it stays left to right with punctuation and "+" in the correct place.
2. **Given** Arabic-Indic digits are typed in a numeric detail, **When** submitted, **Then** they are treated the same as the matching Western digits.
3. **Given** a copyable payment detail or reference, **When** it is copied in either language, **Then** the copied value has its original character order and Western digits, ready to use in another app.
4. **Given** a name or rejection reason in either language, **When** displayed on a page in the other direction, **Then** its words and punctuation remain readable in the correct order.

---

### Edge Cases

- **Directional and fixed items**: Back, next and progress arrows mirror. Decorative glows, lighting, the logo and brand marks, photographs, QR codes and icons without a direction do not.
- **Language-specific links**: A link made for one language opens in that language without replacing the saved choice. Only using the language switcher changes the saved choice.
- **Preference unavailable**: If the browser cannot save preferences, switching still works for the current visit where possible, and the site otherwise defaults to Arabic.
- **Missing translation**: Missing text must be caught before release. If it still occurs, readable text in the other language is shown, never a blank label or internal key.
- **Switch during an action**: Changing language during an upload or submission does not repeat it, cancel it silently or lose its result.
- **Preserved slot becomes unavailable**: The selected time is preserved for context, but the customer is told it is unavailable. Preserving a selection does not reserve it.
- **Open messages**: Validation errors, warnings and confirmation screens change language without hiding their meaning or confirming an action.
- **Content entered by people**: Names, rejection reasons and cancellation reasons are shown as written and are not automatically translated.
- **Longer text and narrow screens**: Differences in Arabic and English text length do not cause clipping, overlap or horizontal scrolling.
- **Fonts unavailable**: Text remains readable with a suitable substitute while the preferred typeface loads or if it cannot load.
- **Device calendar differences**: Dates use the Gregorian calendar in both languages and do not shift by a day because of the device timezone.

## Requirements *(mandatory)*

### Functional Requirements

**Language choice**

- **FR-001**: The system MUST support Arabic, as the default, and English across all customer and admin screens.
- **FR-002**: A language switcher MUST be available in the main navigation on every screen, with each language named in its own script ("العربية" and "English"). It MUST be usable by keyboard, touch and screen reader.
- **FR-003**: A customer's explicit choice MUST persist across reloads and later visits in the same browser. A language-specific link determines the language of that visit; otherwise use the saved choice, then Arabic.
- **FR-004**: Switching MUST keep the current page, selected date and slot, entered values, unsubmitted receipt selection and booking state. It MUST NOT submit, repeat or silently cancel an action.
- **FR-005**: The customer's current language MUST be supplied to booking records for their emails as required by `006`.

**Text and content**

- **FR-006**: All system-provided text MUST be available in both languages, including labels, buttons, statuses, errors, empty and loading states, confirmations, accessibility labels, page titles and sign-in screens.
- **FR-007**: Studio-provided payment instructions, directions, preparation guidelines and policy text MUST be supplied in both languages. Admin screens and customer emails MUST follow these language rules; the studio admin notification remains English as defined in `006`.
- **FR-008**: Content written by customers or admins MUST be displayed as written, with its own text direction handled correctly.
- **FR-009**: Users MUST never see internal translation keys. Release checks MUST detect missing text in either language, with readable other-language text as the fallback.

**Direction and layout**

- **FR-010**: Every page MUST declare its active language and direction: Arabic right to left, English left to right, including for assistive technology.
- **FR-011**: Content alignment, navigation order, forms, cards and directional icons MUST follow the active direction.
- **FR-012**: Ambient glows, violet gradients and atmospheric effects MUST remain at the same screen positions in both directions. Logos, brand marks, photographs, QR codes and non-directional icons MUST NOT be mirrored.
- **FR-013**: Arabic text MUST use a legible Arabic typeface and English text a modern Latin typeface, with readable fallbacks.
- **FR-014**: Email, phone, InstaPay, booking-reference and transfer-reference fields and values MUST remain left to right without changing the direction of the surrounding page.

**Dates, times and numbers**

- **FR-015**: Stored timestamps MUST be UTC. Session dates, confirmation times, deadlines and other displayed times MUST be converted for display to Cairo time, including Cairo daylight saving rules, regardless of device timezone (Constitution Principle III).
- **FR-016**: Displayed clock times MUST be labelled as Cairo time. Arabic uses Arabic day and month names and "ص"/"م"; English uses English names and AM/PM. Both use the Gregorian calendar.
- **FR-017**: Language or device settings MUST NOT change a slot, operating day, deadline or countdown duration.
- **FR-018**: Arabic dates, times, amounts, counts and countdown digits MUST use Arabic-Indic numerals, with the deposit shown as "٢٠٠ ج.م". English MUST use Western numerals, with "200 EGP". Phone numbers, email addresses, references and copyable payment identifiers MUST keep Western digits in both.
- **FR-019**: Numeric input MUST accept both Arabic-Indic and Western digits and treat matching values the same.

**Quality**

- **FR-020**: All supported layouts MUST work in both directions on phone, tablet and desktop, down to 320 CSS pixels wide, without unintended horizontal scrolling, clipping or overlap.
- **FR-021**: Date and time behavior MUST have passing automated tests before release (Constitution Principle V). This feature MUST NOT change booking, cancellation or payment rules.

### Key Entities *(include if feature involves data)*

- **Language Preference**: A browser's explicit choice of Arabic or English.
- **Booking Language** *(used by `006`)*: The customer's language saved for notifications about a booking.
- **Translation Content**: Equivalent Arabic and English system text, grouped into common, booking, checkout, admin, cancellation, errors and notifications.
- **Studio Localized Content**: Arabic and English payment instructions, directions, preparation guidelines and policy text.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: 100% of system and studio interface text is available in Arabic and English, with 0 internal translation keys visible in release testing.
- **SC-002**: Every screen has 0 unintended horizontal scrolling, clipping, overlap or broken alignment in either language at agreed phone, tablet and desktop sizes, including 320 CSS pixels wide.
- **SC-003**: 100% of displayed session times match the correct Cairo time across all tested device timezones, languages, overnight slots and daylight saving cases.
- **SC-004**: In all language-switching tests, 0 selections or entered values are lost, 0 actions are duplicated and 0 page errors occur.
- **SC-005**: 100% of tested emails, phone numbers, payment details and references keep the correct order when entered, displayed and copied in Arabic.
- **SC-006**: 100% of tested decorative elements remain in the same screen positions between languages, while all listed directional controls mirror.
- **SC-007**: 95% of test users can find the language switcher and complete their booking task in their chosen language without help.

## Assumptions

- **Scope**: Only Arabic and English are included. Automatic translation, other languages and a language preference synced across a user's devices are not included.
- Arabic uses Egyptian regional conventions. The source suggests Cairo or Tajawal for Arabic and Geist or Inter for English; the final choice belongs to design or planning.
- The source permits both numeral styles but gives Arabic-Indic digits in Arabic date, time and money examples. FR-018 makes that the consistent display rule, with Western digits for identifiers.
- One source example uses "ظهراً" for 2:00 PM, while its requirements use "ص"/"م". This specification uses "ص"/"م", consistent with `002`.
- The studio admin notification is English under `006`; the admin website supports both languages under `002`.
- Names and reasons are not translated. Studio staff provide approved translations for studio content before release.
- The existing sign-in service must provide or allow Arabic and English sign-in screens. This must be checked during planning.
- Translation wording requires review by a fluent speaker. Supported browsers and test screen sizes are agreed during planning.
- Colors, glow appearance and general component design are covered by the design system source `doc/008-design-system-ui.md`; this feature governs their behavior when direction changes.
