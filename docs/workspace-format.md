# Workspace Format

JobSensei creates this ignored local structure:

```text
data/
  profile/candidate.json
  resumes/
  context/
    structured/
    broad/
    denylist.md
    application_voice_profile.md
  jobs/<job-id>/
  debrief/
  .sensei/
```

`profile/candidate.json` defines identity, artifact naming, source paths, chronology, and writing preferences. It organizes sources but does not replace detailed evidence.

`profile/resume_additions.json` holds a Skills or Education section typed in setup because the base resume has none, under that resume's path; `education: null` means there is none to list. The resume file itself is not changed, and a section the file has always wins.

The configured base resume protects identity, chronology, section order, and presentation. Selected structured context is the factual authority for candidate claims. Broad context clarifies structured evidence. LinkedIn and secondary resumes provide lower-weight historical or corroborating support.

Each accepted job uses `jobs/<job-id>/` with `original_jd.md`, `evaluation.md`, a profile-named resume, `cover_letter.md`, `pdfs/`, and hidden `.sensei/` run state. New runs generate one evidence-linked `.sensei/application_bundle.json`; finalization derives the legacy draft and verification files. `original_jd.md` is the cleaned posting: the app removes any application form, button text, and invisible characters, and gives a plain paste a header (title, company, location, source) and headings. A form found in a paste or page is kept apart in `.sensei/application_form.md`, where the Questions tab reads its questions. `.sensei/posting.json` is the app's structured reading of the posting (title, company, location, board, role overview, company line, requirements with `req:N` IDs, responsibilities, preferred items, benefits, pay as text and numbers, work setup and days in office, travel, experience, seniority, work authorization, tools named in the requirements, and a `missing` list of facts the posting does not state). The app writes it when a posting is saved and rebuilds it whenever the posting or the parser version changes; every screen and check reads requirements, pay, and work setup from it. `.sensei/capability_map.json` (workspace level) is the app's capability map: for each universal capability (`src/shared/capabilities.ts`) the evidence rows that show it, best first, with a level and the last year; it is rebuilt from the evidence rows whenever they change, and each draft's `application_context.json` lists a requirement's closest rows in `requirements[].evidenceIds`. Interview preparation is stored under `interviews/` only after explicit interview intent.

`ready-to-send/` holds finished files that belong to no job: `base/` (the PDF of a Markdown base letter) and one folder per job type from Profile → Tailor, with its resume, `cover_letter.md`, their PDFs and `tailored.json` (`version`, `typeId`, `madeAt`). The app makes the folder when it is first needed. Drafts never read it.

Application questions: `jobs/<job-id>/application_answers.md` holds the written questions from the posting's application form (Greenhouse, Ashby, and Lever links) or questions pasted in the app, each as a `###` heading followed by its answer, by notes when the employer asks the candidate to write it themselves, or by a skipped note with its reason (nothing real to answer it with). You can edit it; the app shows and copies the edited text. `jobs/<job-id>/.sensei/application_questions.json` records the questions, word and sentence limits, each decision (answer, skip, notes) and kind, status, timing, warnings, and the cited evidence. A background Agy, separate from the terminal, writes the written answers. Facts and choices a form asks for (location, salary, eligibility, start date, Yes/No dropdowns) are neither listed nor answered: the candidate fills those in on the form, and they never go to Agy. A job with no written question has no Questions tab; **More → Add a question** takes one by hand.

The application tracker lives in `jobs/<job-id>/.sensei/tracker.json` and is written only when the user changes a job's status, dates, or notes in the app: `status` (`saved`, `applied`, `interviewing`, `offer`, `rejected`, `withdrawn`), `appliedAt` and `archivedAt` (`YYYY-MM-DD` or null; `archivedAt` is set when the user archives the job, keeping its status), `notes`, and a `history` of status changes. Agy and the pipeline never write it. It also holds `interviews` (real interviews only, each with `round`: recruiter, hiring_manager, practical, final, or other, an optional `date`, `note`, and `source`) and `outcome` (`stageReached`, `result`: rejected, withdrew, no_reply, offer, accepted, declined, the user's `reason`, and `date`), entered in the job's "What happened?" panel. Prep files alone never count as an interview there.

