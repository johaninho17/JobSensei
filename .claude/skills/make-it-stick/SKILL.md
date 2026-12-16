---
name: make-it-stick
description: Turn the user's corrections into fixes that cannot come undone. Use at the end of a session that had corrections, when the user says a fixed behavior came back ("this again", "we decided this"), or when asked to lock a decision so it stays. Proposes edits and waits; does not change files until the user says go.
---

# Make it stick

Adapted from the `correct` and `reflect` skills in pstack (MIT license). A correction said once in chat fixes one output; this skill fixes the cause so the same correction is never needed again.

## 1. List the corrections

Read back through the session (and the user's message, if they named a regression). Write each correction as one line: what was wrong, what the user wanted, where it showed. Group repeats: the same correction twice, or the same rule broken in two places, is one item with a count. A correction that came back after an earlier fix goes first; the ledger (`dev-notes/decisions.md`) says when it was decided.

## 2. Fix each at the highest level that holds

For each item, pick the first level that can stop it, in this order:

1. **Structure**: make the wrong thing impossible. One owner for the rule (CLAUDE.md rule 4), a single function every caller uses, data that has no field for the wrong value.
2. **Types**: a schema or type that rejects the wrong shape (`src/shared/schemas.ts`, zod at the boundary).
3. **A test**: a check that fails when the behavior returns (a brief field, a banned phrase, a validator rule, a source check that the one owner is used). Every decision that can be checked deterministically gets one.
4. **Written rule, last**: a line in the owning skill, `AGENTS.md` or the ledger, only when nothing above can hold it. For Agy behavior, follow `edit-agy-skill`.

Name the file and the line that owns the fix. If a copy of the old rule lives elsewhere, the fix deletes it or points it to the owner.

## 3. Prove the check catches the real mistake

Run the new check against the actual past mistake, not an invented one: revert the fix in a scratch copy, feed the old output or the old code, and show the check fails; then show it passes with the fix. For a reader or pipeline change, use `posting:check --save/--against` or `redraft` (`jobsensei-runs`). A check that never failed on the real case proves nothing.

## 4. Propose, then wait

Report a short table: correction, count, level, owner file, the check, and its fail-then-pass proof. Then stop. Make the edits only after the user says go, and add or update the ledger row (then `python3 dev-notes/ledger-index.py`).

Career facts the user corrected go in the ledger's "chat corrections" list for `data/context/`, never into tracked files.
