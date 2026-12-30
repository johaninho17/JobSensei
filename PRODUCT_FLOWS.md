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
2. First setup is three steps on one page: your resume (dropped or chosen; the app shows the name, jobs, skills, and education it read, you correct the name, a job that may be missing is said beside the list, a missing Skills or Education section can be typed without changing the file, and someone with no education to list ticks that instead and gets resumes without the section); Agy sign-in, with Agy's own screen open beside the directions; and your first job, which ends setup on the Jobs page. Someone who already has jobs keeps every page when their resume goes missing, and finds these steps on Profile. "Do this later" skips the sign-in without marking it done. The file prefix is made from the name and can be changed in Setup. Profile → Setup lists the recommended extras (career files, career story, interview logistics, names to keep private, writing voice).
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

- restores protected identity, contact details, employers, titles, dates, locations, education, and structure from the base-resume baseline, with a phone, email or location the user has changed in Settings since, for as long as the resume file still shows the old one;
- derives the hidden draft and evidence map without another AI pass;
- calculates the authoritative score: Agy rates each of the posting's own requirements against your evidence, and the app sets the weights, checks each rating against the cited evidence and the posting's wording, caps a years ask by the years of matching work in your dated records, and derives the must-haves (met / to learn / blocker). A role you match only through transferable experience lands around 3.5 with the default credit; the gate is 3.2 by default. Both are yours to change in Agy → Behavior, and each job keeps the credit and gate it was rated under;
- rates at most twelve required items, the weightiest ones, and names the others under "Also Asked, Not Rated" in `evaluation.md` and on the job page;
- checks the posting's keywords Agy listed (each must be in the posting, and one marked as backed must be named in the evidence it cites or in your base resume) and the skills it picked for the job from your evidence (projects, career files, confirmed interview stories): it removes a skill that neither your evidence nor your base resume names, and one Agy itself marked as not backed. Agy judges what your evidence means; the app only looks for the words. A tool you only studied is marked `(studied)` in the skills, and a work bullet that names one gets a warning. A duty copied from the posting is taken out of the skills. A skill from your base resume comes back when the posting names it, when nothing else on the resume says it, or when its line has room;
- puts skills that only changed order back in your resume's order, and says so in the evaluation. It never undoes a rewritten bullet;
- names a few of those backed keywords the resume leaves out, as a suggestion, and lists, on the Checks page and in `evaluation.md`, the ones it didn't count because the evidence doesn't use those words and the skills it removed;
- names to Agy each skill on the resume that it matched to other words in the evidence, with the row and its scope note. Agy must copy whole sentences from the row, and such a match counts for the skills lines only: a work bullet that names it gets a warning;
- lets an earlier role change when you have given more context for it and that shows something the job asks for; a change that cites none of that role's evidence is undone. It also measures the **stretch**: how much of the resume was tailored and how far each changed line reaches past its evidence (shown under More → Evaluation, never part of the score);
- writes the reviewable Markdown resume, cover letter, and evaluation;
- stops after one attempt, even when review warnings exist.

