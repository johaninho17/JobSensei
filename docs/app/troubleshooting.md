# Troubleshooting

## Agy is waiting and nothing happens

Agy shows its own screens (sign-in, colour scheme, terms, "allow access to this file?") only in **Console**. The panel switches there by itself when Agy is waiting; answer the screen, then go back to Chat. Queued jobs wait until Agy is ready.

## The Agy panel stays empty or says Agy didn't start

The panel says why in red. Use **Restart** in the Agy panel. If it keeps failing, send the app's log: <!-- feature:!candidates -->`JobSensei/logs/main.log`<!-- /feature --><!-- feature:candidates -->`JobSensei Recruiter Edition/logs/main.log`<!-- /feature --> in your app data folder (Mac: `~/Library/Application Support/`; Windows: `%APPDATA%\`).

## "Not signed in" or a sign-in loop

Open the Agy panel and follow the sign-in in Console. If it keeps asking, close the app, open it again, and sign in once more.

## Quota used up

Each task has a fallback model in the other quota pool (Gemini, or Claude and GPT), and the app moves to it when a pool runs low. If a pool runs out in the middle of a queued draft, the app sends that job once more on the fallback. When both are spent, Agy stops until a pool resets; Agy → Actions → Usage shows when. Jobs stay in the queue and continue afterwards.

Without a Google AI Pro subscription, Antigravity offers only Gemini 4 Hydrogen, with a quota that resets weekly. The app sees this and runs every task on Hydrogen (High for drafts, interview prep, and answers). There is no second pool to move to, so when Hydrogen's quota is spent, drafts wait for the weekly reset.

## A draft says something that isn't true, or misses something real

<!-- feature:!candidates -->
Drafts only use your work records. Add or fix the record (Career context), then run the job again from its ⋯ menu. Editing the draft by hand fixes only that one job.
<!-- /feature -->
<!-- feature:candidates -->
Drafts only use the candidate's files and your notes. Add a line to their notes or fix the file (Profile → Notes or Files), then run the job again from its ⋯ menu. Editing the draft by hand fixes only that one job. A rule for every job (wording, things never to write) goes in Instructions for Agy instead (Settings, or Profile → Settings for one candidate).
<!-- /feature -->

## A posting can't be read

<!-- feature:!candidates -->
Some sites block reading. Paste the posting text into Add jobs instead of the link.
<!-- /feature -->

## The app asks which company a job is at

The posting doesn't name the employer: a job site's page, or a recruiting agency hiring "on behalf of our client". Type the company if you know it. If you don't, choose **Don't know: unnamed client**: the letter then speaks to the role and the kind of company the posting describes, and never names the agency or guesses the employer.
<!-- feature:candidates -->
Some sites block reading. Paste the posting text on Postings (or in the candidate's Jobs) instead of the link.

## A candidate isn't suggested for a posting

Postings marks why: no base resume yet, the company is on their skip list or is their current employer, they already have this job, or the posting is outside their brief (roles, places, pay floor, sponsorship). You can still tick them.

## A cover letter wasn't written

Letters are off unless you turn them on (Settings, or Profile → Settings for one candidate), and they also need a career story, a writing voice, and two or more files besides the resume. The candidate's Overview says what's missing.
<!-- /feature -->

## The base resume isn't accepted

Use Word (.docx), Markdown (.md), or a PDF with selectable text. A scanned PDF has no text to read: export the resume as a PDF again from Word or Google Docs, or use the Word file. Setup lists what JobSensei read so you can check it.
<!-- feature:interviews -->

## Interview prep tells old facts

Prep uses your current records. If you just changed them, prepare the round again.
<!-- /feature -->
<!-- feature:jobSearch -->

## The scheduled search didn't run

Check Search settings → Schedule is on. A search the computer slept through runs when you open the app or it wakes.
<!-- /feature -->
