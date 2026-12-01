# Feature Specification: Visual Design System & UI Components

> ## Amendment 2026-12-01: redesign (branch `010-site-redesign`)
>
> Asked for by the user: easier on the eye, modern, elegant. The 60/30/10 split and the logo violet stay. **Where this conflicts with an earlier section, this wins.**
>
> - The lavender tint leaves the neutrals: background `#F7F6F4`, stone surfaces `#EFEDE9`, border `#E1DED8`, ink `#1C1A26` (secondary `#4B4756`, muted `#65606E`). Violet `#6D28D9` is the only accent. The logo's own ground `#130C2B` is used for one panel on the home page.
> - Faces: Alexandria for headings, IBM Plex Sans Arabic for text; both draw Arabic and Latin. **Until now no project font loaded:** the font variables sat below `body`, so the browser used its system face.
> - One button pair (`.btn-primary`, `.btn-secondary` in `globals.css`), one radius family, one focus ring. No glow shadows and no blurred navbar. Weight 600 is the heaviest.
> - Motion answers the pointer or shows a change of state only; nothing animates on load or on scroll.
> - No stock photographs: they would show customers a studio that is not this one. The home page uses the logo inside a viewfinder frame taken from it, until the studio supplies photographs.
> - The values live in `media-production/src/app/globals.css`.

> ## Amendment 2026-11-26: light 60/30/10 theme
>
> Approved by the user. **Where this conflicts with the text below, this section wins.**
>
> - A single light theme replaces the dark one. There is no dark mode.
> - 60% off-white background `#F8F7FB`.
> - 30% white cards `#FFFFFF`, lavender surfaces `#EEEBF7`, navy text `#1E1B2E` (secondary `#55516B`, muted `#64607C`).
> - 10% the logo's violet `#6D28D9` (hover `#5B21B6`) for primary buttons, links and selections. Primary buttons are no longer red.
> - Red `#B91C1C` is only for errors and rejection. Success `#046C4E`, warning `#9A4A06`, information `#1D4ED8`.
> - Decorative background glows are removed.
> - The values live in `media-production/src/app/globals.css`.


**Feature Branch**: `008-design-system-ui`

**Created**: 2026-11-25

**Status**: Draft

**Input**: User description: "Create a specification for the feature described in doc/008-design-system-ui.md" — colors taken from the studio logo are used in a 60/30/10 split: dark neutrals (60%), brand violet, purple and magenta for accents, glows and gradients (30%), and a red for primary action buttons only (10%). Errors and warnings use separate colors. Decorative gradients and glows stay fixed in both Arabic and English, while only directional content mirrors.

**Builds on**: `002-booking-payment-lifecycle` (booking statuses and screens) and `007-bilingual-i18n-rtl` (language and direction behavior). This specification defines how the screens in `001`–`007` look and how shared interface pieces behave. It does not change booking, payment or cancellation rules.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Visitor Experiences a Cohesive Studio Brand and Finds the Next Step (Priority: P1)

A visitor arrives at the Lakta Media Production site and sees a dark, cinematic photography studio style. Dark neutral surfaces dominate, violet and magenta light adds atmosphere, text is crisp, and the main next step, such as "Reserve Studio Slot" or "Upload Receipt", stands out in the action red.

**Why this priority**: The look builds trust in a creative studio, and a clear main action helps customers complete a booking.

**Independent Test**: Review the agreed reference screens at phone, tablet and desktop sizes for color roles, color balance, readability and the main action.

**Acceptance Scenarios**:

1. **Given** any agreed reference screen, **When** its visible interface colors are reviewed, **Then** dark neutrals cover at least 60%, brand accents and glows no more than 30%, and action red no more than 10%.
2. **Given** a screen with a primary forward action, **When** it is shown, **Then** that action uses a solid action red treatment and secondary actions do not compete with it.
3. **Given** main text on a studio dark surface, **When** contrast is measured, **Then** it is at least 7:1.
4. **Given** any text or button state, **When** contrast is measured against its actual background, **Then** it meets at least 4.5:1, or 3:1 for large text.

---

### User Story 2 - Errors, Warnings and Destructive Actions Cannot Be Mistaken for the Main Action (Priority: P1)

A customer enters an invalid phone number, has a receipt rejected or is about to cancel. The message or action has its own treatment, with words and an icon or outline, and does not look like a solid red button inviting them to continue.

