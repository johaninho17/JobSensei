---
name: drive-jobsensei
description: Prove a JobSensei UI change works by driving the built app on the demo workspace and reading what it shows. Use after a renderer or IPC change, before saying a UI fix is done, or to reproduce a UI bug the user described. Not for Agy output quality (use jobsensei-runs) or for the user's own data.
---

# Drive JobSensei

Adapted from the `create-verification-skill` idea in pstack (MIT license). A change is proven when the built app shows it, not when the code looks right.

## Run

```bash
npm run build && npm run drive -- --out <scratch-dir> "<step>" "<step>" ...
```

The app runs on a scratch copy of `examples/demo-workspace` (fictional), never on `data/`. With `JOBSENSEI_EDITION=recruiter` (on both `build` and `drive`), the scratch copy is a recruiter root whose one candidate is the demo workspace. The run first prints the folder the app opened; if that folder is outside the scratch dir, it stops and exits 1. Steps run in order; each prints what it read. The run ends with any console errors and exits 1 when a step fails or the page logged an error.

First setup: `HOME=<scratch-home> npm run drive -- --out <dir> --empty "<step>" …` starts on an empty workspace. Put a fake `agy` in `<scratch-home>/.local/bin`, or none to see a computer without Agy.

The real Agy never starts: without a scratch `HOME` of your own, each run makes one with a stub `agy` (a fake on `PATH` is never reached), and the run stops if the app would start anything else.

An installed release: the workflow `installed-app.yml` (`gh workflow run installed-app.yml -f tag=v0.9.1`) installs it on GitHub's Windows and Mac computers and drives it with `DRIVE_INSTALLED=<program>`, which refuses to run anywhere else because the app then uses its real folders. Its pictures are the run's artifacts.

A step that takes over 60 s (a `wait`: its own time more) fails the run and closes the app; `DRIVE_STEP_MS` changes the limit.

A layout change is judged on full data: `DRIVE_WORKSPACE=<folder>` copies that workspace into scratch instead of the demo (the original is only read, its search schedule is off in the copy). Start with `wait 6000` so it finishes loading, look at every tab of the page with `agy open` and `agy closed`, and keep pictures of a real workspace out of the repository. `theme` reloads the app, so set it first.

The app runs hidden (`scripts/quiet-window.cjs`), so a run never covers the user's screen; screenshots still work. Give any script of your own that starts Electron the same `-r` argument.

| Step | Does |
|---|---|
| `width 1920` | window width |
| `page Jobs` | a page by its name in `src/renderer/places.ts` |
| `add-posting <file>` | Add job → Paste → Read posting; prints the read fields and warnings |
| `queue` | Save and draft with Agy (after `add-posting`) |
| `open-job 1` / `open-job <text>` | open a job from the Jobs list |
| `tab Posting` | a job tab or document (Overview, Interview, Files, Posting, Resume, Cover letter, Evaluation) |
| `click <name>` | a button, link, tab, menu choice or checkbox by its accessible name (`click =Prep`: exactly that name) |
| `fill <label> -> <text>` | replace the text of a field, found by its label |
| `read [selector]` | the page's visible text, or one element's |
| `summary <label>` | open a `<details>` menu (PDFs, File details, …) |
| `key <key>` / `click-at <x> <y>` | press a key; click a point (an empty spot closes menus) |
| `open-menus` | list the open menus and popovers |
| `wait <ms>` | wait for slow work (making a PDF) |
| `window <n>` | work in the nth open window, such as the interview window after Open in window; `window 1` goes back |
| `put <workspace-path> <file>` | copy a fictional fixture into the scratch workspace (before the step that reads it) |
| `remove <workspace-path>` | delete a scratch workspace file, e.g. the base resume, to see the app without it |
| `drop <file>` / `pick <file>` | drop a file on the drop area / answer the next file pickers with it |
| `clear-jobs` | remove every job from the scratch workspace (then `put jobs <folder>` for a fictional set) |
| `drag <card text> -> <status>` | a real mouse drag of a board card; `lift <card text>` holds it, `release` lets go |
| `mark-as <status>` | in select mode, set the status of the selected jobs |
| `spills` | text drawn wider than its board card |
| `overlaps <css>` | words and buttons in that box on top of each other; fails the run |
| `widths` | the width of the page and the Agy panel, and whether the page scrolls sideways |
| `focused` | the element that has the focus, and whether a focus ring shows |
| `theme <light\|dark>`, `agy <open\|closed>` | the theme, the Agy panel |
| `shot <name>` | a screenshot in the out dir |
| `screen <name>` | the whole screen, with system dialogs (GitHub's computers only) |
| `check-pdfs <count>` | the PDFs in the job folders are real and have the candidate's name as text |

Example: `npm run drive -- --out "$SCRATCH/drive" "add-posting $SCRATCH/posting.txt" "queue" "open-job 1" "tab Posting" "read .posting-view" "shot posting"`.

## Use it well

- Drive the exact flow the change touched, then `read` the part that should differ. Quote what it printed as the proof; look at a `shot` for layout.
- Postings you paste are fictional (Northstar Labs style), never the user's.
- Screenshots of every page at set widths: `SHOT_WIDTHS=1480,1920 node scripts/screenshot-pages.mjs <dir> "Overview,Jobs,…"`.
- A step the script lacks goes into `scripts/drive-app.mjs` as a new entry in `steps`, not into a one-off script.
