---
name: jobsensei-application-pipeline
description: Screen a supplied JD once and, when accepted, create a lean JobSensei workspace with an evaluation, tailored resume, and cover letter.
---

# JobSensei Application Pipeline

Use this skill automatically for a pasted JD or direct job-posting URL. The candidate profile at `data/profile/candidate.json` supplies identity, chronology, preferences, and filenames through the generated application context. Never assume a person, employer, school, or resume filename.

## Hard Boundary

For a normal run, read only this skill, the supplied JD, and the job's `.sensei/application_context.json` (once, the whole file). Do not read anything else.

**Commands:** your terminal starts in the workspace. Run every pipeline command exactly as `sensei <command> <args>` (the app puts `sensei` on your PATH). Never `cd`, `pwd`, or `ls` to find the app. Do not open source code, schemas, validators, other skills, raw context, the full snapshot, the base resume, or any existing job. Do not use subagents, scratch scripts, directory exploration, broad search, or prior application artifacts. Never edit `.sensei/` files other than the bundle, and never rename generated files: if a command fails, report its message and stop.

For a URL: run the `jd:fetch` script exactly once with the URL. It prints the clean JD (the app has already removed the application form and page buttons) plus the company, title, and a suggested job ID, and stages it for the snapshot. Never use curl, inline scripts (`node -e`, `python -c`), or a second fetch, except one rerun with `BypassSandbox` when the command says there is no network. If it prints "Stop here", tell the user the page couldn't be read, ask them to paste the job description in the app, and end the run. Never look for the posting another way (other URLs, APIs, web search).

For a JD pasted in the app ("Evaluate the job description I pasted (paste ID <id>…)"): the app saved it under that ID. Run `sensei jd:fetch --staged <id>` once with that exact ID; it prints the JD, company, title, and suggested job ID exactly like a URL fetch. Then follow the URL path. The app sends one job at a time, so finish this one before anything else.

## One-Pass Flow

1. Get the JD: for a URL, run `sensei jd:fetch "<url>"`; for a JD pasted in the app, run `sensei jd:fetch --staged <paste-id>`. If the user pastes a JD straight into this terminal, ask them to paste it in the app's Add jobs box instead and stop (the app cleans it and asks for a missing company). Screen it once.
2. Screen once: stop only for a blocker you can see in the posting (legal, credential, clearance) or a role far outside the candidate's field. The app scores the fit from your `evaluation` and reports it against `fitGate` in the context.
3. Use the `suggestedJobId` from `jd:fetch`. Never run `ls` or create folders, `pdfs/`, or metadata files yourself.
4. Run the snapshot exactly once, then read `jobs/<job-id>/.sensei/application_context.json` once in a single full read:
   `sensei context:snapshot <job-id> --from-fetched` (it creates the job folder and `original_jd.md` from the staged posting). The app already asked the user for a missing company and saved the answer: use the `company` and `suggestedJobId` that `jd:fetch` printed, and never stop to ask. If it printed `"company": "Unnamed client"` (a recruiting agency posted the job, named in `via`), draft anyway; the letter brief says how. If it printed `"company": null`, add `--company "<employer>"` only when the JD names the hiring employer itself (start the job ID with that name in kebab-case); otherwise add `--company "Unnamed client"`. A business unit, team, division, brand line, job site, or recruiting agency is never the company.