**Compare with base** (job page, on Resume and Cover letter) shows two finished pages beside each other: the base the document started from, with the words this job's version left out in red, and this job's version, with its new words in green. A skill that only moved is not marked, and a document that is still the base says so. Where there is no room, the pages stand one above the other. It shows only when there is a base to compare (the base resume in the draft's snapshot; the base letter in cover-letters/). The job posting is under **More → Posting**, and the full check and the evaluation are one page, **More → Evaluation**.

**Make PDFs** is the one button of a drafted job. It makes the resume and letter PDFs, marks the job applied (with Undo; the Recruiter Edition leaves the status alone), and the PDFs then stand in the job's header to drag into a form or open. No finding of the check stands in the way: a line your records don't back is marked at that line, with keep or take out, and a letter longer than allowed is made and said to be long. Only unsaved edits are asked about first.

The app shows you a warning only when it names something you can look up and do something about: a number, tool, skill or job title your files don't show, a private client's name, taking the lead where your record says otherwise, old contact details, a job, heading or date that differs from your base resume. Warnings that compare wording, such as a line that reaches further than your framing setting (Agy → Behavior), go to Agy only.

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

Before anything is written, the job page looks up the tools the posting names in your files. A tool they show needs nothing from you. For up to three others the app asks "Not seen in your files: NAME. Have you used it?" **Yes** asks where, in one sentence, which is filed into your career records as your own words; **No** is remembered as your answer; **Skip** never asks about it again. An answer holds for every job and can be changed there, and a file that names the tool counts more than an older No. This needs no AI. The Recruiter Edition doesn't ask: the recruiter can't answer from the candidate's own experience.

Generated Markdown is a draft for human review. Users can open and edit Markdown in the document viewer. PDF export begins only when the user clicks the export action. Once made, the PDFs stand on the Resume and Cover letter tabs to drag into the application; a click on one offers to show the file or copy its path. On the day a job is marked applied, **I didn't send it** takes that back. If the resume or letter still shows a phone, email or location the user has changed in Settings, the app asks before it makes the PDF.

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

### Your story bank

- `profile/story_bank.md`: your true stories. It grows from your interviews: the app reads each recording and adds the stories you told that it doesn't have, with the next ID. You can edit it too. Every round and written answer picks from all of it, with a line saying which stories recent applications used.
- Transcripts are performance records. A work story you told, in your own words, becomes a row in `context/structured/interview-stories.md`; then resumes, letters, and interviews can use it.

Profile opens on Overview: your base resume, your base cover letter and your contact details, to send without an application in the app. One switch above the page shows the resume or the letter. Drag the shown file onto a form, open it, or replace it; a Markdown file gets a Make PDF button first. Nothing here marks a job applied.

Profile → Tailor makes a resume and letter for a kind of job, without a posting. Open a field, such as Sales or Engineering, or search, and pick one of its job types (`src/shared/job-types.ts`: SDR, account executive, customer success engineer, project manager, nurse, and more); each has a set rubric, keywords and format, the same for everyone, shown before anything runs. The truth rules are the same as for a posting: only what your own files show goes on the resume. The version is saved in `ready-to-send/<job-type>/`, names no company, and creates no job.

Profile → Story bank lists every story: its title, when, its themes, and what it was used for. Click a story to read all of it or change it; only the lines you change are written, and nothing is saved if the file changed on disk meanwhile. The ⋯ menu opens the whole file.

### Recordings are read on their own

Add a transcript or your notes in Interviews → Recordings (paste, drop, or pick files; real or practice), or put a file in `debrief/`. The app reads every recording of 300+ words by itself, one at a time and never during a draft: when it starts, when you add one, and when the folder changes. Older recordings are read too. A recording's title and day come from the top of the file when it names them; when its title names a company you have a job at, the app offers that job and links it only when you say so. You can pick another job or none instead, and click a chosen job later to change it. Agy first says what the file is (an interview, notes, an answer assistant's log, or not an interview), scores each answer 1–5 for structure, specifics, and relevance when the file has turns, and gives an overall verdict. Then each recording does three things, every item checked against the file's exact words:

- **Coaches you.** Agy edits your Get better list: what to do better, how, and the moment in this interview that shows it, each marked new, improving, or done. Items that no longer matter are dropped, and the same habit is one item, not two. What lands goes under Keep doing, with the phrases that sound like you.
- **Adds to your context.** Facts about your work, in your words, go to `context/structured/interview-stories.md` (a fact said again updates its row; one the interview shows is wrong is dropped, unless a story stands on it). Stories you told join the story bank; one told again gets its new details.
- **Records the questions.** Every question a real interviewer asked joins one list, most asked first, with how often. A practice interviewer's questions aren't kept.

Interviews → Recordings lists each recording with its date, interview, kind, whether it was read, and its result. Click one to see what it changed, with **Undo**, which puts back every file it changed. Undo goes newest first: if a later interview or mock changed the same files, undo that one first. A mock interview's review does the same: it coaches the same Get better list and adds the facts from your answers (none when practice isn't counted as evidence in Settings → Truth and privacy). A review that fails (Agy out of time or quota) waits for the next start or Try again. The review shows under the recording and on the job's Debrief tab, and its answer scores show on the matching question cards beside mock scores. Reviews are saved in `.sensei/debrief-reviews/`.