**Why this priority**: Confusing a warning or a destructive action with the main action could cause costly mistakes, such as losing a deposit.

**Independent Test**: Trigger every validation, status and destructive action, then check them in color and without color.

**Acceptance Scenarios**:

1. **Given** a validation error or rejection notice, **When** shown, **Then** it uses the error treatment with an icon and explanatory text, never the action red.
2. **Given** a booking awaiting review, **When** its status is shown, **Then** it uses the warning treatment with a text label.
3. **Given** "Reject Proof", "Cancel Booking" or the final cancellation confirmation, **When** shown, **Then** it uses a muted or outlined destructive style, never a solid action red fill.
4. **Given** a user who cannot distinguish colors, **When** viewing statuses and actions, **Then** words, icons, shape or outline still make their meaning clear.

---

### User Story 3 - Shared Components Make Booking and Review Clear (Priority: P1)

Customers choose slots, watch their hold countdown, copy payment details, upload receipts and check statuses. Admins inspect receipts and decide. The same interface pieces behave consistently in each journey, on phones and desktops, with touch or keyboard.

**Why this priority**: These pieces carry the core booking and review tasks, so unclear or inaccessible controls would block them.

**Independent Test**: Show each component in all its states in both languages, then complete its task by touch, keyboard and screen reader.

**Acceptance Scenarios**:

1. **Given** available, selected, pending and reserved slots, **When** the slot picker is shown, **Then** each is visibly and verbally distinct, and pending and reserved slots cannot be selected.
2. **Given** an active hold, **When** the customer views the countdown, **Then** the remaining time is persistently visible during checkout, and an expired hold has a clear expired state.
3. **Given** a receipt upload, **When** a customer chooses a file, **Then** they can browse or drag and drop where supported, preview it, see progress and get clear validation and retry feedback.
4. **Given** the InstaPay payment card, **When** a customer copies a value, **Then** the correct value is copied and success or failure is announced.
5. **Given** an admin review window, **When** opened, **Then** the receipt is readable, confirm is the primary action, reject is visibly secondary and destructive, and keyboard users can use and close the window predictably.
6. **Given** any phone control, **When** measured, **Then** its touch area is at least 44×44 CSS pixels.

---

### User Story 4 - Studio Lighting Stays Fixed When Direction Changes (Priority: P2)

A customer switches between Arabic and English. Text, cards and directional arrows mirror, but the atmospheric light, such as a purple glow near the upper right of the hero area, stays where it was.

**Why this priority**: It preserves the studio's lighting design, but booking works without it.

**Independent Test**: Compare the same screens in both directions with moving effects paused.

**Acceptance Scenarios**:

1. **Given** a glow positioned 80% across and 20% down its area, **When** direction changes, **Then** it remains at that position.
2. **Given** the same page in both languages, **When** compared, **Then** content order and directional icons mirror, while decorative gradients, glows and lighting do not.

---

### Edge Cases

- **No primary action**: A screen with no forward action does not need action red.
- **Several actions**: Only the main next step in each view or decision area uses the solid action red. Repeated items in a list or slot grid do not each add a competing red button.
- **Unavailable controls**: Disabled, loading and unavailable controls look inactive, state why where that is not obvious, and cannot trigger an action. A loading button cannot be submitted twice.
- **Small screens and longer translations**: At widths down to 320 CSS pixels, content wraps or rearranges without clipped controls or horizontal scrolling.
- **Large text**: At 200% text zoom, information and actions remain usable.
- **Reduced motion**: When requested by the user, nonessential movement is removed or reduced without hiding progress or status.
- **Photographs and effects**: Text placed over a photograph or glow remains readable at every part of its background.
- **Preview or QR image fails**: A clear fallback appears. Payment details remain readable and copyable, and a receipt is never described as uploaded until the upload succeeds.
- **Other device color preference**: The site remains dark even when the device prefers a light theme.

## Requirements *(mandatory)*

### Functional Requirements

**Palette and balance**

- **FR-001**: The system MUST use these source colors as its named color roles:

  | Role | Colors |
  |------|--------|
  | Backgrounds | Base `#0A0D14`, surface `#121622`, raised surface `#1A2030`, decorative border `#1F2738` |
  | Text | Main `#F4F5F7`, secondary `#C4C7D4`, muted `#8E94A8` |
  | Brand accents | Violet `#7C3AED`, purple `#9333EA`, magenta `#C026D3` |
  | Primary action | Red `#E11D48`, hover `#BE123C`, pressed `#9F1239` |
  | Status | Error `#F43F5E`, warning `#F59E0B`, success `#10B981`, information `#0EA5E9` |