5. In one file-writing turn, create only `jobs/<job-id>/.sensei/application_bundle.json` (contract below; the snapshot's `next` line gives the exact path). Keep it short; the finalizer fills in everything unchanged:
   - Leave out every employer with no changed bullet. It is kept exactly as in the base resume.
   - For the current employer, and an earlier one the `Bullets` line in `instructions` opens, follow that line (it says when to rewrite one, the most you may, and whether one may be added): write a rewritten bullet as text and keep each remaining bullet as `{ "baseline": N }` (N = its position in `baselineBullets`, starting at 1), in the order you want.
   - Before writing the resume, list the posting's keywords in `keywords`, as the `Skills` line in `instructions` (owner) says.
   - Skills lines: start from `resumeTemplate.editableSkillCategories` (the base resume's categories) and follow the `Skills` line in `instructions` (owner), with the evidence IDs that show the skills on each line.
   - `evaluation`: one rating per requirement and three short lines (see Evaluation). The app writes the must-have table (only when `requirements` is empty do you add `mustHaves`).
   - Draft the cover letter exactly as `coverLetterBrief` specifies. If the application context has no `coverLetterBrief`, its instructions say why: leave `coverLetter` out of the bundle.
6. Run `sensei application:finalize <job-id>`. Its output starts with `mustFix` (the errors to correct) and `warnings`. If it fails with a message or a `mustFix` `repairHint` starting "Fix the draft and run finalize once more:", correct only what it names in the bundle (or add `--company` as it says) and run finalize one more time. A message that says it "doesn't use up the one correction" isn't counted: do what it says and run finalize again. Any other failure ("Stop: begin a fresh run."), or a second failure, ends the run: report the errors and stop. This is the owner of the retry rule. Report `fitScore`, `fitConfidence`, `gateStatus`, `durationSeconds`, and warnings, then stop. Never inspect code or patch output files.

For an explicit regeneration, the saved JD is the only job-specific input. Existing generated files are stale outputs, not references. Never read them before replacement.

## Drafting Rules

- Candidate facts come only from `evidenceRows`. The JD identifies what to prioritize; it never proves that the candidate performed it.
- Respect every row's employer, timeline, scope, eligibility, `maximumClassification`, and source authority. Every public claim must cite an `eligible` evidence row. Never cite a single `corroboration-required` row alone. A bullet under an employer cites at least one row assigned to that employer; a row with no employer (such as a note) may only be cited beside one. Never invent an evidence ID.
- Follow `resumePlan`, `resumeTemplate`, `footprint`, `denylistRules`, and the local candidate preferences. The finalizer restores protected identity, contact details, chronology, titles, dates, locations, education, and layout.
- Unchanged base-resume bullets are the candidate's own approved claims: copy them word for word. A *rewritten* bullet must trace every claim to `evidenceRows` (the base resume's own lines count as evidence (`base:` rows; the snapshot instructions own this rule)); the baseline wording shows the confidence level to match, not new facts to add.
- Resume summary: only if `resumeTemplate.summary.editable` is true, add `"summary": { "text": ..., "evidenceIds": [...] }` to `resume` in the bundle (at most 3 lines, same truth rules as bullets). Otherwise leave it out; the base resume's own summary, if any, stays verbatim.
- Skills and rewritten bullets, in the current role and in earlier ones, follow the `Skills` and `Bullets` lines of the snapshot `instructions`; keep bullets as long as the base resume's (the instructions give the number). No manual word counting.
- Align bullet emphasis with the core discipline of the target role (e.g., leadership, operations, commercial, technical, or people enablement) based on the candidate's supported background without exaggerating scope or ownership.
- Plain professional language for the candidate's field (`$jobsensei-anti-slop`): an accurate action, a concrete method or tool, and a supported purpose or result.
- A rewritten bullet states work the candidate does regularly, not one instance (owner of this rule). When the evidence is one client, partner, patient, project, or person, make it general ("partners", "clients", "sales leadership") and drop what identifies that one (their industry, country, or a person's title); keep the method and the result. "Mapped a partner's data-residency requirement against the deployment" becomes "Map partner requirements such as data residency against the deployment model". Where the evidence shows the same work across several clients, teams, or projects, say the range ("partners and customers", "across onboarding and support"); with one instance, state the capability, never an invented range. The finalizer flags a rewritten bullet that still names one (`RESUME_SINGLE_INSTANCE`). Cover letters and interview answers may tell the specific story.
- Keep the cover letter candidate-first. `coverLetterBrief` in the application context is the only cover-letter specification (structure, opening, word range, banned phrases); follow it and nothing else.
- Client names, `styleRules`, and evidence IDs in public files follow the `AGENTS.md` core rules.

## Evaluation

Put the evaluation in the bundle's `evaluation` object as data, never as markdown. Rate every item in the context's `requirements` list (the posting's own required items and main responsibilities), one entry each, in order, with `id` set to its ID. The app adds the posting's wording, the weights, the must-have table, and the score; a skipped item counts as a gap.

```json
"evaluation": {
  "requirements": [
    { "id": "req:1", "category": "technical", "classification": "direct", "evidenceId": "context:exact:id", "blocker": false },
    { "id": "req:2", "category": "core", "classification": "adjacent_transferable", "evidenceId": "context:exact:id", "blocker": false },
    { "id": "req:3", "category": "scope", "classification": "gap", "evidenceId": null, "blocker": false }
  ],
  "topStrength": "One plain line, or null.",
  "mainGap": "One plain line, or null.",
  "recommendation": "One plain line, or null."
}
```

- **category:** `core` (the central work), `technical` (skills, methods, systems), `scope` (ownership, seniority, stakeholders), `outcomes`, `domain` (industry or employer platform), or `learning`.
- **classification**, judged against the candidate's evidence rows, never the title or the posting: `direct` (same action, method, scope, and ownership), `strong_transferable` (the same kind of work in a different setting, tool, industry, company size, or title: running discovery and demos with partners at a startup is strong for "run enterprise demos"), `adjacent_transferable` (related work that builds the skill but is a different kind of work: writing the integration guides is adjacent for "run demos"), `unclear`, `gap`. When a row shows the same kind of work, rate it at least `strong_transferable`; deal size and industry differences are what separate strong from direct, not strong from adjacent. A number of years asked is checked by the app against the dated months of matching work, and it lowers the rating when they fall short; rate the work. Rate by the closest evidence row: each requirement lists its closest rows in `evidenceIds` (the app picks them by capability); start there, and when a row shows the same kind of work, rate how close it is and cite it; `gap` only when no row touches the requirement. The app checks each rating against the cited row and the posting's wording.
- **evidenceId:** the row that shows it, or `null`. Never present foundation or coursework as production experience.
- **blocker:** `true` only for a legal, credential, or clearance requirement the candidate cannot meet. Location, work setup, and work authorization are checked by the app against the profile; leave them to it.
- **The three lines:** when you can't support one from the evidence, set it to `null`. Never write filler ("TBD", "N/A"); the user fills an empty line in the app.

If `requirements` is empty, write six entries of your own, one per category, with a short label as `id`, plus `mustHaves` for the posting's hard requirements: `{ "requirement": "...", "status": "met" | "learnable" | "blocker", "evidenceId": "..." | null, "note": "..." | null }`.

## Single Bundle Contract

Write `jobs/<job-id>/.sensei/application_bundle.json` only. Put exact evidence IDs beside each generated claim so the finalizer can derive the legacy draft and evidence map without another model pass. Leave out run, snapshot, and baseline IDs: the app fills them in.

```json
{
  "schemaVersion": 1,
  "evaluation": { "requirements": [ ... ], "topStrength": null, "mainGap": null, "recommendation": null },
  "keywords": [
    { "term": "AP", "status": "backed", "evidenceIds": ["context:exact:id"], "inEvidence": "accounts payable" },
    { "term": "vendor management", "status": "adjacent", "evidenceIds": ["context:exact:id"] },
    { "term": "forklift license", "status": "not_backed", "evidenceIds": [] }
  ],
  "resume": {
    "skillsLines": [
      { "text": "**Engineering:** TypeScript, Node.js, REST APIs", "evidenceIds": ["context:exact:id"] }
    ],
    "employers": [
      {
        "name": "<exact resumeTemplate employer name>",
        "bullets": [
          { "text": "Built an evidence-backed integration.", "evidenceIds": ["context:exact:id"] },
          { "baseline": 2 }
        ]
      }
    ]
  },
  "coverLetter": {
    "date": "<current date>",
    "recipientLines": ["Hiring Manager", "<Company>"],
    "salutation": "Dear Hiring Manager,",
    "bodyParagraphs": [
      {
        "sentences": [
          { "text": "I began my career building software systems.", "evidenceIds": ["context:prior:id"] },
          { "text": "My work later expanded into customer-facing technical delivery.", "evidenceIds": ["context:current:id"] }
        ]
      },
      {
        "sentences": [
          { "text": "Thank you for your consideration.", "evidenceIds": [] }
        ]
      }
    ],
    "closing": "Sincerely,"
  },
  "excludedClaims": [],
  "warnings": []
}
```

Every editable skills line, rewritten bullet, and factual cover-letter sentence needs one or more exact routed evidence IDs: cite the row that names or spells out the line's terms, or for a `reworded` skill the row its sentence comes from. Wording may be reframed, but every tool, product, or organization a line names must appear in its cited rows (skills terms: in any eligible row or the base resume, or `reworded`). Unchanged baseline bullets are written as `{ "baseline": N }` and need no evidence IDs; never retype them or borrow an unrelated ID. Personal motivation, a closing, or a sentence copied word for word from `coverLetterBrief.baseLetter` may use an empty list. At least two letter sentences must cite different routed rows that share no ID (one earlier work, one current), even for a stretch role; sentences kept from the base letter don't count toward the two. The app draws the career arc from them. Do not include protected resume fields in the bundle.

## Time Budget

Use at most 5 operations: `jd:fetch` (URL or `--staged <paste-id>`), the snapshot, one context read, one bundle write, and the finalize (plus the one retry step 6 allows). Never list directories, read files for context, or create scaffolding. Target: under 60 seconds end to end. A warning is a completed run, not permission to investigate or repair.
