# JobSensei Product Flows

This guide explains what happens inside JobSensei, why each workflow is bounded, and where users can safely customize behavior. The main [README](README.md) covers installation and the product overview; this document covers operation.

## Core Model

JobSensei separates four concerns:

| Layer | Purpose | Authority |
| --- | --- | --- |
| Candidate profile | Identity, chronology, preferences, source locations | Local `data/profile/candidate.json` |
| Career context | Detailed facts about work, projects, education, and skills | User-selected files under `data/context/` |
| Agy skills | Instructions for screening, drafting, and interview preparation | Public `.agents/skills/` files |
| Deterministic app code | File safety, protected resume composition, validation, viewing, and PDF export | Electron main process |

The base resume protects presentation and fixed career fields. It is not trusted as proof of every bullet. Selected structured context is the primary factual source, while broad context, LinkedIn, and secondary resumes have narrower supporting roles.

## First Launch

1. JobSensei creates the local `data/` workspace. A new, empty workspace starts on the tidy folder layout (`profile/`, `resumes/`, `career/records/`, `career/notes/`, `jobs/`, `interviews/`); a workspace that already has files keeps the layout it has.
2. First-run steps, all in the app: your name and file prefix; your base resume (the app shows what it read); Agy sign-in; then recommended extras (career files, career story, interview logistics, names to keep private, writing voice). The Setup page in the sidebar keeps the same list with what each step improves.
3. Adding a job waits until the required steps (name, a readable base resume, Agy installed) are done.
4. Career evidence is added as work records (`career/records/`, or `context/structured/` on the original layout); source notes go in notes (`career/notes/`, or `context/broad/`).
5. The app creates an active context manifest from the files selected in the interface.
6. The Agy panel (top bar → Agy) launches Agy from the repository root so it can discover `.agents/skills/`.

Personal information belongs in the ignored `data/` workspace. Public skills must remain candidate-neutral.

## Job Application Flow

**Trigger:** paste a JD or direct posting URL into Agy.

**Orchestrator:** `jobsensei-application-pipeline`

```mermaid
flowchart LR
    A["JD or posting URL"] --> B["One screening pass"]
    B -->|"Below gate"| C["Screened result only"]
    B -->|"Accepted"| D["Job workspace"]
    D --> E["Immutable full snapshot"]
    E --> F["Compact routed context"]
    F --> G["One evidence-linked bundle"]
    G --> H["Deterministic finalization"]
    H --> I["Evaluation, resume, cover letter"]
```

The snapshot command stores a complete private verification archive. It also creates a compact drafting packet containing the same selected claims needed for the job without repeating full profile, route, source, and policy data. Agy reads that packet once and writes one `application_bundle.json`, with evidence IDs beside each generated claim.

The finalizer then:

- restores protected identity, contact details, employers, titles, dates, locations, education, and structure from the base-resume baseline;
- derives the hidden draft and evidence map without another AI pass;
- calculates the authoritative score: Agy rates each of the posting's own requirements against your evidence, and the app sets the weights, checks each rating against the cited evidence and the posting's wording, caps a years ask by the years of matching work in your dated records, and derives the must-haves (met / to learn / blocker). A role you match only through transferable experience lands around 3.5 with the default credit; the gate is 3.2 by default. Both are yours to change in Agy → Behavior, and each job keeps the credit and gate it was rated under;
- adds the skills the posting asks for that your evidence anywhere shows (projects, career files, confirmed interview stories) to your base resume's skill categories, removes skills no evidence supports, keeps earlier roles exactly as in your base resume unless a change cites that employer, and measures the **stretch**: how much of the resume was tailored and how far each changed line reaches past its evidence (shown beside the fit score, never part of it);
- writes the reviewable Markdown resume, cover letter, and evaluation;
- stops after one attempt, even when review warnings exist.

