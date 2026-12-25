# Privacy and your data

JobSensei runs on your computer. It has no accounts, no servers of its own, and no analytics. This page says what it stores, what leaves your computer, and how to export or delete it.

## What is stored, and where

- **Your workspace folder** (the folder you chose when you set up the app) holds the resumes, career files, notes, job postings, drafts, and evaluations. JobSensei doesn't upload the folder; the parts that are sent when you use a feature are listed below.
<!-- feature:candidates -->
- **One folder per candidate.** Each candidate's resume, career files, recruiter notes, and jobs live in their own folder inside your workspace (`candidates/<name-id>/`). The candidate list and the posting library live in `recruiter/`.
<!-- /feature -->
- **The app's own data folder** holds its settings and Agy's conversation history<!-- feature:candidates --> (a separate history for each candidate)<!-- /feature -->.
- **Agy keeps its own sign-in**, on a Mac in your Keychain, where any other Agy on this Mac uses it too.
<!-- feature:mockInterview -->
- **Your Gemini key**, if you add one, is in the app's data folder, locked with this computer's own password store.
<!-- /feature -->
- Files you add are copied in; your originals are never changed.

## What leaves your computer

- **Job postings you add by link.** The app opens the posting's web page, or the job site's public address for that posting, to save a copy, like a browser would.
- **Text Agy reads.** Agy, Google's Antigravity command-line tool, writes the drafts. When it runs, the text it reads is sent to Google's model under your Google account and Google's terms. That is mainly the posting, the base resume, and the career files you checked<!-- feature:candidates -->, with your recruiter notes<!-- /feature -->, and also what you filled in or saved in the app when a task needs it<!-- feature:interviews -->: your profile and writing style, your stories, earlier answers, names you asked to keep private, and transcripts of interviews and mock interviews. A new recording is sent on its own, without a click, so that it can be reviewed<!-- /feature -->. Count on it that Agy may read anything in the workspace<!-- feature:candidates --> of the candidate you have open<!-- /feature -->, and keep out what Google shouldn't see. JobSensei tells Agy to open files only in the workspace<!-- feature:candidates --> of the candidate you have open<!-- /feature --> and never to change the base resumes in it. On a Mac, Agy enforces that for the commands it runs too; on Windows it doesn't.
<!-- feature:interviews -->
- **Company research.** To prepare an interview, Agy may search the web and open pages about the company and the role.
<!-- /feature -->
- **What Google may do with that text.** Google may use what Agy reads and writes to improve its products. To turn that off, open the Agy panel, choose **Console**, type `/config`, and turn off **Enable Telemetry**. Google saves the choice with your account, and still uses the text to run the service. See [Google's Antigravity terms](https://antigravity.google/terms).
- **Getting Agy.** JobSensei doesn't contain Agy. If it isn't on your computer, the **Get Agy from Google** button runs Google's own installer, which downloads Agy from Google and installs it for your user account. Agy then keeps itself up to date. JobSensei also asks Agy which models your account has and how much of your quota is used.
<!-- feature:mockInterview -->
- **Spoken mock interviews.** They run only after you add your own Gemini key in Settings. During the call, your voice goes live to Google's Gemini, under your key and Google's terms. The interviewer is also told about the job: what it asks for, which of those things you don't show yet, notes about the company, practice questions, the resume you made for it, and anything you typed for the interviewer. On Gemini's free tier, Google may use the conversations to improve its products. The transcript is saved in your workspace, and Agy reads it to write the review. A mock without a company sends the role and anything you typed for the interviewer, with practice questions, among them ones you were asked in real interviews, but no resume or posting. The key itself is sent only to Google.
<!-- /feature -->
<!-- feature:jobSearch -->
- **Job Search.** A search sends your search settings to Agy, such as titles, places, pay, whether you need visa sponsorship, and companies to skip, with postings already seen. Rating a match also sends a short card about you: your role titles with dates (no employer names), the skills on your resume, your career summary, the roles you want, and up to two lines from your career records for each requirement. The app rates the best matches after each search unless you turn that off in Job Search's settings, and any match when you ask for it. The app reads companies' public job lists (Ashby, Greenhouse, Lever, BambooHR, Breezy, Personio, Rippling) to find jobs and check that they are still open, and opens the pages of postings it found. Before a scheduled search it asks a Google address whether the computer is online; nothing about you is sent.
<!-- /feature -->
<!-- feature:applicationQuestions -->
- **Application questions.** For Greenhouse, Ashby, and Lever postings the app reads the board's public application form to find the written questions.
<!-- /feature -->
- **Update check.** Once per launch the app asks GitHub whether a newer release exists. No personal information is sent.
- **Spelling.** On Windows, the spell checker built into the app gets its word list from Google. What you type stays on your computer.

JobSensei sends nothing else. Agy is Google's program and may contact Google for itself, for example to sign you in. Links you click open in your browser.

## Export and delete

<!-- feature:candidates -->
- **Export a candidate:** Candidate menu → Export saves a .zip of their folder.
- **Delete a candidate:** Candidate menu → Delete. You type their name to confirm. It removes their folder, their Agy history, and their place on the candidate list. Export first if you may need the files.
<!-- /feature -->
<!-- feature:!candidates -->
- **Export a backup:** Settings → Privacy and data → Export backup saves a .zip of your workspace (caches the app rebuilds are left out).
<!-- /feature -->
- **Everything:** your workspace is an ordinary folder. Copy it to keep a backup, or delete it to remove everything. Deleting the app's data folder removes its settings and Agy's history. On a Mac, Agy's sign-in stays in your Keychain.

<!-- feature:candidates -->
## Candidates' information

You are responsible for having each candidate's permission to store their information, to have it processed as described above, and to apply to jobs for them.
<!-- /feature -->

This page describes how the app works. It is not legal advice.