### Get better

Interviews → Get better (also on Mock Interview) is the list every interview and mock keeps current: what to work on, what is still to do first, each with how, where it was seen and its state (click one for the words that show it); Keep doing; the questions you get asked, most asked first; and Scores, every scored interview and mock with its structure, specifics and relevance. Interview prep reads it: the round's pressure questions target what you're working on, the questions you're asked most are prepared, and your phrases shape the cues. Letters and written answers reuse your phrases. The first time it opens, the list starts from your older interview files with no Agy call. For an interview with no job, pick "No company (general)" and a role on Mock Interview ▸ Practice; a general mock asks the questions you get asked most.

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

- **Add a job:** **Add job** on the Jobs page opens a side panel with three ways in: Link (one or several, one per line), Paste, or File (PDF, Word, web page or text; drop or choose). The app reads each posting and shows its title, company, location, work setup and pay as fields above a preview of the formatted posting; a field it couldn't read is left empty and marked, and its checks (no title, title is the company, no requirements found, a short posting) show as warnings. Correct anything, then **Save job** (the job joins Jobs as Saved, nothing goes to Agy) or **Save and draft with Agy** ("Save N jobs and draft with Agy" for several): the job joins Jobs at once and waits for Agy, and the confirmed fields go into the posting Agy reads. A posting or link pasted elsewhere in the window, or in the Agy chat, opens the same panel. Agy runs one job at a time. While jobs wait, the Jobs page shows the queue with its one switch: "Queue running" with **Pause the queue**, or "Queue paused" with **Start the queue**. Running, the next job starts when the last application finishes; paused, nothing goes to Agy and waiting jobs show as Paused. Adding a job never changes the switch: when the queue is paused, the panel says so. To keep a job away from Agy, use **Save job**. **Draft now**, on a saved job or on a waiting one, puts the job before the other waiting jobs; the job being drafted is never interrupted, and a job stands in the queue once. The job's page says what it waits for, with **Sign in** when Agy needs it. A job that stalls is marked "Needs attention" and pauses the queue.
- **When a job fails:** it stays in the queue marked Needs attention, with Try again and Remove, and the jobs behind it go on.
- **When Agy has no quota left:** a queued job stays in the queue and its line says when Agy is back ("Waiting for Agy until 3:40 PM"); with the app open it goes on by itself then, once, and closing the app keeps the time. When Agy gives no time, the app looks again every 15 minutes. **Try now** looks at once. A paused queue stays paused, and a job whose documents you are editing waits until you save or discard. Everything that needs no AI works meanwhile.
- **Finished page:** Resume and Cover letter open as the page their PDF will be. Looking at it saves nothing. **Edit text** shows the words, to read or change.
- **Edit details:** on the job page, correct the company, title, location, work setup, or pay the app read from the posting. Blank fields use the posting's value. Corrections show everywhere the job does, name new drafts and PDFs (files already made keep their names), and are never changed by a re-read of the posting.
- **Open the last conversation:** in the same ⋯ menu, when you had one with Agy about this job. It opens in the Agy panel, and you go on from there. While Agy drafts a job, it waits.
- **See your jobs:** the Jobs page lists jobs in a table by default (score, role, company, location, status, date added); click a job to open it, a column to sort by it, and change a status in its row. The strip above the jobs counts each stage (Saved, Drafted, Applied, Interviewing, Offer, Archived); click one to see only those jobs, in the table or on the Board, and click it again to go back to Active. **Display** switches to a Board and sets sort, grouping and which columns show; **Filters** chooses which jobs show (company, location, date added, work setup, score, Agy settings, interview, tags), and each filter that is on shows as a chip you can remove. On the **Board**, drag a card to another column to change its status, or onto Rejected or Withdrawn, which appear at the bottom while you drag; the card's ⋯ menu does the same by click or keyboard, and both have Undo. A job goes back to Drafted if it has drafts, or to Saved if it has none. A view of one status shows only that status. Interview prep shows only on jobs that are interviewing. The counts in the strip, Active and All follow the search and the filters. Where the columns have no room (a small window, or beside the Agy panel), the company and the place stand under the role and the date under the status.
- **Track:** status is automatic until you set it on the job page: a job with drafts is Drafted, making its PDFs marks it Applied (with Undo), and interview prep means Interviewing. Add notes in Tracking. Archive a job from its ⋯ menu to put it away; rejected and withdrawn jobs are archived too, and the Jobs number counts only live applications. Rejected and Withdrawn are offered once a job was applied to; archive one you never applied to. Old applications with no reply can be closed in one step.
- **Interview:** the Interviews page lists every job that is interviewing, has prep, or has an interview you recorded, with its next round, soonest date first. **Past** is one table of every interview you have done, newest first: real and practice interviews, with or without a recording, each with its date, company and role, round, how it went, and the first thing to do better. A click opens the review under the row, or the round's page when there is none. Rounds of a finished job that were only prepared stand at the end. Each interview you record finishes one round. A job's rounds sit on the line at the top of its page: done, next, and later. A round's page shows one question at a time beside the question list, with Prep, Research (the job's company research), Mock, and Debrief as views, drawn from the JSON Agy writes. Add, change, or clear the interview date there; preparing the round again keeps it. The main button is Mock interview before the day, Start live mode on the day, and Debrief after it.
- **Watch runs:** the bar at the top of the Agy panel shows the latest run, its result, and its top issues.
- **Find jobs (Job Search):** set titles, places, work setups, level, pay floor, and keywords in Search settings. Every run reads the open jobs of your watched companies from their own boards (free): companies of the jobs you add are watched automatically (companies Agy finds too, if you turn that on), and you can add or remove any; a watched company with no match in 30 days shows as Quiet, with one button to remove them all. **Run now** also asks Agy (one run) for more companies hiring for your titles; Agy isn't told which companies you watch, and the app drops those from its answer. The same Agy failure on runs in a row is named once. Matches are filtered by your places and setups, ranked by a quick score (and Agy's light rating for the best 10), and folded below your bar. Select several to draft, save, or dismiss. Wellfound and Otta are searched by Agy; boards that block reading (LinkedIn, Indeed, Glassdoor, ZipRecruiter) are skipped.
- **Why postings were left out (Job Search → Runs):** each run shows "Filtered out: N", grouped by reason (too old, posting closed, skipped board or company, title words, places, already seen, and so on), largest first; open a group to see up to 25 of its postings or companies, with links.
- **Search on a schedule:** Search settings → Schedule. The default runs one search a day, the first time your computer is on after your chosen time (for example 8:00), counted from that time to the same time the next day; searches you run yourself don't use it up. The page says whether it is on. Strong matches can be drafted automatically above a rating you choose.
- **Cover letters:** Settings → Writing → Cover letter sets the length (default 200–280 words) and whether the letter leads with your career story (default) or with examples.

## Organizing jobs and folders

- **Jobs page:** Filters (company, work setup, score, went to interview, tags), Group (company, kind of role, status, work setup), and saved views that bring back a tab, search, filters, grouping, and sort in one click. Filtering to one company shows its summary (jobs by status, average score, interviews, a link to its research and prep). Tags are added on a job's Overview under Tracking.
- **A job is its posting.** A new posting of a role you had (same company and title, another posting) becomes its own job, with a link back to the earlier one; the same posting reuses its job only while you haven't applied or archived it. Adding a job you may already have asks first and says which of these happens.
- **Your folders (Setup):** a map of where each kind of file lives, named for the layout in use, and a quiet list of items at the top of the workspace that belong elsewhere, each with a suggested home (nothing is moved for you). Workspaces made before the tidy layout became the default can move to it here, with plain names. Preview first, apply, undo. Job folders and resumes are never moved. See `docs/workspace-format.md` § Folder layouts.

## What runs in the background

The list of what runs without the Agy panel, when each runs, and whether it uses Agy and quota is owned by `docs/app/how-agy-uses-it.md` § What runs in the background (shown in the app on Docs → How Agy uses it and Agy → How it works). What each Agy task reads is in the same file, one section per task.
