---
name: jobsensei-quality-gate
description: Verify JobSensei changes before completion or release. Use after implementing features, AI behavior, UI, persistence, document processing, migrations, or bug fixes; also use for test planning, regression review, truthfulness audits, accessibility checks, visual QA, and agent evaluation.
---

# JobSensei Quality Gate

Apply risk-based verification across code, local data, AI behavior, and the visible user experience.

## Build the verification matrix

1. Load `jobsensei-architecture` and check the rows of `dev-notes/decisions.md` that touch the change (find them in its index).
2. Inspect the actual diff and identify affected surfaces.
3. Map each material risk to evidence that would catch it.
4. Run the smallest decisive checks first, then broader regression checks.
5. Never hide failures or substitute unrelated passing tests.

Read [references/verification-matrix.md](references/verification-matrix.md) to select required checks.

## Separate deterministic and model quality

Use automated tests for:

- Types and schemas
- Pure transformations
- Tool contracts
- API or IPC boundaries
- Persistence and migrations
- Security invariants

Use evaluation cases for:

- Career-claim grounding
- Job-match relevance
- Resume integrity
- Interview follow-up quality
- Adherence to recorded decisions (ledger)
- Refusal to invent evidence

Do not assert exact wording from model output. Evaluate structured properties and rubric-based behavior.

## Verify the real experience

- Run changed user flows through the actual UI with `npm run drive` (`drive-jobsensei`).
- Inspect loading, running, error, partial, and stale states.
- Check keyboard navigation and accessible labels.
- Inspect long job titles, long reports, and narrow windows.
- Confirm restart persistence for saved artifacts.
- Confirm failed generation does not destroy the last valid result.

## Check the blast radius before a merge

1. List what outside the diff uses the changed code: `grep -rn` each changed export, CSS class, IPC channel, schema field and setting key across `src/`, `electron/`, `scripts/`, `tests/` and `.agents/`.
2. For each caller the diff does not touch, name the one check that proves it still works (a test that covers it, `posting:check`, a `redraft`, or driving the built app) and run it.
3. A caller with no check gets one, or goes in the report as a residual risk.

## Report honestly

List commands and evaluations run, results, skipped checks with reasons, and residual risks. Do not mark the task complete when a required verification step cannot run.
