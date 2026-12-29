# How Agy uses your data

Agy gets only what a task needs, not everything you have. Each skill below is a set of instructions that ships with the app.

## Application drafts

**When:** a job reaches the front of the queue.
<!-- feature:!candidates -->
**Agy reads:** the posting, the rows of your work records that match it (usually about twenty), your base resume's layout, your writing voice, and your preferences.
**It writes:** a tailored resume, a cover letter, and a fit rating against the posting's own requirements.
**What helps most:** work records with clear dates and results; a base resume in the shape you want to send.
- Bullets that already fit stay as they are; the rest are reworded from your records, never invented.
- Your current role is written as current; earlier roles and earlier phases as past.
<!-- /feature -->
<!-- feature:candidates -->
**Agy reads:** the posting, the lines from the open candidate's files and your notes that match it, their base resume's layout, and your instructions for Agy (Settings) with the candidate's own (the candidate → Their settings), which win over yours. Only that candidate's folder; never another candidate's.
**It writes:** a tailored resume and a fit rating against the posting's own requirements.
**What helps most:** notes with where and when ("at Northstar Labs since 2022…"); a base resume in the shape you want to send.
- At the current job, three or four bullets are reworded for the posting and the rest kept; earlier jobs stay as written.
- The truth rules sit above your instructions: wording may be stronger, but nothing the files don't state is added.
<!-- /feature -->

## Cover letter

You pick a style in Settings → Writing: Career story (the default), What I'm looking for, Examples, or Technical. Each style's rules are shown there; change them or reset them to the default. With a base letter, every letter keeps your letter's paragraphs, format, and voice. It keeps your opening, names the job, and adds one plain sentence on why this company (what it's trying to do and who it helps, never its products). The app picks the one of your stories whose work is closest to the job; Agy tells it in the paragraph about your work. Nothing else has to change. If you have no base letter, Agy writes one before your first draft, from your voice and career story with nothing about any company, and saves it in cover-letters/. Edit it in Settings → Writing (Edit base letter); Agy never changes it after that. Choose None there to go without one.

## Fit rating

Each requirement from the posting is rated against your records: met, close, learnable, or a gap. Must-haves you lack lower the score but never block you, unless they're legal blockers. Lines about where, when, or how the job is worked (location, office days, travel, on-call) and your right to work are never scored and stay out of the must-have list; only a right-to-work line you can't meet shows, as a blocker. A requirement that asks for years ("5+ years in sales engineering") is checked by the app against the dated months of your records whose work matches it, counting the work 65% and the title you held 35%; falling short lowers that rating, and the must-have list shows the count. How much close and partial matches count is your choice on Agy → Behavior: Generous, Balanced (the default), Strict, or your own numbers.
<!-- feature:applicationQuestions -->

## Written application questions

**When:** right after an application run starts, for Greenhouse, Ashby, and Lever postings.
**Agy reads:** the questions, the posting, that job's evidence, your stories and voice.
**It writes:** answers in your words, as short as each question needs (only a limit the form states is followed; there is no minimum); logistics questions are left for you. Each answer's first sentence answers the question, and every sentence after it stays on the question. Your career story and phrases are used only in "why us" and "anything else" answers, one line at most, never the same line twice in a job. Experience answers say how you work in general and tell a story only when the question asks for an example; questions that continue one topic (the problem, what you did, the outcome) share one story, and other answers use different stories. "Why us" answers talk about the company and what you'd bring, not its product details. A saved answer from another job is a starting point Agy rewrites; only plain facts (your tools, your work setup) are reused as they are. The app flags an answer that reuses a story, tells a story or names product details in "why us", tells a dated event when no example was asked for, or doesn't answer in its first sentence. An answer with a sentence off the question, a line already used in another answer for the job, or a sign-off like "thank you for your time" is sent back to Agy once to fix.
<!-- /feature -->
<!-- feature:interviews -->

## Interview prep