**Compare with base** (job page, on Resume and Cover letter) swaps the document for a line-by-line comparison with the base it started from: reworded words marked, added and removed lines labelled, unchanged lines folded. It shows only when there is a base to compare (the base resume in the draft's snapshot; the base letter in cover-letters/). The job posting is under **More → Posting**, and the check and the evaluation are one page, **More → Checks and fit**.

Lines that reach further than your framing setting (Agy → Behavior) open from a "N to review" chip above the resume and the cover letter on the job's Resume and Cover letter tabs, each with its reason. **Keep** leaves the line as written and clears its warning until the line changes. **Revert** puts back your base resume's bullet in the same place; it is offered only when there is one (not for a new bullet, a role that gained or lost bullets, or a letter line). You can always edit a line in place instead.

This structure keeps Agy fast without making it blind: evidence coverage remains in the immutable snapshot, while only duplicate metadata and repeated instructions are removed from the model-facing packet.

### Application Skills

| Skill | When to use it | Responsibility |
| --- | --- | --- |
| `jobsensei-application-pipeline` | New JD or URL | Sole application orchestrator and normal entry point |
| `jobsensei-resume-tailor` | Explicit resume-only revision | Revises editable resume content from pinned evidence |
| `jobsensei-application-writer` | Explicit letter or short-answer revision | Revises application prose without running the full pipeline |
| `jobsensei-career-evidence` | Evidence maintenance or truth review | Structures, inspects, and audits factual career evidence |

The narrower skills do not run automatically during a new-JD flow. This prevents repeated reading, duplicate artifacts, and conflicting instructions.

## Review And PDF Flow

Generated Markdown is a draft for human review. Users can open and edit Markdown in the document viewer. PDF export begins only when the user clicks the export action.

The exporter uses artifact-specific layouts, checks page count and extraction, and preserves the previous valid PDF if a new export fails. Evidence and internal warnings stay out of employer-facing files.

## Interview Flow

**Trigger:** explicitly ask Agy to prepare an existing job for an interview.

**Orchestrator:** `jobsensei-interview-pipeline`

The interview pipeline resolves one existing job, identifies the requested stage, researches the company or process when appropriate, and creates stage-aware company research, prep notes, and the round's questions. Agy writes them as JSON (`company_research.json`, `prep.json`, `question_bank.json`); `interview:check` writes the Markdown from it, so they look the same every run. If you edited one of those Markdown files by hand, the new version waits on the round page for you to replace or keep. A pasted JD never activates this flow.

| Skill | Responsibility |
| --- | --- |
| `jobsensei-interview-pipeline` | Creates or advances round-specific preparation |
| `jobsensei-technical-challenge` | Creates labs or scenarios only after an explicit challenge/test request |

Challenge material is kept separate until explicitly requested.

### How interview prep works

The detailed rules live in `.agents/skills/jobsensei-interview-pipeline/SKILL.md`; this is the user-facing summary.

- **Four rounds, prepared one at a time:** recruiter screen, hiring manager, practical evaluation (named for the role: role-play for sales, product case for PM, customer scenario for solutions roles, and so on), and final panel. Rounds never repeat a question, story, or reverse question.
- **Questions you could actually be asked:** every question and exercise is a generic version of the job's own work, answerable by a strong candidate from another company. Product knowledge you'd want goes in a short "Learn before the interview" list instead.
- **Talking points, not scripts:** each card has why they ask, 3–5 short "Say" points that name real things, a "Proof" from your story bank (or your approach for hypotheticals), a likely follow-up on the questions most likely to get one, and a 3–6 word "land on" point to finish on.
- **Your gaps, handled:** each round includes 1–3 questions about requirements you don't fully meet, answered as closest real experience plus a ramp plan.
- **Your logistics, your words:** location, authorization, compensation, and notice come from Settings → Interview Prep and are never guessed.
- **Checked:** `interview:check` flags invented logistics, unknown evidence, reused stories, scripted answers, banned phrases, local paths, and company-specific practice labs.

### Your story bank and interview voice

- `profile/story_bank.md`: your true stories. It grows from your interviews: each recording's review proposes stories you told, and Add to story bank writes one with the next ID (Undo takes it out). You can edit it too. Every round and written answer picks from all of it, with a line saying which stories recent applications used.
- `profile/interview_voice.md`: the words you naturally use, how you structure answers, and 3–5 delivery fixes with a then → aim tracker. Prep opens with your fixes; practice mocks score each answer against them.
- Import recorded interviews (Granola, Otter, notes) with the interview-review workflow. It drafts question patterns, voice notes, story proposals, and logistics; you confirm before anything is saved.
- Transcripts are performance records. A work story you told becomes career evidence only after you confirm it into `context/structured/interview-stories.md`; then resumes, letters, and interviews can use it.

### Debrief reviews

Every real interview debrief of 300+ words gets a review like a mock interview's: Agy first says what the file is (an interview, notes, an answer assistant's log, or not an interview), then scores each answer 1–5 for structure, specifics, and relevance when the file has turns, gives an overall verdict and the three fixes for your next interview, and proposes facts from your own words for your career records (you accept or decline each). Debriefs added from now on are reviewed in the background, one at a time and never during a draft; older ones have a Review button. The review shows under the recording in What you've learned and on the job's Debrief tab, and its answer scores show on the matching question cards beside mock scores. Reviews are saved in `.sensei/debrief-reviews/`. What you've learned opens with **How your answers score**: every reviewed real interview and mock, oldest first, with average structure, specifics, and relevance, and (from four on) how your latest three compare with the ones before. Learn from new recordings is told what those reviews found, so its interview-voice and delivery-fix suggestions build on the scores instead of judging again.

