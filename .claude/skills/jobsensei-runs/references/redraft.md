# redraft

Drafts named jobs again and shows each redraft beside what was sent. Use it to prove a change to Agy's skills, AGENTS.md, or the evidence snapshot on real jobs, after the user names them and agrees (each run spends Agy quota).

```
npm run redraft -- <job-id> [<job-id> …] [--workspace data] [--model <id>] [--out <dir>] [--dry-run]
```

- Each job runs on a copy of the workspace in `--out` (default: a new temp folder) that holds only that job, trimmed to its posting and identity, with this checkout's `AGENTS.md` and `.agents` synced in. The user's job folders are never written, so nothing is backed up or restored.
- Agy runs headless (`agy -p "Draft the application for … (job: <id>)"`, the app's own Draft prompt) with a builder-only Agy home, `~/.jobsensei-builder/agy-home` by default (`--builder-home`). The app's Agy home is never touched.
- First use: if the run says Agy isn't signed in, sign in once with the command it prints.
- It stops at the first quota notice.
- A run that ends without a validation report prints Agy's reply (`Agy: …`): it says why it stopped.
- `--dry-run` prepares the copies and runs nothing.

Output per job: the validator's verdict on the sent and the redrafted application (status, fit, gate, ATS, settings score, issue count) and how much of the resume and letter wording changed. The copies stay in `--out` for reading; `redraft.json` holds every result.

Code: `electron/draft-run.ts` (tested in `tests/draft-run.test.ts`), `scripts/redraft.mjs`.
