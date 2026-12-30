# JobSensei

**JobSensei is a free desktop app for people applying for jobs, in any field.** You give it your resume and notes about your work. For each job you add, it shows a score for how well your experience matches, and drafts a tailored resume, a cover letter, and interview preparation for you to check and edit. Your files stay in a folder on your own computer.

![A job in JobSensei: how well the candidate fits, what is still to learn, and the facts from the posting](docs/images/job-overview.png)

![The tailored resume compared with the original, line by line: what was reworded, added, and removed](docs/images/resume-changes.png)

*The person, the employers, and the job in these pictures are made up.*

## Download

Read these three things first:

- **Your computer will warn you once.** Apple and Microsoft charge app makers for a certificate, and JobSensei doesn't have one yet, so macOS or Windows stops it the first time. [Open it the first time](#open-it-the-first-time) shows what to click.
- **The drafts are written by Agy, an AI helper from Google.** It isn't in the download. During setup, the **Get Agy from Google** button installs it, and you sign in with your Google account. How much you can draft in a day depends on Google's limits for that account. Without Agy you can still organize jobs, edit documents, and make PDFs.
- **What Agy reads to write a draft is sent to Google.** Google may use it to improve its products unless you turn that off; [Privacy](PRIVACY.md) shows how.

Then open the newest release, scroll down to the list of files called **Assets**, and click the one for your computer. You need only that one file:

| Your computer | File to choose |
| --- | --- |
| [**Apple silicon Macs**](https://github.com/johaninho17/JobSensei/releases/latest) (Apple menu → About This Mac shows "Chip: Apple M…", macOS 13 or newer) | `JobSensei-`*version*`-arm64.dmg` |
| [**Windows**](https://github.com/johaninho17/JobSensei/releases/latest) (10 or 11) | `JobSensei-Setup-`*version*`.exe` |

There is no version for Intel Macs.

### Open it the first time

**Mac**
1. Open the downloaded file and drag JobSensei to Applications.
2. Open JobSensei. macOS shows a window that says "JobSensei" Not Opened. Click **Done**, not Move to Trash.
3. Go to System Settings → Privacy & Security, scroll down, and click **Open Anyway**.
4. Only if that button isn't there, or macOS says the app is damaged, open the Terminal app, paste this line, press Return, and open JobSensei again. It removes the mark that macOS puts on downloaded apps, for this app only:

   ```bash
   xattr -cr /Applications/JobSensei.app
   ```

**Windows**
1. Run the installer. If a blue window says "Windows protected your PC", click **More info**, then **Run anyway**. That button shows up only after **More info**.
2. If Windows blocks the file, right-click it → Properties, tick **Unblock**, and run it again.

## Get started

The first time you open it, the app walks you through three steps: your resume (Word or PDF), Agy, and your first job. Then:

1. On the **Profile** page, add what your resume leaves out: project notes, reviews, older roles. The more it can read, the more it can back up.
2. Add a job: paste its link or its text.
3. JobSensei scores how well your experience matches, and Agy drafts a resume and a cover letter from your own records. The app checks the drafts and marks what to look at.
4. Read and edit them, then make the PDFs. Nothing is sent for you: you apply yourself.
5. When you're invited to an interview, prepare for that round on the job's **Interview** tab.

Please read every draft before you send it. An AI wrote it, and JobSensei can't promise an interview or an offer.

## What else it does

- **Job Search** looks through companies' public job lists for your titles and places, and ranks what it finds by score. It can run on its own.
- **Jobs** keeps track of what you applied to and what came back.
- **Mock interviews** out loud, with your own free Gemini key from Google, and a review afterwards.
- **Application questions** get a draft answer from your own records.

[Product Flows](PRODUCT_FLOWS.md) explains each part step by step.

## Your data

Your files stay in a folder on your computer (`Documents/JobSensei`). JobSensei has no account and no server. Two things send text or voice to Google: Agy, with what it reads, and spoken mock interviews. [Privacy](PRIVACY.md) lists everything that leaves your computer; the app shows the same page under Settings → Privacy and data. Terms: [TERMS.md](TERMS.md).

## For developers

JobSensei is an Electron app with a React interface. You need Node.js 22+ and macOS 13+ or Windows 10/11.

```bash
git clone https://github.com/johaninho17/JobSensei.git
cd JobSensei
npm install
npm run dev
```

`npm run typecheck`, `npm test`, and `npm run build` check a change; GitHub Actions runs them on macOS and Windows. Tests use made-up candidates only.

To try it with a made-up person, `npm run demo:seed` copies [`examples/demo-workspace/`](examples/demo-workspace/) into an empty `data/`, the private folder that Git ignores. `npm run demo:reset` first moves what is there to `data-backups/`. Neither deletes a file.

- [Workspace format](docs/workspace-format.md): the files the app reads and writes
- [Security](SECURITY.md), and the [checklist](docs/privacy.md) to read before you publish a fork
- [Release signing](docs/release-signing.md)

## License

JobSensei is available under the [MIT License](LICENSE).