### General prep and the interview bank

For interviews that aren't tied to a job (a third-party recruiter screen, a role you haven't applied to), use Interviews ▸ Mock Interview ▸ General prep. The app builds `profile/interview_bank.json` itself, with no Agy call, from role memory, every reviewed mock and debrief, your interview voice, and your story bank: the questions you've been asked by round (how often, when, last score, best story), what to keep saying, what to start mentioning, and what to work on. Practice on a question starts a one-question mock with no company; on Practice, pick "No company (general)" and a role for a full one. Its review feeds the bank like any other.

### Learn from new recordings

Interviews → Your content → **Learn from new recordings** updates your interview content (story bank, interview voice, role memory, interview stories) from recordings Agy hasn't read yet. The list says "Not read yet", newest first, with the date each was added and what it is (Interview, Practice, Notes); files under 300 words fold under "Too short to learn from" with one Skip. The Interviews badge counts only recordings added since you last opened the list. The app briefs Agy on only the unread ones. Agy writes suggestions and never edits your files. You see the strongest five, check the ones to apply, and decline the ones you never want suggested again. The rest wait for the next Tune, and drop once the file they came from changes. Applying backs up first and can be undone; anything replaced or archived keeps its old text in history.

## Context Selection

The UI checkboxes determine which career and job files appear in the active manifest. Structured and broad files are separate so users can control precision versus clarification.

Best practices:

- Keep structured evidence atomic, dated, scoped, and tied to a source locator.
- Record contribution honestly: distinguish built, contributed, tested, supported, and led.
- Put disputed or exaggerated claims in the denylist instead of relying on memory.
- Select only job files intentionally; unrelated jobs can contaminate wording.
- Use broad source files to clarify structured evidence, not as duplicate corroboration.
- Refresh the context manifest after changing source selection before starting a new Agy task.

## Customizing Skills

Skills are Markdown instructions under `.agents/skills/<skill-name>/SKILL.md`. Users may edit them, but should keep candidate facts out of public skill files.

Safe customization sequence:

1. Put personal identity, chronology, output preferences, and source paths in `data/profile/candidate.json`.
2. Put factual work details in structured context and writing preferences in the configured voice profile.
3. Change a skill only when the workflow itself should behave differently for every candidate.
4. Prefer replacing or shortening a conflicting rule over adding another rule at the end.
5. Keep one skill as the orchestrator for each flow; do not make it reread downstream skills during normal execution.
6. Keep fixed validation and file composition in TypeScript rather than asking Agy to reason about implementation code.
7. Test changes with fictional fixtures before using private applications.

Avoid embedding names, employers, exact personal claims, credentials, or machine-specific paths in `.agents/`, `AGENTS.md`, tests, or examples. Those files are intended to be safe to publish.

## Performance Principles

- Start a fresh Agy task for each JD.
- Use low reasoning for routine application drafting; increase it only for an unusually complex role.
- Keep the application sequence to one fetch, one intake batch, one snapshot, one context read, one bundle write, and one finalization.
- Do not inspect validators or source code during a routine application.
- Treat warnings as review information, not as an invitation to repair automatically.
- Never regenerate all artifacts merely to fix hidden timestamps or validation metadata.

## Privacy Boundary

The repository ignores `data/`, local plans, environment files, build output, and caches. Before publishing a fork, inspect the complete tracked-file list and run credential and identity scans. The fictional workspace under `examples/` is the only candidate data intended for source control.

See [Privacy](docs/privacy.md), [Workspace Format](docs/workspace-format.md), and [Security](SECURITY.md) for the supporting contracts.

## Using the app

