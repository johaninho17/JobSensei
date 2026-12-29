# JobSensei design system

Values live in one place: `src/renderer/tokens.css`. This document explains them; it never restates hex codes. Component layout lives in `src/renderer/frame.css` (top bar, page row, Agy panel's place), `src/renderer/parts.css` (the shared parts), `src/renderer/layout.css` (pages, interview view) and `src/renderer/styles.css` (documents, terminal, Settings). None of them defines color or font of its own, and new spacing, corners, control heights, weights and line heights are named from the tokens. What a stylesheet still types by hand is counted and may only fall (#752, `tests/spacing-scale.test.ts`); the job page's spacing is moved when that page changes.

## Who it is for
A private, local workbench for a job seeker in any field. Two jobs matter most: knowing the next step for each application, and glancing at cues during a live interview.

## Color
| Token | Role |
|---|---|
| `--canvas`, `--raised`, `--sunken` | Page, panels and cards, wells |
| `--pick` | The chosen line and the request it goes with |
| `--ink`, `--muted` | Text, secondary text |
| `--line`, `--line-strong`, `--hover` | Dividers and borders, hover fill (derived from `--ink`) |
| `--line-control` | The edge of a field, which is known only by it: 3:1 against its background in both themes (#752, `tests/control-contrast.test.ts`). Dividing lines never use it. |
| `--accent`, `--on-accent` | Pine green: primary buttons, links, current navigation item |
| `--posting`, `--agy`, `--accent` | Who a thing comes from, the same on the Jobs page, the board and a job's page (U233): blue is the employer's posting, purple is what Agy wrote, green is the person's own. Always beside an icon and a word (`StageMark`, `SourceMark`). `--posting-tint`, `--agy-tint`, `--own-tint` and `--own-strong` fill behind them; `tests/source-colors.test.ts` holds the contrast. |
| `--brass` | "Do this next": the next step, and nothing else. At most one brass element per screen (`npm run drive -- brass`). |
| `--leaf` | Met, ready, done |
| `--risk` | Blocked, error, "careful" |
| `--*-tint` | Low-alpha fills behind the matching semantic color |
| `--term-*` | The Agy terminal panel, which is dark in both themes |

Light is the default theme. Dark is neutral graphite with green accents, not dark green. Every text token passes WCAG AA (4.5:1) on `--canvas` and `--raised` in both themes; check new pairs before adding them.

## Type
- UI and body: Atkinson Hyperlegible Next (bundled, OFL), chosen for legibility during live calls.
- Titles use the same sans at `--fw-strong` (#541, U193: no serif). h1 24px, h2 20px, h3 16px; the next-step heading is 28px.
- Two weights: `--fw-normal` (400) and `--fw-strong` (600).
- Three line heights: `--lh-tight` (1.25) for headings and one-line controls, `--lh-body` (1.45) for the app's text, `--lh-read` (1.65) for long reading. A single glyph uses 1.
- Monospace only for code, file contents, and the terminal.
- Buttons: `.btn-primary` (one per area), `.btn-quiet`, `.btn-link`, `.btn-small` for compact rows; `.icon-button` and the document toolbar's `.editor-button` match them. No one-off button classes (tests/design-tokens.test.ts).
- Scale (#791, U234): `--fs-16` is what people read (the app's text, resumes, requests, a job's role), `--fs-14` what stands beside it (company, place, pay, dates, notes), `--fs-13` only marks and short labels. Titles are `--fs-20` and `--fs-24`. Nothing is smaller than 13px. Sentence case everywhere. No all-caps labels, tracked-out eyebrows, or "A · B · C" meta strings.

## Spacing, corners and heights
- One base: Apple's Human Interface Guidelines for principles and minimums (13px text, never under 10px; controls 28px, never under 20px; larger text up to 200%), and our own 4px scale for numbers.
- Spacing: `--space-1` to `--space-7` (4, 8, 12, 16, 24, 32, 48px) and `--space-wide` (20px). Small inner gaps may also be typed as 2, 6 or 10px, and a hairline as 1px. A margin or padding above 48px is room kept for something placed there, not a step of the scale.
- Corners: `--radius-s` (6px), `--radius-m` (10px), `--radius-pill`; circles are 50%.
- Control heights: `--control-s` (32px: row actions, chips), `--control-m` (36px: most controls), `--control-l` (40px: fields and main actions). Heights under 28px, and marks and rows that are not sized as controls, are named one by one in `tests/spacing-scale.test.ts`.
- The same test counts what each stylesheet still types by hand. A count may only fall.

## Layout
```
┌ JobSensei  Jobs  Interviews  Your facts  Settings  [Find a job ⌘K] [Add a job] [● Agy] [⋯] ┐
├ page row: the pages of the open place ─────────────────────────────┬ Agy panel ───┤
│ content                                                            │ (toggle)     │
└────────────────────────────────────────────────────────────────────┴──────────────┘
```
- Frame (U229, U236): four places, no sidebar, each with its icon (`PlaceMark`); below 800px the icons give way to the words. `src/renderer/places.ts` is the one table of places and their pages; the bar, the page row, the search and `npm run drive -- "page <name>"` read it. The Recruiter Edition puts Candidates first and names "Your facts" after the candidate, with the switch beside it.
- Agy panel (U229): beside the page while a readable document still fits next to it; otherwise below the page, on a row of its own, never over it. `src/renderer/shell-layout.ts` owns the widths. In the two-text layout the list folds to a button before the panel moves below.
- Interviews (U236, `InterviewsPage.tsx`, the regular app only): Coming up beside Do this better next time, then Done, one list by month of recordings, practice, and rounds without a recording. How it went is always a word (`.outcome`): Went well, Mixed, Weak.
- Your facts (U229): one page with a section list (`src/renderer/about.ts`): What is missing, Your files, Story bank, Answers and bullets, Numbers. The Recruiter Edition's page carries the candidate's name and has What is missing, Base resume, Files, Other resumes, Notes and Their settings. Its styles are in `record.css`.
- Pages: Jobs (add-jobs box with the waiting/running queue under it, a one-line setup banner, status subtabs Active · Interviewing · Applied · Saved · Closed · All with Active as the default; Closed splits "Reached interviews" from a collapsed "No interview"; one toolbar row: search, filter toggles, sort, Select, Cards/List, ⋯ menu; Select (or Cmd/Ctrl-click a job) adds checkboxes and a sticky bar to change the status of many jobs at once, with Shift-click for a range and one Undo toast), Interviews.
- First setup (new workspace; with jobs already there and the name or resume missing, in Your facts only): one page with three steps in one card (Your resume · Sign in to Agy · Add your first job). One step is open at a time with one primary button; a done step shows a tick and a one-line summary, a skipped one keeps its number. With no jobs yet the places, search, and Agy button are hidden; during the sign-in the right panel shows only Agy's own screen. Your facts → What is missing lists the extras afterwards.
- Job page: company, title (h1), then one header line (status, fit ring, settings score, short location, "N to check", PDFs, ⋯), the brass Next bar, the progress strip (Drafted · Checked · PDF ready · Applied · Interview, #547), and **one** tab row (#550): plain tabs Overview · Resume · Cover letter · Questions · Interview · Files, then one **More** tab whose menu lists Checks and fit and Posting, each with a one-line description (the tab keeps its name and shows as selected while one is open). Checks and fit is one page: the check, then Fit. Resume and Cover letter have "Compare with base" at the right of the tab row. Files has a drop area to add files to the job (#548). The fit ring opens Checks and fit at Fit; the evaluation file keeps IDs (`req:N`, `must:N`) in an ID column so every requirement reads as plain text (#329). Files has subtabs Application · Interview · Other. Checks states the result in words, with pipeline diagnostics under "Pipeline details".
- Interview tab: the job's rounds on the line at the top (`RoundLine`) and one next step on the title line (`roundStep`), then a view switch (Questions · Prep notes · Research · Practice · Afterwards) with who, when and the ⋯ menu at the right. Questions is two texts (`TwoTexts`): what they may ask at the left, the person's own points at the right, one question at a time. Questions, prep and research each say which job they were written for (`WrittenFor`). Live mode (`LiveMode.tsx`) shows one card at a time with a timer, in the main window or a pop-out window.
- Pages fill the window. Reading text (a posting, resume, letter, prep notes) stops at `--measure` (75 characters) and a form at `--form-max`; no page sets a width of its own (#520).
- **Flat panels.** Content sits in flat panels (see Page templates below): a hairline border on the raised surface, no shadow. One brass element per screen.
- **Readable generated text:** prep and research render with `markdownHtml(…, { readable: true })`: tables, a small "source" link instead of URLs, IDs in a hover marker (ⓘ), and met/learnable/gap badges.
- **Subtabs** (`SubTabs.tsx`) split a long page into views instead of stacking boxes: one component everywhere, underlined, arrow keys move between tabs, actions sit at the right of the row.

## Components
- Buttons: `btn-primary` (one per area), `btn-quiet`, `btn-link`. Labels say what happens ("Send to Agy", "Start live mode").
- `segmented`: filters and view switches, with counts.
- `tracker-pill` / `tracker-select` (Saved muted, Applied accent, Interviewing leaf, Offer solid accent, Rejected risk, Withdrawn dashed), `status-pill` for pipeline state, `fit-badge`: never color alone; the text carries the meaning.
- Menus (#318): every dropdown, ⋯ menu, dropdown tab, and right-click menu is a `.menu` of `.menu-item` rows (34px, inset 12px, `is-danger` for destructive, `aria-current`/`aria-checked` bold), with `.menu-label`, `.menu-note`, `hr`, `.menu-group`, and `.menu-panel` for menus holding form controls (View, PDFs, Filters). The template block in `layout.css` is the only place menu spacing, borders, and backgrounds are set; context classes only position the menu (`tests/menu-template.test.ts`).
- Menus close (#531): a click outside a menu or popover, or Escape, closes it and returns focus to its button. `src/renderer/menu-dismiss.ts` owns this: `<details>` menus need only a direct `.menu` (or `.info-tip-body`) child; a menu shown by state calls `useDismiss`. Never add your own outside-click listener (`tests/menu-dismiss.test.ts`).
- Adding files (#532): use `DropArea` (`src/renderer/DropArea.tsx`): a dashed area with **Drop files here or Choose files** and the accepted types. Put a page's own controls (a kind switch, a paste box) inside it as children.
- Documents (#533, #534, #536): a document's actions (Edit, its PDF chip, ⋯) are a toolbar above its sheet, never on it. The PDF chip (`PdfChip` in `Documents.tsx`) is the one way a PDF is dragged into an application: Make PDF when there is none, Update when it is out of date. A document standing alone is centred at its text width.
- Interview card (`icard`): question in the UI font (15px, semibold), kind badge for non-questions, Say points as a short list, Proof in plain words (story and evidence IDs only in the tooltip), "Land on" with a leaf rule, "They may ask next" muted, "Careful" in risk color.

## Shared parts (U229)
One file each, styled only in `parts.css`. Their rules are tests (`tests/redesign-rules.test.ts`).
- `NextStep`: the one next step of a screen, and the only brass. `headline` on Jobs; a strip as wide as its words on a job page. `next-step.ts` decides what it says for a resume; it never says more than the app knows.
- `GroupedList`: groups with a heading and one line per row; `stage` gives a group its color and icon, `tone` makes one louder. A row can open in place and carry one more line. When a row leaves, the one after it takes its place.
- `TwoTexts` with `RequestList`: what they ask at the left, the document at the right; choosing one marks the other. A request that goes with no line is text, not a button. `useOutsideChanges` marks lines another program changed.
- `LineCard`: a line with why to check it, what they ask, the person's files, the line before, and the choices. No choice is the main button, and the focus rests on text, so repeated Enter never keeps a line. The source shows only while the words are the ones it was found for (`sourceOf`).
- `Dialog` (every window over the page), `Field` (label, note, problem), `EmptyLine`, `Loading`, `Problem` (`States.tsx`), `MenuButton` (`Menu.tsx`).
- Words for what the files show live only in `words.ts`.

## Page templates (U202, #551)
Every page is built from `src/renderer/Templates.tsx`; their styles live only in the templates block of `layout.css` (between "templates start" and "templates end"), and pages place them without restyling them. `tests/templates.test.ts` locks this.
- `AppPage`: the page frame. One header row (title, `views`, an optional "?" tip, status, actions), an optional toolbar row (search, filters, Display), then the body; `aside` is a peek panel at the right that floats over the list when the page is narrow. The page is a size container (`app-page`), so the Agy panel never causes side scroll.
- `ViewSwitch`: the segmented views in a header (Active · Interviewing · Archived). Related views share one segment with a menu named after the open view (`group`, #239, U113), so a row keeps to about four segments.
- `Panel` (flat: hairline border, raised background, no shadow; a small muted heading and at most one action), `PanelGrid` (4 or 2 across, stepping down with the page), `Stat` (one big tabular number, a label, one muted note), `PropertyList` (label and value lines; an empty value says "Not set"), `GroupHead` (a sticky group name and count in a list), `PeekPanel`/`PeekSection`, `DetailColumns` (main and a rail of panels), `SettingsRow`, `SectionNav`, `CompanyMark`.
- Rows in one frame use `.row-list` and `.list-row` (new lists use `GroupedList`); the Jobs list has its own grid (Role and Company as columns, U202).
- Job page (U79, U82): the header holds title, status, fit ring, a short location (full text as tooltip), and a ⋯ menu for the added date, corrected fields, and Edit details. One "PDFs" control in the header line shows ✓ when the PDFs are current and a dot when one is out of date (U89). The last check is an "N to check" chip, not a line.
- `FitRing` (`BentoPrimitives.tsx`): the 1–5 fit rating as a ring (leaf strong, muted fair, risk weak) with the number inside and a text label for screen readers.
- Board card (`JobCard` in `JobsHome.tsx`, #586): the title at full width (up to three lines), the company, and one fact that follows the column (`cardFact`): the List's `FitBadge` before applying, days since applying, the interview round, or days since the offer. The star shows only on a favorite; ⋯ holds every action. While a card is dragged, columns that take it are outlined, the others dim, and Rejected and Withdrawn show at the bottom.

## Say it once (U82)
- Every page starts with the `AppPage` header: title, one short status line, its actions, and an optional "?" `InfoTip` holding what the page used to explain in a paragraph. No help paragraphs under titles.
- Explanations live in a tip, a tooltip, or Docs; the page shows state and actions. Boxes only around things you act on.
- Empty groups don't render.
- Lists say the repeated part once: Agy action rows show the label (the prompt opens on request, "Agy panel" is the default and not printed); a done setup step is one line that opens for details, and a fully done group starts folded; Settings tabs are a vertical list.
- Notices are neutral (no coloured edge) and one sentence; the reason goes in a tooltip.
- Done is a ✓, not a sentence (U89): a finished thing shows a ✓ or dot on its control and a toast when it finishes. One tab row per page. Actions repeated per item (Show in Finder, Copy path) live once, in that thing's menu.
- Agy panel (U89): a running job is one live line; a finished run is one line (✓ or "N to check") that opens for details, and a failed one opens by itself. Finished step lists fold to "Done in 2m 38s · 9 steps". Header: Job Actions, ⋯ (Clear, Restart), ×. One "Next" suggestion chip.
- Documents (U89): lines past the framing setting open from a "N to review" chip above the document; the job page's documents have Edit only (the PDFs menu owns export); "Saved" is a toast.
- Saved messages everywhere use `toast()` (`app-shared.tsx`); a status that stays is only for something still to do ("Unsaved changes", "Not saved yet").

## Accessibility
Native buttons and inputs; visible focus (`--focus`); `aria-current` for navigation, `aria-pressed` for toggles, `aria-expanded` for cards; menus and dialogs close on Escape and return focus; keyboard paths for the interview view (↑ ↓, Enter; live mode ← → Esc); shortcuts of a single letter or number work only when the person turns them on (`single-keys.ts`); `prefers-reduced-motion` honored.
