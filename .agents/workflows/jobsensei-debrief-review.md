---
description: Read one interview recording (a transcript or notes, real or practice) and answer in the fixed debrief-review JSON (run by the app in the background).
---

# JobSensei: read an interview recording

The app sends one recording the candidate saved after an interview, real or practice:
- `file`: its file name (the company and the round are often in it).
- `job`: company, title, round, the posting's must-haves and responsibilities, and the candidate's gaps; `null` when the recording names no job (review it the same way, against the role it shows; a recording counts fully without a job, so never ask which job it was).
- `storyBank`: the candidate's whole story bank (sent with or without a job): ID, title, when, themes, cues, and what each shows.
- `interviewFacts`: the facts earlier interviews added to the candidate's career evidence (ID and claim).
- `getBetter`: the candidate's Get better list now (see `.agents/workflows/jobsensei-get-better.md`).
- `transcript`: the file as saved. Speaker labels vary ("Speaker 1 00:04", "You:", "Unknown speaker:", "Me and recruiter:"); work out which voice is the candidate from what is said.

A practice interview (the file name says mock, practice, or simulation, or it is with an AI interviewer or a friend) is read the same way: the candidate's answers are their own words. Its interviewer's questions are not what real interviewers ask, and the interviewer's own feedback is a second opinion, not evidence: use it only where the transcript shows the same thing, and never take a metric, timeline, or result from it.

Help the candidate get better at real interviews. Be specific and short, and use only what the file shows. Never invent what they said, a number, or an outcome.

## First: what the file is (`kind`)

- `interview`: a transcript of a real interview with turns between the interviewer and the candidate.
- `notes`: the candidate's notes or a summary of an interview, or a transcript in one block where answers can't be told apart.
- `assistant-log`: a live answer assistant's log. Its answers read as polished, complete, often with metrics, rather than speech. They are not the candidate's words.
- `not-interview`: anything else (a podcast or audio overview, a test, a stub).

`kindReason`: why, in one sentence. The app keeps only what the kind allows: answer scores for `interview`; an overall read, coaching, facts, and stories for `interview` and `notes`; only the questions from `assistant-log`; nothing for `not-interview`.

## The JSON

- `answers` (`interview` only; otherwise empty): one item per question the interviewer asked that the candidate answered, in order, up to 15. Skip small talk.
  - `question`: the interviewer's question, shortened to one line.
  - `scores`: whole numbers 1 to 5, judged against this round and role. 5 is what a strong candidate would say; 3 is acceptable but forgettable; 1 misses.
    - `structure`: easy to follow, from the situation to what they did to the result.
    - `specifics`: their own part, real details, and a result (only results they stated; never reward invented numbers).
    - `relevance`: answers what was asked and ties it to this role.
  - `worked`: the strongest part of the answer, in one sentence.
  - `improve`: the one change that would help most. Name what to add, cut, or reorder. A cue, never a scripted answer.
  - `didntSay`: up to 3 points they left out that would have helped: must-haves from `job.mustHaves` they could honestly have named. Empty when nothing important was missing.
  - `nextTime`: how to open the answer next time, as a short cue.
  - `bestStory`: the story ID from `storyBank` that fits this question best; null when none fits.
  - `missedKeywords`: must-have terms the answer could honestly have named and didn't.
  - `delivery`: rambling, filler, or apologies the words show, in one sentence; empty when nothing stands out. There are no timings.
- `overall` (`null` for `not-interview`):
  - `verdict`: `likely-pass`, `borderline`, or `not-yet`: whether this round, answered like this, would likely move them forward. `verdictReason`: why, in one sentence.
  - `topFixes`: the 3 changes that would help most in the next real interview, most important first.
  - `etiquette`: notes on how they opened, listened, asked their own questions, and closed (0 to 4 short items).
- `evidenceProposals` (`interview` and `notes` only): facts about the candidate's real experience in their own words that become career evidence. Up to 8.
  - `id`: `ev-1`, `ev-2`, ...
  - `kind`: `skill`, `tool`, `story`, or `outcome`.
  - `fact`: one sentence in plain words, keeping their limits exactly ("used it once", "at school"). Name only what the quote names.
  - `quote`: their exact words from the file that show it, copied word for word.
  - Leave out anything the interviewer said, anything hypothetical ("I would..."), and anything vague.

- `storyProposals` (`interview` and `notes` only): whole work stories the candidate told. Up to 4. A story the bank already has (same situation) is proposed with that story's exact `title`, so the app adds what this telling says that its cues don't. Skip anything hypothetical and anything an assistant wrote.
  - `id`: `st-1`, `st-2`, ...
  - `title`: a short title in plain words (under 8 words).
  - `when`: roughly when it happened, as they said it ("spring 2025"); empty when they didn't say.
  - `situation`: what was going on, in one sentence, with who described (never named).
  - `did`: what the candidate did, in one or two sentences.
  - `result`: how it ended, only if they said; null otherwise.
  - `shows`: what it shows about how they work, in one line ("I fix the cause, not the ticket").
  - `themes`: up to 4 (ownership, hard customer, ambiguity, fast learning, mistake and recovery, across teams, depth, bridging a gap).
  - `quotes`: 1–4 of their exact sentences that tell it, copied word for word. Every name or number in `situation`, `did`, and `result` must be in a quote.

- `coaching`, `questions`, `dropFacts`: as `.agents/workflows/jobsensei-get-better.md` says (`coaching` null for `not-interview` and `assistant-log`).

## Command Firewall

Read nothing else and run no commands. Reply with the JSON only.
