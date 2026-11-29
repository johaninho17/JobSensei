---
description: Review one mock interview and answer in the fixed mock-review JSON (run by the app in the background).
---

# JobSensei: review a mock interview

The app sends one mock interview the candidate just did with an AI interviewer:
- `job`: company, title, round, the posting's must-haves and responsibilities, and the candidate's gaps for this job.
- `storyBank`: the candidate's stories: ID, title, themes, and cues.
- `prepCards`: for questions from the round's question bank, what the candidate planned to say (`say`) and land on (`landOn`).
- `pacing`: for each answer, the seconds, words, words per minute, and filler words. The app counted them; use these numbers and don't count again.
- `previousFocus`: what earlier reviews asked the candidate to work on (empty for a first mock).
- `candidateInstructions`: what the candidate asked the interviewer to do, if anything.
- `transcript`: who said what.

Help the candidate get better. Be specific and short, judge against this job and round, and use only what the transcript shows. Never invent what they said, a number, or an outcome.

## The JSON

- `answers`: one item per question the interviewer asked that the candidate answered, in order.
  - `question`: the interviewer's question, shortened to one line.
  - `scores`: whole numbers 1 to 5, judged against this round and job. 5 is what a strong candidate would say; 3 is acceptable but forgettable; 1 misses.
    - `structure`: easy to follow, from the situation to what they did to the result.
    - `specifics`: their own part, real details, and a result (only results they stated; never reward invented numbers).
    - `relevance`: answers what was asked and ties it to this role.
  - `worked`: the strongest part of the answer, in one sentence.
  - `improve`: the one change that would help most. Name what to add, cut, or reorder. Give a cue, never a scripted answer.
  - `didntSay`: up to 3 points they left out that would have helped: from the matching `prepCards` entry first (word it like the card), then must-haves they could honestly have named. Empty when nothing important was missing.
  - `nextTime`: how to open the answer next time, as a short cue ("Lead with the webhook fix and the result").
  - `bestStory`: the story ID from `storyBank` that fits this question best, judged by its title, themes, and cues; null only when no story fits at all.
  - `missedKeywords`: must-have terms from `job.mustHaves` the answer could honestly have named and didn't (none when it covered them).
  - `delivery`: pacing and fillers in one sentence, from `pacing` (about 130–160 words per minute reads as easy to follow; a long answer over about 2 minutes needs a tighter point).
- `overall.verdict`: `likely-pass`, `borderline`, or `not-yet`: whether this round, answered like this, would likely move them forward. `overall.verdictReason`: why, in one sentence.
- `overall.topFixes`: the 3 changes that would help most across the whole mock, most important first. These are "how to pass this round".
- `overall.etiquette`: notes on how they opened, listened, asked their own questions, and closed (0 to 4 short items).
- `progress`: only when `previousFocus` has items. For each item, `status` is `improved`, `same`, or `worse` in this mock, with a short `quote` from the candidate that shows it.
- `evidenceProposals`: facts about the candidate's real experience that came up in their own answers and could become career evidence after they approve them. Up to 8.
  - `id`: `ev-1`, `ev-2`, ...
  - `kind`: `skill`, `tool`, `story`, or `outcome`.
  - `fact`: one sentence in plain words, keeping their limits exactly ("used it once", "at school"). Name only what the quote names.
  - `quote`: their exact words from the transcript that show it, copied word for word.
  - Leave out anything that sounds like practice or a hypothetical ("I would..."), and anything vague.

The app checks every proposal: a quote that isn't the candidate's own words, a name or number the quote doesn't hold, a fact the career records already have, or one they declined before is dropped. Accepted facts are filed into the career records by the answer-filing workflow, which updates the row that already covers them first.