**When:** you ask for a round (Prepare … on the job or in the Agy panel).
**Agy reads:** the posting, your evidence (fresh if your records changed since the application), your whole story bank (with which stories your recent applications used), interview voice, role memory, and earlier rounds.
**It writes:** a question bank and prep notes. About half the questions are the common ones; the rest are harder ones built from the posting's own work: one specific example under constraints, a depth question on the hardest requirement, a failure scenario, a customer problem you turned into a change. Each experience answer opens with what happened and ends with how it turned out; a story map shows which story answers which kind of question.
**What helps most:** a story bank where each story says what happened, roughly when, and how it ended; recordings of real or practice interviews.
<!-- /feature -->
<!-- feature:jobSearch -->

## Job search

**When:** Run now, or on your schedule (Search settings).
**Agy reads:** your search settings only (titles, places, level, pay floor, words to leave out). Never your resume or records.
**It finds:** companies hiring for your titles; the app then reads their job boards itself. A quick rating of the best matches uses a short summary of your roles and skills.
<!-- /feature -->
<!-- feature:profileQuestions -->

## Your answers to Questions for you

**When:** about a minute after you answer one of the **Questions for you** on **Your facts**, and after the scheduled search.
**Agy reads:** your answers and your career record files with their rows.
**It does:** updates the row that already covers the subject (adding what you said, or correcting what your answer contradicts), and adds a new row only when nothing covers it yet. It keeps your exact limits, and the app backs up each file first. Drafts then use it from there.
<!-- /feature -->

## What runs in the background

These run without the Agy panel open, and keep going when you switch pages. The ones that use Agy count against your Agy quota; the rest are the app's own work and cost nothing.

<!-- feature:!candidates -->
| What | When it runs | Uses Agy |
|---|---|---|
| Application drafts | Each job you add, one at a time, when it reaches the front of the queue. "Pause the queue" on the Jobs page holds them | Yes, in the Agy panel's conversation |
<!-- /feature -->
<!-- feature:candidates -->
| What | When it runs | Uses Agy |
|---|---|---|
| Application drafts | Each job in a candidate's queue, one at a time. When the open candidate's queue is done, the app opens the next candidate with jobs waiting | Yes, in that candidate's own conversation |
<!-- /feature -->
<!-- feature:applicationQuestions -->
| Written application questions | Right after an application run starts, for Greenhouse, Ashby, and Lever postings | Yes, a separate background conversation per job |
<!-- /feature -->
<!-- feature:jobSearch -->
| Job search | Run now, or once a day on your schedule: the first time the computer is on after your set time. Missed while the app was closed, it runs when the app opens or the computer wakes | Yes, for one search of up to five web searches (your schedule can skip Agy on some days); reading companies' job lists doesn't |
| Watched companies | With every search, and alone with Check watched companies | No |
| Light rating | After a search, up to 10 of the best new matches in one call; or Rate with Agy | Yes, one call |
<!-- /feature -->
<!-- feature:profileQuestions -->
| Filing your answers | About a minute after you answer a question under Questions for you, when the app opens with answers waiting, and after the scheduled search | Yes, one call for all waiting answers |
<!-- /feature -->
<!-- feature:contentRefresh -->
| Interview content update | Only when you press Update from new recordings | Yes |
| Interview recording reviews | New recordings on their own; older ones only when you press Review or Review all not-yet-reviewed recordings, one at a time and never during a draft. Each review proposes facts and whole stories; Add to story bank writes a story with the next ID | Yes, one call per recording |
<!-- /feature -->
<!-- feature:interviews -->
| Interview prep | Only when you ask for a round | Yes |
<!-- /feature -->

Nothing here sends your files anywhere except to Agy for the task named, and each task gets only what it needs (see the sections above).

## What never uses Agy

<!-- feature:!candidates -->
Reading job boards, checking whether postings closed, quick fit scores, Setup checks, Learnings, and counting the content not read yet (career files, mock findings to approve) are the app's own work, with no AI.
<!-- /feature -->
<!-- feature:candidates -->
Reading postings, suggesting which candidates a posting fits, the Review screen, Mark applied, the Pipeline, and Reports are the app's own work, with no AI.
<!-- /feature -->