`.sensei/application-history.json` remembers every application outside the job folders (`electron/application-history.ts`), so deleting a job never changes your numbers. Each entry in `applications` holds the job's ID, company, title, posting link, tracker (status, dates, status changes, interviews, and outcome, without your notes), `statusFrom` (`user` when you set the status, `app` when it was worked out from the PDFs or interview prep), score, and the few posting facts Overview counts; never a document. The app fills it from the job folders whenever it reads them: a job that is still there always wins, a folder that is gone keeps its last entry, marked with `deletedAt`, even when a new job takes the same folder name, and a job that no longer counts as an application (moved back to Saved, or its PDFs removed) leaves. Overview lists the deleted ones, where Forget removes an entry for good. A file that can't be read is kept beside the new one as `application-history.unreadable-<time>.json`.

`.sensei/job-list-cache.json` is a cache of the job list (`electron/job-list-cache.ts`), so a start rereads only the jobs whose files changed. A saved summary is used only while every file it was read from is unchanged and the app's code is the same; deleting the file is always safe and only makes the next start slower. It is left out of backups, candidate exports, and draft copies.

`.sensei/auto-archive.json` holds the user's choice in Settings → Privacy and data: `days` (30, 45, 60, 90, or 180) after which an application with no reply archives itself, or null for never, the default (`electron/auto-archive.ts`; `staleApplications` in `src/shared/tracker.ts` owns the rule). It sets `archivedAt` in the job's tracker and nothing else.

`jobs/<job-id>/.sensei/job-overrides.json` holds the user's corrections from Edit details on the job page (`src/shared/job-overrides.ts`): `company`, `title`, `location`, `workMode`, and `pay` (`min`, `max`, `currency`, `period`), each null when not corrected. It is laid over the posting record and `job.json` wherever the job is shown or named, and nothing but Edit details writes it.

`jobs/<job-id>/.sensei/framing-choices.json` lists the flagged lines the user chose to keep as written (`{ "kept": [<line text>] }`); a line whose text changes is checked again. Written only by Keep on the job page.

`jobs/<job-id>/.sensei/job_record.json` is the app's summary of a job, rebuilt when the job's files change and saved only when it differs: the rating (score, decision, confidence, whether it rates the posting's requirements by ID and still matches the posting), requirement rows, must-haves, gaps, gap terms (posting tools in rows the evidence didn't cover), documents present, posting facts (pay numbers, work mode, seniority, experience, tools, missing facts), interviews (prepared rounds, recorded interviews, furthest round), the outcome, and a health check per area (posting, evaluation, documents, tracking) with a note on how to fill each gap. Jobs ⋯ → Data health lists the jobs with gaps. The Overview page counts an interview when one is recorded or you marked the job Interviewing or Offer, never from prep files.

Interview rounds live under `jobs/<job-id>/interviews/<round-id>/`. Agy writes the round's questions as `question_bank.json` (`src/shared/question-bank.ts`), its prep notes as `prep.json`, and the job's research as `interviews/company_research.json` (`src/shared/interview-docs.ts`); `interview:check` writes `question_bank.md`, `prep.md`, and `company_research.md` from them and records what it wrote in `interviews/.sensei/rendered.json`. If one of those Markdown files was changed by hand since, the new version waits in `interviews/.sensei/pending/` (same path as the file, e.g. `pending/<round-id>/prep.md`) until the user chooses Replace or Keep mine on the round page. Rounds without JSON keep their Markdown as written.

