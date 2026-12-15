# posting:check

Re-reads every `jobs/<id>/original_jd.md` with the current reader and prints, per job, what differs from an earlier reading: title, company, location, and the number of requirements and duties. It ends with totals and the jobs where no requirements or no duties were read.

```
npm run posting:check -- [--workspace data] [--save <file>] [--against <file>]
npm run posting:check -- --headings [--limit N]
```

- No flags: compares with each job's saved `.sensei/posting.json` (the reading the app last saved).
- `--save <file>`: also writes this run's readings to `<file>` (refused inside the workspace).
- `--against <file>`: compares with a file written by `--save` instead of the saved records.
- `--headings`: lists the headings the reader doesn't know (section kind `other`), with how many postings use each and how many list items sit under it. New heading words for `electron/fit-scoring.ts` come from this list.

## Before and after a reader change
1. On the base, before editing: `npm run posting:check -- --save <scratchpad>/before.json`.
2. Change the reader and bump `POSTING_PARSER_VERSION`.
3. `npm run posting:check -- --against <scratchpad>/before.json`.
4. For every lowered count, compare the old and new items (a requirement once counted as a duty is a fix; a real item lost is a regression). Every changed row should be one the change meant; any other is a regression to fix before the PR. Put the totals in the PR.

Code: `electron/posting-check.ts` (logic, tested in `tests/posting-check.test.ts`), `scripts/posting-check.mjs` (arguments).
