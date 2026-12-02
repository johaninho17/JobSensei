# Debrief mode

Each recording already gets its own review from the app (answer scores, what worked, delivery, stories to add). This
mode covers the round, and only what those reviews don't.

1. Link raw sources under `data/debrief/` (files named `<company>-<stage>…`). Never copy, edit, or move them.
2. Write `<round>/debrief_analysis.json`:
   - `schemaVersion`: 1
   - `sources`: the recordings, as `debrief/<file>`
   - `questionsAsked`: `{ "question", "followUps": [], "inPrep": true|false }` in the order asked; `inPrep` is false when the round's question bank didn't cover it
   - `interviewerSignals`: what they said or showed, never a pass/fail guess (at most 6)
   - `nextSteps`: next steps as they said them, or `null`
   - `reportedRounds`: later rounds they named, `{ "label", "interviewer", "format" }` (`null` when not said)
   - `nextRoundChanges`: what to do differently next round (at most 5)
   A field the recordings don't support stays `null` or empty. Never write filler such as "TBD" or "N/A", and never ask.
3. Run `sensei interview:check <job-id> <round-id> --debrief` once. It checks the file, marks the round debriefed, and adds the reported rounds to the job's known process. Fix only what it reports.
4. Update only the matching role-memory record per `interview-memory-contract.md`.