Interview recordings sit straight in `debrief/`, no subfolders (only Mock Interview's own `debrief/mocks/` and `debrief/interview-memory/` stay as they are), named `<company>-<stage>[-<date>][-n].<ext>` (the job ID instead of the company when the company has more than one job); the name links a recording to its job, unless the user picked one: `links` in `.sensei/content-sources.json` keeps that choice, and follows the job when its folder is renamed; `declined` lists the recordings you said belong to no job, so none is suggested again. A company called by one everyday word is suggested only when the title writes it as a name and also names the job title, the round, or a nearby interview day. Practice runs are named `mock-…`. Recordings added in the app get these names; Setup → Your folders → Tidy files renames older ones. A recording's title, day, and people are read from the top of its text (`src/shared/recording-facts.ts`), then its name; a date that can be read two ways (03/04/2026) isn't guessed, and the day the file was added stands in. `.sensei/content-sources.json` records each one the app has seen (content hash; duplicate or skipped). Each recording's reading is saved in `.sensei/debrief-reviews/<recording name>.json` with the content hash it was made at (a changed file is read again) and `update`: the one-line summary of what it changed and whether it was undone. Recordings are text (`.md`, `.txt`, `.vtt`, `.srt`): one added in the app as a PDF, Word, RTF, JSON, or CSV file is saved as `.md` text, so the list and the review read its words.

The app reads each recording and mock on its own and keeps `profile/get_better.json` current (U204): `items` (what to do better, how, the moment that shows it, status new / improving / done), `keepDoing` (with the candidate's own phrases marked), and `questions` (each question asked, how often, and when last). Before each recording or mock changes it, the story bank, or `context/structured/interview-stories.md`, the app copies all three into `.sensei/interview-updates.json` (newest first, up to 40) for Undo, which puts them back only when no later update changed them. Dates written there before the app read a recording's own day are corrected once at start, only where the app wrote them (`electron/recording-dates.ts`). The older `profile/interview_voice.md` and `debrief/interview-memory/` are read once, to start the list, and never written.

`jobs/<job-id>/.sensei/document-state.json` records what you did with the resume and letter on the job page (`electron/document-state.ts`): a fingerprint of each document as you last saved it, the changed headings, jobs or dates you kept, and the lines you asked Agy to change, each with the line before until you choose, and for a line you reworded, the base resume line it stood for. Deleting it loses no words of the documents.

Career files added in the app (Profile → Sources → Add files, or drag and drop) are copied into `context/structured/` (work records) or `context/broad/` (notes and documents); the originals are not touched, existing files are never overwritten, and the same file added twice is not copied again. A file without an evidence table (plain notes, a PDF or Word resume) is then read in the background: Agy proposes evidence rows that quote it, and each one the user accepts on Profile → Your data goes into `context/structured/<name>-records.md` (created with the standard table). The added file itself is never changed. Until the user sets a status, the app derives one: Interviewing when interview prep exists, Applied when application drafts exist (applied date = the day the job was added), otherwise Saved.

The job queue lives in the workspace at `.sensei/job_queue.json`: `autoRun` and up to 50 `items` (`kind`: link or paste, `url` for a link, a display `label`, an optional `note`, `manual` for items sent from the chat, `status`: queued, running, done, needs_attention, plus sent and finished times and the resulting `jobId`). A pasted job description is saved as `.sensei/staged-jds/<item-id>.md` (with a `.json` of parsed company, title, and location) and removed once its item leaves the queue. The app sends one job at a time to Agy, only when Agy is idle; links and pastes from the chat join the same queue, so a new paste never replaces a running job.

Job Search keeps its files in `.sensei/job-search/`: `settings.json` (titles, places, work setups, level, pay floor, keywords, boards, watched companies with how each was added, schedule, limits, ratings), `state.json` (every found job with its quick score and any Agy light rating, every run with what it found and left out, links already seen, and drafts a scheduled search marked for the app to queue), `postings/<find-id>.md` (each found posting, cleaned like any other), `scheduled.log`, and `run.lock` (one search at a time between the app and the schedule). Nothing in `state.json` is ever trimmed.

`.sensei/evidence_snapshot.json` in each job is stored gzip-compressed (about five times smaller); the app reads compressed and older uncompressed snapshots alike.

Files outside `data/` are application source and public documentation. Never place private candidate data in `examples/`; examples must remain fictional.

## Folder layouts

A workspace uses one of two folder layouts. The app, its saved data, and every check name files the same way in both (the *logical* path, the left column); only the place on disk differs. `src/shared/workspace-layout.ts` owns the names, and `.sensei/layout.json` records which layout a workspace uses (no file = original). A new workspace or Recruiter candidate folder that starts empty gets the tidy layout; one that already has the user's files keeps the original layout until the user moves it in Setup → Your folders.

| Logical path (always) | Original layout | Tidy layout |
|---|---|---|
| `context/structured/` | same | `career/records/` |
| `context/broad/` | same | `career/notes/` |
| `context/<other files>` | same | `career/` |
| `context/application_voice_profile.md` | same | `profile/writing-voice.md` |
| `context/denylist.md` | same | `profile/private-names.md` |
| `profile/story_bank.md` | same | `profile/story-bank.md` |
| `profile/interview_voice.md` | same | `profile/interview-voice.md` |
| `debrief/interview-memory/` | same | `interviews/memory/` |
| `debrief/` (flat, named by company and stage) | same | `interviews/recordings/` |
| `jobs/<job-id>/`, `resumes/`, `profile/candidate.json` | same | same |

Setup → Your folders previews the move, applies it, and can undo it (`electron/layout-migration.ts`). Nothing is deleted: exact copies, old `screened-jobs/`, and leftover run files go to `archive/`. Agy's copy of the instructions in the workspace is rewritten with the disk names, and a file an Agy run writes to an old path is moved to its real home.
