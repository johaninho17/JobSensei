# JobSensei Story Bank

## Description

Edit the candidate's personal story bank at `profile/story_bank.md` (workspace-relative; your terminal starts in the workspace): the true work stories that every interview round and written answer picks from. New stories come from interviews through the in-app review (Interviews → What you've learned), which is their one owner and adds them with the next ID. Use this workflow when the user asks to edit or merge existing stories, or to start a bank when they have none.

## Steps

1. Read `profile/candidate.json`, the selected structured context (including `context/structured/interview-stories.md` when it exists), and `profile/get_better.json` if present (its `keepDoing` phrases are the candidate's own words). Do not read job folders or transcripts.
2. When starting a bank, choose stories from different experiences that together cover these themes: ownership, a hard customer or stakeholder, ambiguity, fast learning, a mistake and recovery, working across teams, technical or functional depth, and bridging a skill gap. Each story covers 2–3 themes; no theme should rest on a single story.
3. Write each story exactly in this format (the app parses it):

```markdown
## S1 · <short title>
- Themes: <theme>, <theme>
- Evidence: <evidence ID>, <evidence ID>
- Cues: <what happened, with who and roughly when> · <what the candidate did> · <what the candidate did> · <how it ended>   (the first cue under 15 words, the others under 10: interview cards reuse them as Say points)
- Shows: <what it shows about how the candidate works, in one line>
- Framing limit: <how strongly it can be told: what the candidate owned, what they did not, scale>
```

A `- When: <roughly when>` line after the title is optional; the app writes it for stories from interviews.

4. Cues tell the story in order: the first cue says what the experience was, with who (described, not named) and roughly when ("spring 2026, a research client wanted…"); the middle cues say what the candidate did; the last cue says how it ended. Use the times of the evidence rows (timing rule in the career-evidence skill). A reader must know which experience it is from the first cue alone.
5. Every story needs at least one real evidence ID. Never invent a detail, metric, client, or outcome; keep the candidate's own qualifiers in the framing limit. Write cues in the candidate's own words (the `keepDoing` phrases in `get_better.json`), never full sentences.
6. Keep the user's edits: change or merge stories only where the user asked, and never renumber existing IDs (a merged story keeps the lower ID; the other is removed).
7. Show the user the list of story titles and stop.

## Command Firewall

No scripts or commands. Read files and write `profile/story_bank.md` only.