- **Add a job:** **Add job** on the Jobs page opens a side panel with three ways in: Link (one or several, one per line), Paste, or File (PDF, Word, web page or text; drop or choose). The app reads each posting and shows its title, company, location, work setup and pay as fields above a preview of the formatted posting; a field it couldn't read is left empty and marked, and its checks (no title, title is the company, no requirements found, a short posting) show as warnings. Correct anything, then **Add to queue**: the confirmed fields go into the posting Agy reads. A posting or link pasted elsewhere in the window, or in the Agy chat, opens the same panel. Agy runs one job at a time; with "Run when Agy is free" on, the next starts when the last application finishes. A job that stalls is marked "Needs attention" and pauses the queue.
- **Edit details:** on the job page, correct the company, title, location, work setup, or pay the app read from the posting. Blank fields use the posting's value. Corrections show everywhere the job does, name new drafts and PDFs (files already made keep their names), and are never changed by a re-read of the posting.
- **See your jobs:** the Jobs page lists jobs in a table by default (fit, company, role, location, status, interview, date added); click a column to sort by it and change a status in its row. **Display** switches to a Board (a column per status, with counts) and sets sort, grouping and which columns show; **Filters** chooses which jobs show (company, location, date added, work setup, fit, Agy settings, interview, tags), and each filter that is on shows as a chip you can remove. Interview prep shows only on jobs that are interviewing. The header shows how many jobs the view lists and the live applications, the same number as the sidebar.
- **Track:** status is automatic until you set it on the job page: a job with drafts is Drafted, making its PDFs marks it Applied (with Undo), and interview prep means Interviewing. Add notes in Tracking. Archive a job from its ⋯ menu to put it away; rejected and withdrawn jobs are archived too, and the Jobs number counts only live applications. The status strip filters jobs; old applications with no reply can be closed in one step.
- **Interview:** the Interviews page lists every job with prep. A job's Interview tab shows the round stepper and, per round, Prep, Research (the job's company research), Questions, Mock, and Debrief, drawn from the JSON Agy writes. Start live mode in the app during the call.
- **Watch runs:** the bar at the top of the Agy panel shows the latest run, its result, and its top issues.
- **Find jobs (Job Search):** set titles, places, work setups, level, pay floor, and keywords in Search settings. Every run reads the open jobs of your watched companies from their own boards (free): companies of the jobs you add are watched automatically (companies Agy finds too, if you turn that on), and you can add or remove any; a watched company with no match in 30 days shows as Quiet, with one button to remove them all. **Run now** also asks Agy (one run) for more companies hiring for your titles; Agy isn't told which companies you watch, and the app drops those from its answer. The same Agy failure on runs in a row is named once. Matches are filtered by your places and setups, ranked by a quick fit (and Agy's light rating for the best 10), and folded below your bar. Select several to draft, save, or dismiss. Wellfound and Otta are searched by Agy; boards that block reading (LinkedIn, Indeed, Glassdoor, ZipRecruiter) are skipped.
- **Why postings were left out (Job Search → Runs):** each run shows "Filtered out: N", grouped by reason (too old, posting closed, skipped board or company, title words, places, already seen, and so on), largest first; open a group to see up to 25 of its postings or companies, with links.
- **Search on a schedule:** Search settings → Schedule. The default runs one search a day, the first time your computer is on after your chosen time (for example 8:00), counted from that time to the same time the next day; searches you run yourself don't use it up. The page says whether it is on. Strong matches can be drafted automatically above a rating you choose.
- **Cover letters:** Settings → Career story → Cover letter sets the length (default 200–280 words) and whether the letter leads with your career story (default) or with examples.

## Organizing jobs and folders

- **Jobs page:** Filters (company, work setup, fit, went to interview, tags), Group (company, kind of role, status, work setup), and saved views that bring back a tab, search, filters, grouping, and sort in one click. Filtering to one company shows its summary (jobs by status, average fit, interviews, a link to its research and prep). Tags are added on a job's Overview under Tracking.
- **A job is its posting.** A new posting of a role you had (same company and title, another posting) becomes its own job, with a link back to the earlier one; the same posting reuses its job only while you haven't applied or archived it. Adding a job you may already have asks first and says which of these happens.
- **Your folders (Setup):** a map of where each kind of file lives, named for the layout in use, and a quiet list of items at the top of the workspace that belong elsewhere, each with a suggested home (nothing is moved for you). Workspaces made before the tidy layout became the default can move to it here, with plain names. Preview first, apply, undo. Job folders and resumes are never moved. See `docs/workspace-format.md` § Folder layouts.

## What runs in the background

The list of what runs without the Agy panel, when each runs, and whether it uses Agy and quota is owned by `docs/app/how-agy-uses-it.md` § What runs in the background (shown in the app on Docs → How Agy uses it and Agy → How it works). What each Agy task reads is in the same file, one section per task.