- **FR-002**: Shared color roles MUST be defined once and reused consistently. Brand accents and glows may also use transparent versions of their colors.
- **FR-003**: On agreed reference screens, dark neutrals MUST cover at least 60% of visible interface area, brand accents and glows no more than 30%, and action red no more than 10%. Photographs, receipt previews and QR images are excluded from this measurement.
- **FR-004**: Solid action red MUST be reserved for primary forward actions such as Reserve, Upload Receipt, Confirm Booking and Save. It MUST NOT identify errors, warnings, status or destructive actions.
- **FR-005**: Errors, warnings, success and information MUST use their separate status roles. Every status MUST also have a localized text label and a non-color cue. Because the error and action colors look similar, errors MUST use an icon and text with a tinted or outlined treatment, never a solid button-like fill.
- **FR-006**: Destructive actions, including Reject Proof and Cancel Booking and their final confirmations, MUST use an outlined destructive treatment: error red `#F43F5E` border and label text with a transparent fill. A solid fill MUST NOT be used for destructive actions.
- **FR-007**: The product MUST use its dark theme only in this version.

**Accessibility and responsive behavior**

- **FR-008**: All text, in every state and against its actual background, MUST meet WCAG 2.1 AA contrast: at least 4.5:1 for normal text and 3:1 for large text. Main text on studio dark surfaces MUST be at least 7:1. Essential control boundaries, focus indicators and meaningful icons MUST have at least 3:1 contrast with adjacent colors.
- **FR-009**: Where a listed color does not meet FR-008 for a use, that combination MUST NOT be used. An accessible companion shade of the same color family or a different treatment MUST be used and documented. In particular: (1) brand accent colors (violet, purple, magenta) MUST NOT be used for normal-size text on the listed dark surfaces — labels and body copy MUST use main text `#F4F5F7` or secondary text `#C4C7D4`; brand accents are reserved for decorative elements, icons and large display text only; (2) the decorative border MUST NOT be the only boundary of a control; (3) normal-size labels on `#E11D48` MUST use pure white.
- **FR-010**: All controls MUST be keyboard operable with a clearly visible focus indicator, meaningful accessible names and announced state changes. Countdown updates MUST be available to assistive technology without announcing every second.
- **FR-011**: Phone touch targets for buttons, slot cards, inputs, copy actions, language controls and window close actions MUST be at least 44×44 CSS pixels.
- **FR-012**: Layouts MUST remain usable at 320 CSS pixels wide, at 200% text zoom and with reduced-motion preferences, in both languages.

**Direction**

- **FR-013**: Decorative gradients, glows and atmospheric lighting MUST keep the same positions in both directions. Content order, layouts and directional icons MUST mirror as defined in `007`.

**Core components**

- **FR-014**: The slot picker MUST show Available, Selected, Pending and Reserved states with text or other non-color cues. Available and Selected slots can be selected or deselected; Pending and Reserved cannot. Closed, past and loading states MUST also be clear under `001`.
- **FR-015**: The countdown MUST appear as a circular or badge display for the active hold of up to 12 hours, remain visible during checkout, show urgency without relying only on color when 30 minutes or fewer remain, and show an expired state. Time calculation follows `002`.
- **FR-016**: The receipt uploader MUST support file browsing, drag and drop where available, image preview, progress, validation, success, failure and retry. Accepted files and upload rules follow `003`.
- **FR-017**: The status badge MUST show a localized label for every booking status using this mapping:

  | Booking status | Treatment |
  |----------------|-----------|
  | Awaiting payment | Information |
  | Proof uploaded / awaiting review | Warning |
  | Confirmed | Success |
  | Expired | Neutral |
  | Cancelled, refundable | Information |
  | Cancelled, forfeited | Error |

- **FR-018**: The InstaPay card MUST show the studio handle, phone number and QR code, with the other payment information required by `002`. Copyable values MUST have labeled copy controls and success or failure feedback. The QR code MUST have a clear, high-contrast background and remain suitable for scanning.
- **FR-019**: The admin review window MUST give a pannable and zoomable receipt view so admins can inspect any part at full detail without leaving the window, essential booking details, loading and error states, and Confirm and Reject controls. It MUST keep focus within the open window, return focus when closed and prevent repeated actions while processing. Decision rules follow `004`.
- **FR-020**: All shared components MUST support Arabic and English content and direction, with the relevant default, hover, focus, pressed, disabled, loading, success and error states.

