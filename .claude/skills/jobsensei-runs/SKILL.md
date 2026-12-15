---
name: jobsensei-runs
description: Builder tools that prove a JobSensei change on saved data instead of by claim. Use before and after changing how postings are read (titles, companies, requirement or duty headings, parser version), and whenever a change needs a before-and-after across many saved jobs.
---

# Builder runs

Builder tools are repo scripts with a fixed output, so a change is proven by a run, not by reading a few jobs by hand. None of them is given to Agy (`scripts/write-pipeline-scripts.mjs` lists only `node dist-electron/electron/*.js` commands).

| Tool | Use when | Details |
|---|---|---|
| `npm run posting:check` | Any change to the posting reader (`electron/posting-record.ts`, `electron/fit-scoring.ts` headings, `electron/job-description.ts`, `src/shared/posting-fields.ts`) | `references/posting-check.md` |
| `npm run redraft -- <ids>` | Proving a change to Agy's skills, AGENTS.md, or the snapshot on real jobs the user named | `references/redraft.md` |
| `npm run agy:bench -- <models>` | An Agy upgrade, or choosing a task's default model | `references/agy-bench.md` |

## Rules
- Read-only on the user's `data/`: the tools never write inside the workspace. Keep saved files in the scratchpad.
- `redraft` and `agy:bench` spend Agy quota: run them only on jobs the user named, after they agree.
- Take the "before" reading on the branch's base before changing the reader; the app rebuilds every saved record once the parser version goes up.
- Report the few lines that prove the change (changed jobs, counts), never the whole output.
