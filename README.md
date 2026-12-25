# JobSensei

**JobSensei is a free desktop app for people applying for jobs.** You give it your resume and notes about your work. For each job you add, it shows how well you fit, and drafts a tailored resume, a cover letter, and interview preparation for you to check and edit. Your files stay in a folder on your own computer.

![A job in JobSensei: how well the candidate fits, what is still to learn, and the facts from the posting](docs/images/job-overview.png)

![The tailored resume compared with the original, line by line: what was reworded, added, and removed](docs/images/resume-changes.png)

*The person, the employers, and the job in these pictures are made up.*

## Download

Read these two things first:

- **Your computer will warn you once.** JobSensei is not signed with a paid Apple or Microsoft certificate yet, so macOS or Windows stops it the first time. [Open it the first time](#open-it-the-first-time) shows what to do.
- **The drafts are written by Agy, Google's command-line tool.** It isn't in the download. During setup, a **Get Agy from Google** button runs Google's own installer, and you sign in with your Google account. What Agy reads to write a draft is sent to Google; [Privacy](PRIVACY.md) explains this. Without Agy you can still organize jobs, edit documents, and export PDFs.

Then open the newest release and choose the file for your computer under **Assets**:

| Your computer | File to choose |
| --- | --- |
| [**Apple silicon Macs**](https://github.com/johaninho17/JobSensei/releases/latest) (M1 or newer, macOS 13+) | `JobSensei-`*version*`-arm64.dmg` |
| [**Windows**](https://github.com/johaninho17/JobSensei/releases/latest) (10 or 11) | `JobSensei-Setup-`*version*`.exe` |

There is no version for Intel Macs.

### Open it the first time

**Mac**
1. Open the `.dmg` and drag JobSensei to Applications.
2. In Terminal, run this once to remove the download quarantine:

   ```bash
   xattr -cr /Applications/JobSensei.app
   ```
3. Open JobSensei normally. (Without the command: open it once, then System Settings → Privacy & Security → **Open Anyway**.)

**Windows**
1. Run the installer. If Windows shows "Windows protected your PC", click **More info** → **Run anyway**. No command is needed.
2. If the file was blocked as downloaded from the internet (Properties shows an **Unblock** box), tick **Unblock**, or run this in PowerShell first:

   ```powershell
   Unblock-File -Path "$env:USERPROFILE\Downloads\JobSensei*.exe"
   ```

Packaged builds keep the workspace in your Documents folder (`Documents/JobSensei`).

**What Agy can touch:** JobSensei runs Agy with its own settings folder (inside the app's settings), so your own Agy setup is never changed. Agy's file tools may read and write only inside your workspace, and its shell commands can't write anywhere else. The first time you open the Agy panel, sign in once. Maintainers: see `docs/release-signing.md` to sign and notarize releases so these steps go away.

## Why It Exists

I built JobSensei to solve a recurring problem in AI-assisted job searching: a resume is only a narrow summary of someone's experience, while the useful evidence is spread across project notes, older roles, education, and past work. JobSensei makes that broader context selectable, reviewable, and available to structured workflows.

## What It Does

- Organizes career context, resumes, job workspaces, and interview artifacts locally.
- Previews Markdown, text, JSON, PDF, DOCX, images, and other common career files.
- Runs Agy from an embedded terminal with the repository's JobSensei skills available.
- Screens job descriptions before creating an application workspace.
- Finds jobs: reads the open jobs of watched companies straight from their Ashby, Greenhouse, and Lever boards (free), asks Agy to name more companies hiring for your titles, filters by your places and work setups, and ranks matches by fit. Can run on its own once a day.
- Produces reviewable evaluations, tailored resume drafts, and cover letters.
- Supports recruiter, hiring-manager, technical, and technical-challenge preparation.
- Exports reviewed Markdown resumes and cover letters to PDF.
- Keeps candidate data outside the public source tree by default.

## Product Flow

```mermaid
flowchart LR
    A["Local resume and career evidence"] --> B["Selectable context manifest"]
    J["Job description"] --> C["Agy workflow"]
    B --> C
    C --> D["Job evaluation"]
    C --> E["Resume and cover letter drafts"]
    D --> F["Job workspace"]
    E --> F
    F --> G["Interview preparation"]
    F --> H["Reviewed PDF exports"]
```

The base resume protects identity, chronology, and presentation. Selected structured context provides factual career evidence. Agy applies the workflow; deterministic Electron code handles local files, validation, navigation, and export.

## Engineering Highlights

- **Local-first privacy:** candidate data lives under the Git-ignored `data/` directory.
- **Process isolation:** React receives narrow typed APIs through Electron preload instead of direct filesystem access.
- **Evidence-aware workflows:** selected context is represented by a manifest and bounded job-scoped snapshot.
- **Defensive documents:** previews validate workspace paths and safely handle malformed or unsupported files.
- **Recoverable output:** public drafts remain reviewable, and failed exports preserve the last valid PDF.
- **Cross-platform operation:** terminal and filesystem behavior support macOS and Windows.
- **Regression coverage:** synthetic fixtures test application rules without depending on private career data.

## Architecture

| Layer | Responsibility |
| --- | --- |
| React renderer | Workspace navigation, dashboards, document viewing, editing, and terminal presentation |
| Electron preload | Narrow, typed bridge between the interface and local capabilities |
| Electron main | Filesystem safety, workspace state, terminal sessions, document parsing, and PDF export |
| Local workspace | Candidate profile, resumes, career context, jobs, interviews, and hidden runtime state |
| Agy skills | Job screening, grounded drafting, interview preparation, and workflow orchestration |

JobSensei itself does not call a hosted AI provider. Agy is the only AI execution layer in this release.

## Run From Source

You need macOS 13+ or Windows 10/11, Node.js 22+, and npm.

```bash
git clone <your-repository-url>
cd JobSensei
npm install
npm run dev
```

The first launch creates the private workspace automatically:

```text
data/
  profile/
  resumes/
  context/
  jobs/
  debrief/
  .sensei/
```

## Get Started

1. Enter your name and artifact filename prefix on the in-app Get Started screen.
2. Select a Word (.docx), Markdown (.md), or PDF base resume with the native file picker. The Setup page in the sidebar lists what is still needed.
3. Add normalized evidence to `data/context/structured/` and optional source material to `data/context/broad/` using Finder, File Explorer, or the terminal.
4. Return to JobSensei; the workspace watcher refreshes the context view automatically.
5. Confirm that Agy is available, then open the Agy panel (top bar → Agy).

JobSensei creates `data/profile/candidate.json`; users do not need to create it manually. The profile stores identity, source paths, chronology, and writing preferences, while detailed career facts remain in the context files.

See [Workspace Format](docs/workspace-format.md) for the local data contract.
See [Product Flows](PRODUCT_FLOWS.md) for an end-to-end explanation of each workflow, the skills involved, and safe customization practices.

## Try The Fictional Example

[`examples/demo-workspace/`](examples/demo-workspace/) contains a fictional candidate (Alex Morgan), job application, and interview round. To quickly test or record a demo using this fictional workspace, run:

```bash
npm run demo:seed   # Seeds data/ from examples/demo-workspace/
npm run demo:reset  # Cleans data/ and re-seeds fresh demo fixtures
```

Normal onboarding creates a separate private `data/` workspace.

## Application Workflow

Paste a job description or a posting link into the Agy chat or the Jobs page's "Add jobs" box. Each one joins the job queue, and Agy works on one job at a time. The `jobsensei-application-pipeline` skill:

1. Screens the role against the selected career evidence.
2. Creates a job workspace only when the configured rating gate passes.
3. Pins one job-scoped evidence snapshot.
4. Drafts the evaluation, resume content, and cover letter once.
5. Finalizes once and stops with visible review findings.

Review the generated Markdown in JobSensei before exporting a PDF. A failed diagnostic never starts an automatic repair loop.

## Interview Workflow

After a job reaches interview stage, a short Agy prompt such as `Example Labs interview` creates stage-aware research, preparation, and a question bank inside the existing job workspace. Technical challenge practice is created only when explicitly requested. Text mocks, transcripts, and debrief analysis remain available; this release does not include live voice assistance.

## Privacy And Security

- `data/`, `debrief/`, `.sensei/`, `.env`, build output, and local planning files are ignored by Git.
- Candidate documents are processed locally by the Electron application.
- The browser-facing renderer does not receive unrestricted filesystem access.
- Agy runs with the local permissions of the user operating the embedded terminal.
- JobSensei does not connect an email account or bundled model provider.

What the app stores and what leaves your computer: [PRIVACY.md](PRIVACY.md) (also in the app under Settings → Privacy and data). Terms: [TERMS.md](TERMS.md). Before publishing a fork, read the [builder checklist](docs/privacy.md) and [Security](SECURITY.md).

## Development

```bash
npm run typecheck
npm run test
npm run build
```

GitHub Actions runs these checks on both macOS and Windows. Tests use fictional candidates and temporary workspaces rather than private application data.

## Roadmap

- In-app context importing and candidate-profile editing
- More guided first-run evidence setup
- Improved renderer code splitting and startup performance
- Optional integrations evaluated separately from the privacy-focused core

## Known Limitations

- This is a source release, not a signed desktop installer.
- Generated application material needs Agy, from Google, signed in with your own account.
- Context files are currently added through Finder, File Explorer, or the terminal.
- DOCX preview quality depends on the source; older `.doc` files show metadata only.
- Generated material requires human review and cannot guarantee ATS acceptance or employment outcomes.

## License

JobSensei is available under the [MIT License](LICENSE).
