# JobSensei design system

Values live in one place: `src/renderer/tokens.css`. This document explains them; it never restates hex codes. Component layout lives in `src/renderer/layout.css` (shell, pages, interview view) and `src/renderer/styles.css` (documents, terminal, Settings). Neither file defines color, font, or spacing values of its own.

## Who it is for
A private, local workbench for a job seeker in any field. Two jobs matter most: knowing the next step for each application, and glancing at cues during a live interview.

## Color
| Token | Role |
|---|---|
| `--canvas`, `--raised`, `--sunken` | Page, panels and cards, sidebar and wells |
| `--line-control` | The edge of a field, which is known only by it: 3:1 against its background in both themes (#752, `tests/control-contrast.test.ts`). Dividing lines never use it. |
| `--ink`, `--muted` | Text, secondary text |
| `--line`, `--line-strong`, `--hover` | Dividers and borders, hover fill (derived from `--ink`) |
| `--accent`, `--on-accent` | Pine green: primary buttons, links, current navigation item |
| `--brass` | "Do this next": the next-step card, key points, focus ring. At most one brass element per screen besides focus. |
| `--leaf` | Met, ready, done |
| `--risk` | Blocked, error, "careful" |
| `--*-tint` | Low-alpha fills behind the matching semantic color |
| `--term-*` | The Agy terminal panel, which is dark in both themes |

Light is the default theme. Dark is neutral graphite with green accents, not dark green. Every text token passes WCAG AA (4.5:1) on `--canvas` and `--raised` in both themes; check new pairs before adding them.

## Type
- UI and body: Inter (bundled, OFL), made for reading on screens. The small arrows (▸ ▾) come from the system font.
- Titles use the same sans at `--fw-strong` (#541, U193: no serif). h1 24px, h2 20px, h3 16px.
- Two weights: `--fw-normal` (400) and `--fw-strong` (600).
- Three line heights: `--lh-tight` (1.25) for headings and one-line controls, `--lh-body` (1.45) for the app's text, `--lh-read` (1.65) for long reading. A single glyph uses 1.
- Monospace only for code, file contents, and the terminal.
- Buttons: `.btn-primary` (one per area), `.btn-quiet`, `.btn-link`, `.btn-small` for compact rows; `.icon-button` and the document toolbar's `.editor-button` match them. No one-off button classes (tests/design-tokens.test.ts).
- Scale (#791, #817): `--fs-16` is what people read (resumes, requests, a job's title in a row), `--fs-15` everything else in the app (rows, buttons, notes, dates), `--fs-14` only table heads and counts, `--fs-13` only marks, badges, key caps and chart figures. Titles are `--fs-20` and `--fs-24`. Nothing is smaller than 13px, and `tests/text-sizes.test.ts` names every rule that may use the two small sizes. Sentence case everywhere. No all-caps labels, tracked-out eyebrows, or "A · B · C" meta strings.

## Spacing, corners and heights
- One base: Apple's Human Interface Guidelines for principles and minimums (13px text, never under 10px; controls 28px, never under 20px; larger text up to 200%), and our own 4px scale for numbers.
- Spacing: `--space-1` to `--space-7` (4, 8, 12, 16, 24, 32, 48px) and `--space-wide` (20px). Small inner gaps may also be typed as 2, 6 or 10px, and a hairline as 1px. A margin or padding above 48px is room kept for something placed there, not a step of the scale.
- Corners: `--radius-s` (6px), `--radius-m` (10px), `--radius-pill`; circles are 50%.
- Control heights: `--control-s` (32px: row actions, chips), `--control-m` (36px: most controls), `--control-l` (40px: fields and main actions). Heights under 28px, and marks and rows that are not sized as controls, are named one by one in `tests/spacing-scale.test.ts`.
- The same test counts what each stylesheet still types by hand. A count may only fall.

## Layout
```
┌ sidebar ─────────┬ top bar: ☐ ‹ › [Search ⌘K]            [● Agy] [⚙] ┬ Agy panel ┐
│ Sensei           ├──────────────────────────────────────────────────┤ (toggle)  │
│ Jobs         159 │ Page title                                       │           │
│ Interviews    12 │ one line of help text                            │           │
│ Profile     5/10 │ toolbar: search · segmented filters · sort       │           │
│                  │ content                                          │           │
│ Recent jobs      │                                                  │           │
│ Settings         │                                                  │           │
└──────────────────┴──────────────────────────────────────────────────┴───────────┘
```
- Profile (U78): Setup and Career context are one page and one sidebar item, with tabs Setup · Sources · Resumes · Job files · Findings · Saved answers · Reusable bullets · Story bank (the Recruiter Edition's candidate page already worked this way).
- Sidebar (#817): Jobs, Job Search, Interviews, Profile and Agy list their parts as entries (`SideGroup.tsx`). A page and the sidebar read the same list of names and the same open part (`page-parts.ts`), so they cannot differ. Each group folds with its arrow and stays as left; until then Jobs, Interviews and Profile are open, the others while their page is open. The groups scroll; Docs and Settings stay in place.
- Pages: Jobs (add-jobs box with the waiting/running queue under it, a one-line setup banner, the stage strip across the top (`StageStrip`: Saved, Drafted, Applied, Interviewing, Offer, Archived, each a large count with its name; a click shows that stage, a second click clears it) with Active and All beside the title; one toolbar row: search, Filters, Display, ⋯ menu; Select (or Cmd/Ctrl-click a job) adds checkboxes and a sticky bar to change the status of many jobs at once, with Shift-click for a range and one Undo toast), Interviews (Current · Past · Get better · Recordings; Current and Past are tables).
- First setup (new workspace; with jobs already there and the name or resume missing, on Profile only): one page with three steps in one card (Your resume · Sign in to Agy · Add your first job). One step is open at a time with one primary button; a done step shows a tick and a one-line summary, a skipped one keeps its number. With no jobs yet the sidebar, search, history, and Agy button are hidden; during the sign-in the right panel shows only Agy's own screen. Profile → Setup lists the extras afterwards.
- Job page: company, title (h1), then one header line (status, the score as a colored number, short location) with one main button beside it (#823: Draft now, Make PDFs, then the interview step once the job is Interviewing or a round has a date; an applied job has none, #827), the PDFs as chips to drag or open once made, and ⋯; the rounds line when the job has interview rounds; and **one** tab row (#550): plain tabs Overview · Resume · Cover letter · Questions (only when a question needs writing) · Interview · Files, then one **More** tab whose menu lists Evaluation, Posting and, without questions, Add a question, each with a one-line description (the tab keeps its name and shows as selected while one is open). Evaluation is one page: the check, then the score. No tab, header, list or board counts what a check found (#823). Resume and Cover letter have "Compare with base" at the right of the tab row. Files has a drop area to add files to the job (#548). The score opens Evaluation; the evaluation file keeps IDs (`req:N`, `must:N`) in an ID column so every requirement reads as plain text (#329). Files has subtabs Application · Interview · Other. Checks states the result in words, with pipeline diagnostics under "Pipeline details".
- Interview tab: the job's rounds on the line at the top (`RoundLine`) and one main button on the title line (`roundAction`), then a view switch (Round questions · Prep · Research · Mock interview · Debrief) with the interview date and the ⋯ menu (files) at the right. Questions shows one question, large and without a box, beside the grouped list (search, arrow keys); in a narrow page the list gives way to ‹ n of m ›. Prep is flat sections: 3 things to get across, before you start, the stage's sections, readiness. Live mode shows one card at a time with a timer, in the main window or a pop-out window.
- Content is left-aligned with a max width of about 1180px; reading columns (prep, research, documents) stay near 760–820px.
- **Flat panels.** Content sits in flat panels (see Page templates below): a hairline border on the raised surface, no shadow. One brass element per screen.
- **Readable generated text:** prep and research render with `markdownHtml(…, { readable: true })`: tables, a small "source" link instead of URLs, IDs in a hover marker (ⓘ), and met/learnable/gap badges.
- **Subtabs** (`SubTabs.tsx`) split a long page into views instead of stacking boxes: one component everywhere, underlined, arrow keys move between tabs, actions sit at the right of the row.

## Components
- Buttons: `btn-primary` (one per area), `btn-quiet`, `btn-link`. Labels say what happens ("Send to Agy", "Start live mode").
- `segmented`: filters and view switches, with counts.
- Stage colors (#817): one map, `STAGE_CLASS` in `StagePill.tsx`, onto the `--stage-*` tokens: Saved gray, Drafted purple, Applied blue, Interviewing green, Offer dark green, Rejected red, Withdrawn a quiet gray. `StagePill` shows a stage, `StageSelect` changes it; both always carry the word. Text on every pill is at least 4.5:1 in both themes (`tests/stage-colors.test.ts`). `status-pill` is for pipeline state, `fit-badge` for ratings: never color alone. A score is a colored number: green from 4, blue in the middle, red when low.
- Menus (#318): every dropdown, ⋯ menu, dropdown tab, and right-click menu is a `.menu` of `.menu-item` rows (34px, inset 12px, `is-danger` for destructive, `aria-current`/`aria-checked` bold), with `.menu-label`, `.menu-note`, `hr`, `.menu-group`, and `.menu-panel` for menus holding form controls (View, PDFs, Filters). The template block in `layout.css` is the only place menu spacing, borders, and backgrounds are set; context classes only position the menu (`tests/menu-template.test.ts`).
- Menus close (#531): a click outside a menu or popover, or Escape, closes it and returns focus to its button. `src/renderer/menu-dismiss.ts` owns this: `<details>` menus need only a direct `.menu` (or `.info-tip-body`) child; a menu shown by state calls `useDismiss`. Never add your own outside-click listener (`tests/menu-dismiss.test.ts`).
- Adding files (#532): use `DropArea` (`src/renderer/DropArea.tsx`): a dashed area with **Drop files here or Choose files** and the accepted types. Put a page's own controls (a kind switch, a paste box) inside it as children.
- Documents (#533, #534, #536): a document's actions (Edit, its PDF chip, ⋯) are a toolbar above its sheet, never on it. The PDF chip (`PdfChip` in `Documents.tsx`) is the one way a PDF is dragged into an application: Make PDF when there is none, Update when it is out of date. A document standing alone is centred at its text width.
- Interview card (`icard`): question in the UI font (15px, semibold), kind badge for non-questions, Say points as a short list, Proof in plain words (story and evidence IDs only in the tooltip), "Land on" with a leaf rule, "They may ask next" muted, "Careful" in risk color.
- One owner each: `Dialog` (a window over the page), `Field` (label, note, problem), `Loading` and `Problem` (`States.tsx`), `MenuButton` (`Menu.tsx`). `FitBadge` is the score as a colored number, with no word beside it (never "Fit", `tests/no-word-fit.test.ts`); where a control needs a word it is "Score". Its words are in the tooltip and for a screen reader.

## Page templates (U202, #551)
Every page is built from `src/renderer/Templates.tsx`; their styles live only in the templates block of `layout.css` (between "templates start" and "templates end"), and pages place them without restyling them. `tests/templates.test.ts` locks this.
- `AppPage`: the page frame. One header row (title, `views`, an optional "?" tip, status, actions), an optional toolbar row (search, filters, Display), then the body; `aside` is a panel at the right. The page is a size container (`app-page`), so the Agy panel never causes side scroll.
- `ViewSwitch`: the segmented views in a header (Active · Interviewing · Archived). Related views share one segment with a menu named after the open view (`group`, #239, U113), so a row keeps to about four segments.
- `Panel` (flat: hairline border, raised background, no shadow; a small muted heading and at most one action), `PanelGrid` (4 or 2 across, stepping down with the page), `Stat` (one big tabular number, a label, one muted note), `PropertyList` (label and value lines; an empty value says "Not set"), `GroupHead` (a sticky group name and count in a list), `PeekPanel`/`PeekSection`, `DetailColumns` (main and a rail of panels), `SettingsRow`, `SectionNav`, `CompanyMark`.
- Rows in one frame use `.row-list` and `.list-row`; the Jobs list has its own grid (Role and Company as columns, U202).
- Job page (U79, U82): the header holds title, status, score, a short location (full text as tooltip), and a ⋯ menu for the added date, corrected fields, and Edit details. The PDFs stand in the header as chips to drag or open; one that is out of date says so (#823).
- `FitRing` (`BentoPrimitives.tsx`): the 1–5 score as a ring (leaf strong, muted fair, risk weak) with the number inside and a text label for screen readers.
- Board card (`JobCard` in `JobsHome.tsx`, #586): the title at full width (up to three lines), the company, and one fact that follows the column (`cardFact`): the List's `FitBadge` before applying, days since applying, the interview round, or days since the offer. The star shows only on a favorite; ⋯ holds every action. While a card is dragged, columns that take it are outlined, the others dim, and Rejected and Withdrawn show at the bottom.

## Say it once (U82)
- Every page starts with the `AppPage` header: title, one short status line, its actions, and an optional "?" `InfoTip` holding what the page used to explain in a paragraph. No help paragraphs under titles.
- Explanations live in a tip, a tooltip, or Docs; the page shows state and actions. Boxes only around things you act on.
- Empty sidebar groups don't render (Favorites appears once a job is starred; Jobs views with no jobs are hidden, Active and All stay).
- Lists say the repeated part once: Agy action rows show the label (the prompt opens on request, "Agy panel" is the default and not printed); a done setup step is one line that opens for details, and a fully done group starts folded; Settings tabs are a vertical list.
- Notices are neutral (no coloured edge) and one sentence; the reason goes in a tooltip.
- Done is a ✓, not a sentence (U89): a finished thing shows a ✓ or dot on its control and a toast when it finishes. One tab row per page. Actions repeated per item (Show in Finder, Copy path) live once, in that thing's menu.
- Agy panel (U89): a running job is one live line; a finished run is one line (✓) that opens for details; only a posting that could not be read shows as failed and opens by itself. Finished step lists fold to "Done in 2m 38s · 9 steps". Header: Job Actions, ⋯ (Clear, Restart), ×. One chip on a job page: the page's own next step, in its words (#827); Make PDFs stays on the page.
- Documents (U89): lines past the framing setting open from a "N to review" chip above the document; the job page's documents have Edit only (the PDFs menu owns export); "Saved" is a toast.
- Saved messages everywhere use `toast()` (`app-shared.tsx`); a status that stays is only for something still to do ("Unsaved changes", "Not saved yet"). Sidebar Favorites fold like the Jobs views (remembered; past three they start folded), one line per job.

## Accessibility
Native buttons and inputs; visible focus (`--focus`); `aria-current` for navigation, `aria-pressed` for toggles, `aria-expanded` for cards; menus and dialogs close on Escape and return focus; keyboard paths for the interview view (↑ ↓, Enter, /, L; live mode ← → R Esc); `prefers-reduced-motion` honored.
The keys of a single letter can be turned off in Keyboard shortcuts (`single-keys.ts`); the first Tab stop skips to the page; the window is named by its page (`window-title.ts`).