**Quality**

- **FR-021**: Before release, shared components and reference screens MUST pass visual, accessibility and responsive checks in both languages. Changes to booking, cancellation or payment behavior are outside this feature and remain subject to the constitution.

### Key Entities *(include if feature involves data)*

- **Color Role**: A named visual purpose, its source color and any documented accessible companion shade.
- **Shared Component**: A reusable slot picker, countdown, receipt uploader, status badge, InstaPay card or admin review window, with defined states and language behavior.
- **Reference Screen**: An agreed example screen and size used to check color balance, layout, accessibility and direction.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: 100% of reference screens meet the color balance limits in FR-003.
- **SC-002**: 100% of primary forward actions use the action red treatment in their normal enabled state, and 0 errors, warnings, status messages or destructive actions use it.
- **SC-003**: 100% of tested text, essential controls and focus indicators meet FR-008, including hover, pressed, disabled-state explanations and status backgrounds.
- **SC-004**: 100% of tested phone touch targets measure at least 44×44 CSS pixels.
- **SC-005**: All six core components support their required states and tasks in both languages by touch, keyboard and screen reader testing.
- **SC-006**: Reference screens have 0 blocked actions, clipped content or unintended horizontal scrolling at agreed sizes, 320 CSS pixels and 200% text zoom.
- **SC-007**: 100% of tested decorative lighting stays in the same position when direction changes.
- **SC-008**: 95% of test users can identify the primary next action and distinguish it from error and destructive treatments without help.

## Assumptions

- **Scope**: This covers the shared visual rules and six core components. A light theme, logo redesign and new booking behavior are not included.
- The source says the colors came from the studio logo. The logo itself was not supplied for this specification, so that match has not been checked.
- The source describes both an approximate and a strict 60/30/10 split, and gives red 10% of surface area. This specification treats 60% as a neutral minimum and 30% and 10% as accent maximums, so screens do not need extra red or glow to reach a quota. Design review agrees the reference screens and measurement method.
- Contrast ratios calculated from the source colors show that its palette does not satisfy WCAG AA in every combination. FR-009 gives accessibility priority over using an exact source color. For example, brand accents fall below 4.5:1 as normal text on the listed surfaces, and error text can fall below it on raised or error-tinted surfaces.
- The source also lists `#EF4444` as an action red. White normal-size text on it falls below 4.5:1, so it is not part of the button palette.
- The source says error and action colors are separate. Their values are distinct but look similar, so the required icons, text and button treatments carry the distinction.
- The status mappings other than awaiting review, confirmed success and errors in general are design defaults chosen here.
- The studio supplies the logo, photographs, InstaPay details and QR code before release. Final glow strength, typefaces and layout dimensions are agreed during design.
- The minimum reference screen set is at least one screen per core component (slot picker, countdown, receipt uploader, status badge, InstaPay card, admin review window) at phone, tablet and desktop viewport sizes — 18 screens minimum. The measurement method and final screen selection are agreed during design review.
- The source's Tailwind and `globals.css` configuration and successful project build are planning and delivery constraints documented in `doc/008-design-system-ui.md`.

## Clarifications

### Session 2026-11-25

- Q: When brand accent colors (violet, purple, magenta) cannot be used as normal-size text on dark surfaces because they fall below 4.5:1, what accessible companion approach should be documented as the standard? (FR-009) → A: Prohibit accent colors as normal-size text — use main text `#F4F5F7` or secondary `#C4C7D4` for labels, reserving accents for decorative and icon use only.
- Q: At what remaining time does the hold countdown transition into its urgency state? (FR-015) → A: 30 minutes.
- Q: What visual properties define the destructive treatment for Reject Proof and Cancel Booking? (FR-006) → A: Outlined button — error red `#F43F5E` border and label text, transparent fill; no solid fill.
- Q: Does the receipt image in the admin review window need to support in-window zoom or pan, or is a fixed high-resolution display sufficient? (FR-019) → A: Pannable and zoomable within the review window.
- Q: What is the minimum set of reference screens for testing SC-001 through SC-008? → A: At least one screen per core component × phone/tablet/desktop — 18 screens minimum; final selection agreed in design review.
