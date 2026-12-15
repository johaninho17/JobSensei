# agy:bench

Compares models on the same draft. Use it after an Agy upgrade or before changing a task's default model (`src/shared/agy-models.ts`).

```
npm run agy:bench -- <model> [<model> …] [--job <demo-job-id>] [--out <dir>] [--dry-run]
```

- Only the fictional demo workspace (`examples/demo-workspace`) is used: one copy per model, one draft each, through the same runner as `redraft` (builder-only Agy home, never the app's). `default` runs the account's default model.
- A quota notice on one model is recorded and the next model still runs (each pool is separate).

Output: one row per model with seconds, thinking and total tokens, and the validator's verdict (status, fit, issues); `bench.json` in `--out` keeps the full results.

Code: `formatBench` in `electron/draft-run.ts`, `scripts/agy-bench.mjs`.
