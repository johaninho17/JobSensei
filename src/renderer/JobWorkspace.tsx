import { jobLabel } from "../shared/job-company";
import { resumeFile } from "../shared/call-sheet";
import { useEffect, useMemo, useRef, useState } from "react";
import { formatElapsed } from "../shared/duration";
import { leaveEdits, useUnsavedEdits, whenSaved } from "./unsaved";
import { CompanyMark, DetailColumns, Panel, PropertyList } from "./Templates";
import { jobSettingsScore, settingsScoreLabel } from "../shared/agy-behavior";
import { DEFAULT_PDF_TEXT_SIZE, INTERVIEW_ROUNDS, OUTCOME_RESULTS, TRACKER_STATUSES, type InterviewEvent, type InterviewRoundKind, type JobOutcome, type JobTrackerUpdate, type TrackerStatus, type ApplicationStatus, type ApplicationValidationReport, type FilePreview, type FileTreeNode, type InterviewOverview, type JobFolderSummary, type PdfTextSize, type QuestionsState, type ApplicationQuestion, type QuestionAnswer } from "../shared/schemas";
import { factExample, factLabel, isBlankFact } from "../shared/profile-answers";
import { EditableLine, useFieldEdits } from "./EditableLine";
import { overrideLabel } from "../shared/job-overrides";
import { locationLine } from "../shared/posting-fields";
import { PostingSections, usePostingReading } from "./PostingReading";
import { PAY_SYMBOLS, normalPayText } from "../shared/pay";
import { notSentYet, TRACKER_LABELS, effectiveAppliedAt, effectiveStatus, draftedLabel, isArchived, readyToSend } from "../shared/tracker";
import { DRAFT_ACTION_ID, type JobAction } from "./job-actions";
import type { QueuePlace } from "../shared/job-queue";
import { markdownHtml } from "./markdown";
import { postingReading } from "../shared/posting-reading";
import { InterviewView, RoundLine, openRoundView } from "./InterviewView";
import { findingWords } from "../shared/check-wording";
import { RECORDED_LABELS, dayWords, interviewSteps, interviewsOpen, openingStep, roundAction, stepWhen } from "../shared/interview-progress";
import { useNarrowPage } from "./shell-layout";
import { SubTabPanel, SubTabs } from "./SubTabs";
import { DropArea } from "./DropArea";
import { readSession, useTypedDraft, useUiState, writeSession } from "./ui-state";
import { ReviewPanel } from "./Review";
import type { BulletChange, ResumeChanges } from "../shared/resume-changes";
import { TagEditor } from "./JobOrganize";
import { type JobWorkspaceTab, FitBadge, checkCountLabel, TrackerPill, displayJobName, jobCompany, fileNodes, findNode, formatJobDate, formatRelativeDate, knownFact, messageOf, openAgyBehavior, plural, toast } from "./app-shared";
import { askAbout, lineShown, useAgyLine, useDocumentOnScreen, useJobLines } from "./agy-line";
import type { LineChoice } from "./line-card";
import { ASK_AGY, notesOf, openFindings } from "./line-marks";
import { documentText, linesOf } from "../shared/job-lines";
import { theirWords } from "../shared/whose";
import { Field } from "./Field";
import { Problem } from "./States";
import { ToolNotes, useToolNotes } from "./ToolNotes";
import { DocumentView, FinishedPage, PdfTextSizeSelect, documentsChanged, pdfsCreated, usePdfFreshness, type DocumentNotes } from "./Documents";
import { jobSteps, mainAction, type JobStep, type PdfState } from "./job-main-action";
import { documentNotes, findingDocument, type NoteDocument } from "../shared/line-notes";
import { askConfirm } from "./confirm";
import { mayMakePdfs } from "./pdf-question";
import { CATEGORY_LABELS, CLASSIFICATION_LABELS, type EvaluationView } from "../shared/evaluation";
import { answerSections } from "../shared/answer-bank";
import { localDay } from "../shared/dates";

function TrackerPanel({ job, onUpdate }: { job: JobFolderSummary; onUpdate: (update: JobTrackerUpdate) => Promise<void> }) {
  const tracker = job.tracker;
  // Unsaved notes stay for the session (#452); the key holds the saved text, so a save elsewhere starts over from it.
  const [notes, setNotes] = useUiState(`job:${job.id}:notes:${tracker?.notes ?? ""}`, tracker?.notes ?? "");
  const history = [...(tracker?.history ?? [])].reverse().slice(0, 4);
  // One summary line that opens to edit (#223): the form is there when you need it, not always on screen.
  const applied = effectiveAppliedAt(job);
  const tagCount = tracker?.tags.length ?? 0;
  const summary = [applied ? `Applied ${formatJobDate(applied)}` : "No applied date", tagCount ? plural(tagCount, "tag") : null, tracker?.notes?.trim() ? "Notes" : null].filter(Boolean).join(" · ");
  return <section className="panel tracker-panel">
    <details className="tracker-fold">
      <summary><h2>Tracking</h2><span className="muted">{summary}</span></summary>
      <div className="tracker-dates">
        <label><span>Applied</span><input type="date" value={effectiveAppliedAt(job) ?? ""} onChange={(event) => void onUpdate({ appliedAt: event.target.value || null })} /></label>
      </div>
      <TagEditor tags={tracker?.tags ?? []} suggestions={[]} onChange={(tags) => void onUpdate({ tags })} />
      <label className="tracker-notes"><span>Notes</span><textarea rows={1} value={notes} placeholder="Recruiter name, referral, what they said…" onChange={(event) => setNotes(event.target.value)} onBlur={() => { if (notes !== (tracker?.notes ?? "")) void onUpdate({ notes }); }} /></label>
    </details>
    {history.length > 0 && <details className="must-group"><summary>History ({tracker?.history.length ?? history.length})</summary><ol className="tracker-history" aria-label="Status history">{history.map((event) => <li key={event.at}><TrackerPill status={event.status} /><span className="muted">{new Date(event.at).toLocaleDateString(undefined, { month: "short", day: "numeric" })}</span></li>)}</ol></details>}
  </section>;
}

export function JobWorkspaceDashboard({ draftProblem = null, evaluationRequest, onOpenJobs, onAskAgy, job, status, applicationLoading, overview: loadedOverview, interviewLoading: overviewLoading, jobTree, jobActions, queuePlace = null, onStatus, onSelect, activeTab, activeRoundId, onNavigate, onInsertPrompt, onUpdateTracker, onJobChanged, onJobRenamed, findConversation, onOpenConversation }: { /** The last conversation with Agy about this job, if there is one (#801). */ findConversation?: () => Promise<string | null>; onOpenConversation?: (id: string) => void; /** Why a draft asked for on this page did not start. */ draftProblem?: string | null; evaluationRequest?: { jobId: string; at: number } | null; onOpenJobs?: () => void; /** Opens the Agy panel on the line it was asked about. */ onAskAgy?: () => void; job: JobFolderSummary; status: ApplicationStatus | null; applicationLoading: boolean; overview: InterviewOverview | null; interviewLoading: boolean; jobTree: FileTreeNode[]; jobActions: JobAction[]; /** Where the job is in Agy's line, if it is in it (#595). */ queuePlace?: QueuePlace | null; onStatus: (status: ApplicationStatus) => void; onSelect: (path: string, anchor?: string) => void; activeTab: JobWorkspaceTab; activeRoundId?: string; onNavigate: (jobId: string, tab: JobWorkspaceTab, roundId?: string) => void; onInsertPrompt: (action: Pick<JobAction, "prompt" | "label">) => void; onUpdateTracker: (update: JobTrackerUpdate) => Promise<void>; onJobChanged: (job: JobFolderSummary) => void; onJobRenamed?: (oldId: string, job: JobFolderSummary) => void }) {
  const [lastConversation, setLastConversation] = useState<{ jobId: string; id: string } | null>(null);
  const lookForConversation = () => { void findConversation?.().then((id) => setLastConversation(id ? { jobId: job.id, id } : null), () => undefined); };
  const pageRef = useRef<HTMLElement>(null);
  const narrowPage = useNarrowPage(pageRef);
  // Opening a job, from a row that is gone now or from the job before it, puts the focus on its name (#792).
  const titleRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => { if (window.document.activeElement === window.document.body) titleRef.current?.focus({ preventScroll: true }); }, [job.id]);
  const [editingDetails, setEditingDetails] = useState(false);
  const [renameError, setRenameError] = useState<string | null>(null);
  const trackerStatus = effectiveStatus(job);
  const files = useMemo(() => {
    const root = findNode(jobTree, `jobs/${job.id}`);
    return root ? fileNodes([root]).filter((node) => !node.relativePath.includes("/.sensei/")) : [];
  }, [jobTree, job.id]);
  const applicationFiles = files.filter((file) => /evaluation|resume|cover_letter|original_jd/i.test(file.name));
  const resumeMarkdown = resumeFile(files);
  const coverLetterMarkdown = files.find((file) => file.name.toLowerCase() === "cover_letter.md");
  // Recruiter plan R7: why this run wrote no letter (src/shared/cover-letter-policy.ts), from the validation report.
  const letterSkipped = status?.validation?.coverLetterSkipped ?? null;
  const evaluation = files.find((file) => file.name.toLowerCase() === "evaluation.md");
  const jobDescription = files.find((file) => /^original_jd\./i.test(file.name));
  // The rounds stay on screen while they are read again after a change, so a page doesn't blink or lose the focus.
  const [kept, setKept] = useState<{ jobId: string; overview: InterviewOverview | null } | null>(null);
  const read = loadedOverview?.jobId === job.id ? loadedOverview : null;
  useEffect(() => { if (!overviewLoading) setKept({ jobId: job.id, overview: read }); }, [overviewLoading, read, job.id]);
  const overview = kept?.jobId === job.id ? kept.overview : read;
  const interviewLoading = overviewLoading && !overview;
  const rounds = overview?.rounds ?? [];
  const steps = useMemo(() => interviewSteps(overview, job.tracker?.interviews ?? [], interviewsOpen(job), isArchived(job)), [overview, job]);
  // The line at the top shows the job's rounds, not the application's steps (#587): always while interviewing, once the
  // application is sent if there is a round or a recorded interview (#590), and on the Interview tab of any job, where it is how you change rounds.
  const showRounds = FEATURES.interviews && (trackerStatus === "interviewing" || trackerStatus === "offer" ? interviewLoading || steps.length > 0 : steps.length > 0 && (trackerStatus === "applied" || activeTab === "interview"));
  const openStep = activeTab === "interview" ? openingStep(steps, activeRoundId, overview?.currentRoundId) : null;
  /** The round page puts its one main button on the title line, in place of the job's next step. */
  const [actionSlot, setActionSlot] = useState<HTMLElement | null>(null);
  const [next] = jobActions;
  const redraft = jobActions.find((action) => action.id === DRAFT_ACTION_ID);
  // After a run: the most important warnings from the last check, errors first.
  // A job with no drafts has nothing to check, and a rejected, withdrawn or archived one is over: neither shows check
  // counts (U207). The checks page still lists the findings of a closed job that has drafts.
  const allIssues = job.hasApplicationMaterials && !isArchived(job) ? status?.validation?.issues ?? [] : [];
  // The resume and letter line by line: what each line still needs, and what can be done about it (T12).
  const { lines, put: putLines } = useJobLines(job.hasApplicationMaterials ? job.id : null, status);
  const issues = useMemo(() => openFindings(allIssues, lines), [status, job, lines]);
  const errorCount = issues.filter((issue) => issue.severity === "error").length;
  // Counts say what is left before sending, so they go once the application is sent (U208).
  const ready = readyToSend(job);
  const issuesOf = (document: NoteDocument | null) => issues.filter((issue) => findingDocument(issue) === document);
  const showNotes = job.hasApplicationMaterials && (ready || trackerStatus === "applied");
  const resumeNotes = useMemo(() => showNotes ? notesOf(issues, "resume", lines?.resume ?? null, !ready) : [], [issues, lines, showNotes, ready]);
  const letterNotes = useMemo(() => showNotes ? notesOf(issues, "letter", lines?.letter ?? null, !ready) : [], [issues, lines, showNotes, ready]);
  /** A button under a line of the resume or letter. Each change to the words has its Undo. */
  async function lineAction(document: NoteDocument, value: string) {
    const [action, ...rest] = value.split(" ");
    const target = rest.join(" ");
    const line = linesOf(lines?.[document] ?? null).find((candidate) => candidate.id === target);
    if (action === ASK_AGY) { if (line) { askAbout({ jobId: job.id, document, line: line.text }); onAskAgy?.(); } return; }
    const choice = action as LineChoice;
    // The document is read again from disk after the change.
    if (action !== "keep" && action !== "part" && !(await leaveEdits())) return;
    const reread = () => { setDocVersion((version) => version + 1); documentsChanged(); void window.sensei.jobs.getApplicationStatus(job.id).then(onStatus).catch(() => undefined); };
    try {
      if (action === "part") { putLines(await window.sensei.jobs.keepPart(job.id, document, target)); reread(); return; }
      if (!line) return;
      const next = await window.sensei.jobs.lineChoice(job.id, { document, id: line.id, line: line.text, choice });
      putLines(next);
      reread();
      if (choice === "keep") return;
      const now = linesOf(next[document]).find((candidate) => candidate.id === line.id)?.text ?? null;
      const undo = (undone: "putIn" | "oldWords", shownAs: string) => () => void window.sensei.jobs.lineChoice(job.id, { document, id: null, line: shownAs, choice: undone })
        .then((back) => { putLines(back); reread(); }, (caught: unknown) => toast(messageOf(caught, "The line could not be put back.")));
      if (choice === "takeOut") toast("Line taken out.", undo("putIn", line.text));
      else if (choice === "useAgy") toast("Agy's line is back.");
      else if (now && now !== line.text) toast("The earlier line is back.", undo("oldWords", now));
    } catch (caught) { toast(messageOf(caught, "That didn't work.")); }
  }
  const questionsWaiting = useQuestionsWaiting(FEATURES.applicationQuestions && ready ? job.id : null);
  // Both PDFs at once, from the main button or the header's menu (U208). Making them marks a drafted job applied (App.tsx, U62).
  const freshness = usePdfFreshness(job.id).filter((item) => item.source.startsWith(`jobs/${job.id}/`));
  const pdfState: PdfState | null = freshness.length === 0 ? null : freshness.some((item) => item.state === "none") ? "none" : freshness.some((item) => item.state === "stale") ? "stale" : "current";
  const [makingPdfs, setMakingPdfs] = useState(false);
  const [textSize, setTextSize] = useUiState<PdfTextSize>(`job:${job.id}:pdf-size`, DEFAULT_PDF_TEXT_SIZE);
  // Recruiter Edition: start from the recruiter's default PDF text size (Settings → Defaults for every candidate).
  useEffect(() => { if (FEATURES.candidates) void window.sensei.candidates.recruiterSettings().then((settings) => setTextSize(settings.defaults.pdfTextSize), () => undefined); }, []);
  async function makePdfs() {
    if (!resumeMarkdown || makingPdfs) return;
    setMakingPdfs(true);
    try {
      const sources = [resumeMarkdown, ...(coverLetterMarkdown ? [coverLetterMarkdown] : [])].map((file) => file.relativePath);
      if (!await leaveEdits() || !await mayMakePdfs(sources, openAppView)) return;
      await window.sensei.files.exportJobPdfs(sources, textSize);
      // A drafted job's toast says it was marked applied, with Undo; one toast is enough.
      if (!(FEATURES.pdfsMarkApplied && ready)) toast(coverLetterMarkdown ? "PDFs saved." : "Resume PDF saved.");
      pdfsCreated(resumeMarkdown.relativePath);
      documentsChanged();
    } catch (caught) { toast(`PDF creation failed: ${messageOf(caught, "unknown error")}`); }
    finally { setMakingPdfs(false); }
  }
  /** Lines that still need a look, or that Agy is changing, are named first. */
  async function markApplied() {
    const sources = [resumeMarkdown, coverLetterMarkdown].flatMap((file) => file ? [file.relativePath] : []);
    if (ready && sources.length && !await mayMakePdfs(sources, openAppView, "applied")) return;
    await onUpdateTracker({ status: "applied", appliedAt: localDay() });
  }
  const setStatus = (status: TrackerStatus) => void (status === "applied" && ready ? markApplied() : onUpdateTracker({ status }));
  const unsent = notSentYet(job);
  const nowStep = steps.find((step) => step.state === "now");
  const main = mainAction({ next, closed: isArchived(job) || trackerStatus === "rejected" || trackerStatus === "withdrawn", ready, errors: errorCount, pdf: resumeMarkdown ? pdfState : null, letter: Boolean(coverLetterMarkdown), marksApplied: FEATURES.pdfsMarkApplied, round: nowStep ? roundAction(nowStep, FEATURES.mockInterview) : undefined });
  const [showFix, setShowFix] = useState(false);
  function runMain() {
    if (main?.kind === "agy" && next) onInsertPrompt(next);
    else if (main?.kind === "round" && nowStep) { openRoundView(job.id, main.tab ?? "questions"); navigateRound(nowStep.id); }
    else if (main?.kind === "pdfs") void makePdfs();
    else if (main?.kind === "applied") void markApplied();
    else if (main?.kind === "review") {
      const first = findingDocument(issues.find((issue) => issue.severity === "error")!);
      setShowFix(first !== null);
      if (first === "resume" && resumeMarkdown) openAppView("resume");
      else if (first === "letter" && coverLetterMarkdown) openAppView("letter");
      else openChecks();
    }
  }
  function navigateRound(roundId: string) {
    void window.sensei.interviews.setCurrentRound(job.id, roundId).catch(() => undefined);
    onNavigate(job.id, "interview", roundId);
  }
  // The Recruiter Edition opens drafts on Review: the posting beside the resume, then Mark applied (recruiter plan R8).
  const firstAppView: ApplicationView = FEATURES.candidates ? "review" : "resume";
  /** Bumped after a Revert so the resume rereads its file. */
  const [docVersion, setDocVersion] = useState(0);
  // The open document is kept per job for the session (#452).
  const [appView, setAppView] = useUiState<ApplicationView>(`job:${job.id}:app-view`, firstAppView);
  // What changed (#351): the tailored resume against the base resume; read again after a Revert or when opened.
  const [resumeChanges, setResumeChanges] = useState<ResumeChanges | null>(null);
  useEffect(() => {
    let cancelled = false;
    if (!resumeMarkdown) { setResumeChanges(null); return; }
    void window.sensei.jobs.resumeChanges(job.id).then((next) => { if (!cancelled) setResumeChanges(next); }).catch(() => { if (!cancelled) setResumeChanges(null); });
    return () => { cancelled = true; };
  }, [job.id, resumeMarkdown?.relativePath, docVersion, appView]);
  // "Open evaluation" from the Jobs page opens the evaluation here, not its file (#329).
  // A request to open the evaluation is acted on once, not again on every return to the page.
  useEffect(() => {
    if (evaluationRequest?.jobId !== job.id || readSession(`job:${job.id}:evaluation-request`) === evaluationRequest.at) return;
    writeSession(`job:${job.id}:evaluation-request`, evaluationRequest.at);
    setAppView("evaluation");
  }, [evaluationRequest?.at, job.id]);
  function openChecks() { openAppView("checks"); }
  // The posting and the evaluation open inside the job page (Application tab), keeping the header and tabs (#21).
  // The view changes before the page does, so the question comes first (#450).
  function openAppView(view: ApplicationView) { whenSaved(() => { setAppView(view); onNavigate(job.id, "application"); }); }
  // Compare with base (#550, U198): the resume or letter against the base it started from, in place of the document.
  const { show } = useAgyLine();
  useEffect(() => {
    if (show?.jobId !== job.id) return;
    lineShown();
    setComparing(false); setFinished(false);
    openAppView(show.document);
  }, [show, job.id]);
  useDocumentOnScreen(job.id, activeTab === "application" && (appView === "resume" || appView === "letter") ? appView : null);
  // The document as its PDF will look (#799); looking at it saves nothing. It stays on from the resume to the letter.
  const [finished, setFinished] = useUiState<boolean>(`job:${job.id}:finished`, false);
  const [comparing, setComparing] = useUiState<boolean>(`job:${job.id}:compare`, false);
  const [letterChanges, setLetterChanges] = useState<ResumeChanges | null>(null);
  useEffect(() => {
    let cancelled = false;
    if (!coverLetterMarkdown) { setLetterChanges(null); return; }
    void window.sensei.jobs.letterChanges(job.id).then((next) => { if (!cancelled) setLetterChanges(next); }).catch(() => { if (!cancelled) setLetterChanges(null); });
    return () => { cancelled = true; };
  }, [job.id, coverLetterMarkdown?.relativePath, comparing]);
  const view: ApplicationView = appView === "changes" ? "resume" : appView === "evaluation" ? "checks" : appView;
  /** The words of a document, so its finished page is drawn again when they change. */
  const pageText = (document: NoteDocument) => { const read = lines?.[document]; return `${docVersion}${read ? documentText(read) : ""}`; };
  const compareChanges = view === "resume" ? resumeChanges : view === "letter" ? letterChanges : null;
  const showCompare = activeTab === "application" && compareChanges !== null && (view === "resume" || view === "letter");
  // The fit ring opens Checks and fit at the fit (#550).
  useEffect(() => { if (activeTab === "application" && appView === "evaluation") document.getElementById("job-fit")?.scrollIntoView({ block: "start" }); }, [activeTab, appView]);
  // One tab row (U89, U195): the documents you work on are plain tabs; the pages you look up (Checks and fit, the
  // Posting) sit in one More menu (#550, U199). A tab or item shows only when there is something in it.
  // A badge says "+2" for what still needs you there; its title says what, and red means it must be fixed (U208).
  type TabBadge = { count: number; title: string; fix?: boolean };
  const badgeOf = (document: NoteDocument): TabBadge | undefined => {
    const found = ready ? document === "resume" ? resumeNotes : letterNotes : [];
    const errors = found.filter((note) => note.mustFix).length;
    return found.length ? { count: found.length, title: checkCountLabel(errors, found.length - errors), fix: errors > 0 } : undefined;
  };
  type JobTabItem = { id: string; label: string; badge?: TabBadge; count?: number | null; tab: JobWorkspaceTab; view?: ApplicationView; more?: string };
  const tabItems: JobTabItem[] = [
    { id: "overview", label: "Overview", tab: "overview" },
    ...(FEATURES.candidates && resumeMarkdown ? [{ id: "review", label: "Review", tab: "application" as const, view: "review" as const }] : []),
    ...(resumeMarkdown ? [{ id: "resume", label: "Resume", badge: badgeOf("resume"), tab: "application" as const, view: "resume" as const }] : []),
    ...(FEATURES.coverLetters && (coverLetterMarkdown || letterSkipped) ? [{ id: "letter", label: "Cover letter", badge: badgeOf("letter"), tab: "application" as const, view: "letter" as const }] : []),
    ...(FEATURES.applicationQuestions && job.hasApplicationMaterials ? [{ id: "questions", label: "Questions", badge: questionsWaiting ? { count: questionsWaiting, title: `${questionsWaiting} ${questionsWaiting === 1 ? "needs" : "need"} your answer` } : undefined, tab: "application" as const, view: "questions" as const }] : []),
    ...(job.hasApplicationMaterials || allIssues.length || evaluation ? [{ id: "checks", label: "Checks and fit", count: issuesOf(null).length || null, tab: "application" as const, view: "checks" as const, more: "What the last check found, and the fit" }] : []),
    ...(jobDescription ? [{ id: "posting", label: "Posting", tab: "application" as const, view: "posting" as const, more: "The job posting as it was saved" }] : []),
    ...(FEATURES.interviews ? [{ id: "interview", label: "Interview", tab: "interview" as const, ...(narrowPage && ready ? { more: "Rounds and prep, once you are invited" } : {}) }] : []),
    // A narrow page keeps its tabs on one row (U211); a drafted job's badges need the room Interview has.
    { id: "files", label: "Files", tab: "files", ...(narrowPage ? { more: "Everything saved for this job" } : {}) },
  ];
  const isActive = (item: JobTabItem) => item.tab === activeTab && (item.tab !== "application" || item.view === view);
  const anyActive = tabItems.some(isActive);
  const documents: Array<[string, FileTreeNode | undefined]> = [["Job description", jobDescription], ["Evaluation", evaluation], ["Resume", resumeMarkdown], ["Cover letter", coverLetterMarkdown]];
  return <section className="job-page" ref={pageRef}>
    <header className="job-head">
      <div className="job-head-text">
        {/* Breadcrumb, title, and the one primary action on the title's line (#225; Attune reference). */}
        <nav className="job-head-crumbs" aria-label="Breadcrumb">{onOpenJobs ? <button className="btn-link" onClick={onOpenJobs}>Jobs</button> : <span>Jobs</span>}<span aria-hidden="true">/</span><span className="job-head-company">{jobCompany(job)}</span></nav>
        <div className="job-head-title">
          <div className="job-head-name">
            <CompanyMark name={jobCompany(job)} size="l" />
            <h1 ref={titleRef} tabIndex={-1}>{job.title ?? "Role not recorded"}</h1>
          </div>
            {draftProblem && <Problem>{draftProblem}</Problem>}
            {/* One main button that follows the job (U208): what it says is mainAction in job-main-action.ts. */}
            <div className="job-head-action">
              {queuePlace && (queuePlace.state !== "stopped" || main?.kind === "agy") && <p className="job-head-waiting" role="status">{queuePlace.text}{queuePlace.state !== "running" && onOpenJobs && <> <button className="btn-link" onClick={onOpenJobs}>{queuePlace.link}</button></>}</p>}
              {openStep ? <span ref={setActionSlot} /> : queuePlace && queuePlace.state !== "stopped" ? null : main && !(FEATURES.candidates && activeTab === "application" && view === "review") && <button className="btn-primary" disabled={makingPdfs} title={main.kind === "agy" && next ? `Sends this request to Agy for ${jobCompany(job)}, ${job.title ?? "this job"}.` : undefined} onClick={runMain}>{makingPdfs ? "Making PDFs…" : main.label}</button>}
              {/* Added date, corrected fields, and Edit details live in the header's menu (U82). */}
              <details className="jobs-more job-head-more">
                <summary aria-label="Job details" onClick={lookForConversation}>⋯</summary>
                <div className="jobs-more-menu menu">
                  <p className="menu-note">Added {formatJobDate(job.createdAt)}</p>
                  {/* A new posting of a role you had before gets its own job; this opens the earlier one (#456). */}
                  {job.earlierJobId && <button className="menu-item" onClick={(event) => { (event.currentTarget.closest("details") as HTMLDetailsElement | null)?.removeAttribute("open"); onNavigate(job.earlierJobId!, "overview"); }}>Open the earlier posting</button>}
                  {job.editedFields.length > 0 && <p className="menu-note job-edited" title="You corrected these; re-reading the posting never changes them.">Edited: {job.editedFields.map((field) => overrideLabel(field).toLowerCase()).join(", ")}</p>}
                  {!editingDetails && <button className="menu-item" onClick={(event) => { (event.currentTarget.closest("details") as HTMLDetailsElement | null)?.removeAttribute("open"); setEditingDetails(true); }}>Edit details</button>}
                  {resumeMarkdown && <><button className="menu-item" disabled={makingPdfs} onClick={(event) => { (event.currentTarget.closest("details") as HTMLDetailsElement | null)?.removeAttribute("open"); void makePdfs(); }}>{pdfState === "current" || pdfState === "stale" ? "Make the PDFs again" : "Make the PDFs"}</button>
                    <PdfTextSizeSelect value={textSize} onChange={setTextSize} disabled={makingPdfs} /></>}
                  {/* After a corrected company or title, the folder and resume file can follow it (#115). */}
                  {onJobRenamed && job.editedFields.some((field) => field === "company" || field === "title") && <button className="menu-item" onClick={(event) => {
                    (event.currentTarget.closest("details") as HTMLDetailsElement | null)?.removeAttribute("open");
                    void leaveEdits().then((leave) => leave ? window.sensei.jobs.renameFolder(job.id) : null).then((next) => { if (next) onJobRenamed(job.id, next); }, (error: unknown) => setRenameError(error instanceof Error ? error.message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, "") : String(error)));
                  }}>Rename folder to match</button>}
                  <button className="menu-item" onClick={(event) => { (event.currentTarget.closest("details") as HTMLDetailsElement | null)?.removeAttribute("open"); void onUpdateTracker({ archivedAt: job.tracker?.archivedAt ? null : localDay() }); }}>{job.tracker?.archivedAt ? "Unarchive" : "Archive"}</button>
                  {/* Last in the menu: it is looked up when the menu opens, and nothing above it moves (#801). */}
                  {lastConversation?.jobId === job.id && <button className="menu-item" onClick={(event) => { (event.currentTarget.closest("details") as HTMLDetailsElement | null)?.removeAttribute("open"); onOpenConversation?.(lastConversation.id); }}>Open the last conversation</button>}
                </div>
              </details>
            </div>
        </div>
        <div className="job-head-meta">
          <label className={`tracker-select is-${trackerStatus}`}><span className="sr-only">Application status</span><select value={trackerStatus} onChange={(event) => setStatus(event.target.value as TrackerStatus)}>{TRACKER_STATUSES.map((value) => <option key={value} value={value}>{value === "saved" && job.hasApplicationMaterials ? draftedLabel() : TRACKER_LABELS[value]}</option>)}</select></label>
          {/* Making the PDFs marks the job applied; this takes it back the same day, also after a restart (#718). */}
          {unsent && <button className="btn-link" onClick={() => void onUpdateTracker(unsent)}>I didn't send it</button>}
          {job.rating !== null && (evaluation
            ? <button className="job-head-fit" aria-label={`Fit ${job.rating.toFixed(1)} of 5, open the evaluation`} onClick={() => openAppView("evaluation")}>Fit <strong>{job.rating.toFixed(1)}</strong></button>
            : <span>Fit <strong>{job.rating.toFixed(1)}</strong></span>)}
          {(knownFact(job, "location") || knownFact(job, "workMode")) && locationLine(job.location, job.role?.workMode ?? null) && <span>{locationLine(job.location, job.role?.workMode ?? null)}</span>}
        </div>
      </div>
    </header>
    {renameError && <p className="inline-error" role="alert">{renameError}</p>}
    {editingDetails && <EditJobDetails job={job} onClose={() => setEditingDetails(false)} onSaved={(next) => { onJobChanged(next); setEditingDetails(false); }} />}
    {showRounds ? interviewLoading ? <div className="round-line" aria-busy="true" /> : <RoundLine steps={steps} currentId={openStep?.id ?? null} onSelect={navigateRound} next={isArchived(job) || trackerStatus === "offer" || steps.some((step) => step.round?.status === "planned" && !step.date) ? undefined : { jobId: job.id, onPrepare: (label) => onInsertPrompt({ prompt: `Prepare ${jobLabel(job, " ")} ${label ? `${label} interview` : "next interview round"} (job: ${job.id})`.replace(/\s+/g, " "), label: `Prepare ${label?.toLowerCase() ?? "next round"}` }), onSaved: (next, roundId) => { setKept({ jobId: job.id, overview: next }); navigateRound(roundId); } }} />
      : job.hasApplicationMaterials && trackerStatus !== "rejected" && trackerStatus !== "withdrawn" && <JobProgress steps={jobSteps({ issues: issues.length, errors: errorCount, pdf: pdfState, applied: trackerStatus !== "saved", appliedOn: effectiveAppliedAt(job) ? formatJobDate(effectiveAppliedAt(job)!) : null, marksApplied: FEATURES.pdfsMarkApplied, interviews: FEATURES.interviews })} onChecks={openChecks} onPdfs={() => openAppView("resume")} />}
    <div className="workspace-tabs-row">
      {/* Plain tabs (U195), then one More menu for the pages you look up (#550, U199). */}
      <nav className="workspace-tabs" role="tablist" aria-label="Job sections">{(() => {
        // The tab already open: nothing is left, so nothing is asked.
        const go = (item: JobTabItem) => isActive(item) ? undefined : whenSaved(() => { if (item.view) setAppView(item.view); onNavigate(job.id, item.tab, item.tab === "interview" ? activeRoundId : undefined); });
        const tabButton = (item: JobTabItem) => { const active = isActive(item) || (!anyActive && item.id === "overview"); return <button key={item.id} role="tab" id={`job-tab-${item.id}`} aria-selected={active} className={active ? "is-active" : ""} onClick={() => go(item)}>{item.label}{item.badge ? <span className={`tab-badge${item.badge.fix ? " is-fix" : ""}`} title={item.badge.title}><span aria-hidden="true">+{item.badge.count}</span><span className="sr-only">, {item.badge.title}</span></span> : null}</button>; };
        const more = tabItems.filter((item) => item.more);
        return [
          ...tabItems.filter((item) => !item.more).map(tabButton),
          more.length > 0 && <JobMoreMenu key="more" items={more} active={more.find(isActive) ?? null} waiting={ready ? issuesOf(null).length : 0} onPick={go} />,
        ];
      })()}</nav>
      {activeTab === "application" && (view === "resume" ? resumeMarkdown : view === "letter" ? coverLetterMarkdown : null) && <button className="btn-quiet btn-small compare-toggle" aria-pressed={finished} title="The page as its PDF will look. Looking at it saves nothing." onClick={() => whenSaved(() => { setComparing(false); setFinished(!finished); })}>{finished ? `Show the ${view === "resume" ? "resume" : "letter"}` : "Finished page"}</button>}
      {showCompare && <button className="btn-quiet btn-small compare-toggle" aria-pressed={comparing} title={theirWords(`Show what changed from your base ${view === "resume" ? "resume" : "letter"}`)} onClick={() => whenSaved(() => { setFinished(false); setComparing(!comparing); })}>{comparing ? `Show the ${view === "resume" ? "resume" : "letter"}` : "Compare with base"}{!comparing && compareChanges?.changed ? <span className="count">{plural(compareChanges.changed, "change")}</span> : null}</button>}
    </div>
    {activeTab === "overview" && <div className="job-overview">
      {FEATURES.interviews && (trackerStatus === "rejected" || trackerStatus === "withdrawn" || trackerStatus === "interviewing" || trackerStatus === "offer") && <DebriefPanel job={job} prepared={rounds.filter((round) => round.status !== "planned").length} closed={trackerStatus === "rejected" || trackerStatus === "withdrawn"} onUpdateTracker={onUpdateTracker} onInsertPrompt={onInsertPrompt} />}
      {/* What decides the job comes first: the gaps, then the job itself. An unrated job has only the job to read (U208). */}
      <div className="overview-cols">
        {job.rating !== null && <div className="overview-col"><FitPanel job={job} /></div>}
        <div className="overview-col">
          {job.health?.posting === "missing" && <PastePosting jobId={job.id} />}
          <RolePanel job={job} />
          {/* Shown once there are rounds; the Interview tab has the empty state (#223). */}
          {FEATURES.interviews && (interviewLoading || rounds.length > 0) && <section className="panel">
            <h2>Interviews</h2>
            {interviewLoading ? <p className="muted">Reading rounds…</p> : <ol className="round-list">{steps.map((step) => <li key={step.id}>{step.round ? <button className="btn-link" onClick={() => navigateRound(step.id)}>{step.label}</button> : <span>{step.label}</span>}<span className={`round-state is-${step.state}`}>{stepWhen(step)}</span></li>)}</ol>}
          </section>}
          <TrackerPanel job={job} onUpdate={onUpdateTracker} />
        </div>
        {job.rating === null && <div className="overview-col">{!job.hasApplicationMaterials && <AskedPanel job={job} path={jobDescription?.relativePath ?? null} />}<FitPanel job={job} /></div>}
      </div>
    </div>}
    {activeTab === "application" && <>
      <div role="tabpanel" aria-label="Application document" className="app-doc-panel">
        {FEATURES.candidates && view === "review" && <ReviewPanel job={job} onUpdateTracker={onUpdateTracker} resume={resumeMarkdown?.relativePath ?? null} onOpen={openAppView} />}
        {view === "resume" && (finished && resumeMarkdown ? <FinishedPage path={resumeMarkdown.relativePath} name="resume" text={pageText("resume")} textSize={textSize} /> : comparing && resumeChanges ? <ChangesView changes={resumeChanges} base="resume" /> : <DocAlone><DocInline key={docVersion} path={resumeMarkdown?.relativePath ?? null} label="resume" lineNotes={{ notes: resumeNotes, onAction: (value) => void lineAction("resume", value), showFix, onShown: () => setShowFix(false) }} /></DocAlone>)}
        {view === "letter" && (letterSkipped ? <p className="muted doc-skipped">No cover letter: {letterSkipped}</p> : finished && coverLetterMarkdown ? <FinishedPage path={coverLetterMarkdown.relativePath} name="letter" text={pageText("letter")} textSize={textSize} /> : comparing && letterChanges ? <ChangesView changes={letterChanges} base="cover letter" /> : <DocAlone><DocInline key={docVersion} path={coverLetterMarkdown?.relativePath ?? null} label="cover letter" lineNotes={{ notes: letterNotes, onAction: (value) => void lineAction("letter", value), showFix, onShown: () => setShowFix(false) }} /></DocAlone>)}
        {FEATURES.applicationQuestions && view === "questions" && <QuestionsPanel jobId={job.id} />}
        {/* The posting with the facts rail beside it (#551, mock C): fit and must-haves while you read. */}
        {view === "posting" && <DetailColumns main={<PostingView path={jobDescription?.relativePath ?? null} />} rail={<>
          <Panel title="Fit" action={job.rating !== null && (status?.evaluation || evaluation) ? <button className="btn-link" onClick={() => openAppView("evaluation")}>Open</button> : undefined}>
            {job.rating === null ? <p className="muted">Not rated yet.</p> : <p className="peek-fit"><FitBadge rating={job.rating} gate={jobSettingsScore(job.settingsScore).behavior.fit.gate} /> <span className="muted">{job.ratingConfidence ? `${job.ratingConfidence[0]!.toUpperCase()}${job.ratingConfidence.slice(1)} confidence` : "Rated"}</span></p>}
            {job.mustHaves.length > 0 && <ul className="peek-musts">{job.mustHaves.map((item) => <li key={item.requirement} className={`is-${item.status}`}><span className="peek-must-state">{item.status === "met" ? "Met" : item.status === "learnable" ? "Learnable" : "Blocker"}</span>{item.requirement}</li>)}</ul>}
          </Panel>
          <Panel title="Details"><PropertyList rows={[
            { label: "Company", value: jobCompany(job) },
            { label: "Location", value: job.location },
            { label: "Work setup", value: job.role?.workMode ? job.role.workMode.charAt(0).toUpperCase() + job.role.workMode.slice(1) : null },
            { label: "Pay", value: job.role?.pay ?? null },
            { label: "Added", value: formatJobDate(job.createdAt) },
          ]} /></Panel>
        </>} />}
        {/* Checks and fit (#550, U200): one page, what the last check found, then the evaluation. */}
        {view === "checks" && <div className="dashboard-stack checks-and-fit">
          <ApplicationHealth job={job} files={applicationFiles} status={status} loading={applicationLoading} onStatus={onStatus} onDraft={next?.id === DRAFT_ACTION_ID && next.recommended ? () => onInsertPrompt(next) : undefined} onRedraft={status?.state === "stale" && redraft && !redraft.recommended ? () => onInsertPrompt(redraft) : undefined} />
          {(status?.evaluation || evaluation) && <section id="job-fit" className="checks-fit" aria-label="Fit">
            <h2>Fit</h2>
            {status?.evaluation ? <EvaluationPanel jobId={job.id} view={status.evaluation} /> : <DocInline path={evaluation?.relativePath ?? null} label="evaluation" />}
          </section>}
        </div>}
      </div>
    </>}
    {FEATURES.interviews && activeTab === "interview" && <InterviewView job={job} overview={overview} loading={interviewLoading} initialRoundId={activeRoundId} actionSlot={actionSlot} onOverview={(next) => setKept({ jobId: job.id, overview: next })} onRoundChange={navigateRound} onOpenFile={(path) => onSelect(path)} onInsertPrompt={(text, label) => onInsertPrompt({ prompt: text, label })} />}
    {activeTab === "files" && <FilesTab jobId={job.id} files={files} onSelect={onSelect} />}
  </section>;
}

type ApplicationView = "review" | "resume" | "changes" | "letter" | "questions" | "evaluation" | "posting" | "checks";

const CHANGE_LABEL = { reworded: "Reworded", added: "Added", removed: "Removed" } as const;

/** Compare with base (#351, #550): each changed line with its words marked; unchanged lines fold into one line per section. */
function ChangesView({ changes, base }: { changes: ResumeChanges; base: "resume" | "cover letter" }) {
  if (!changes.changed) return <p className="doc-inline-empty">{theirWords(`Every line matches your base ${base === "resume" ? "resume" : "letter"}.`)}</p>;
  const count = (state: BulletChange["state"]) => changes.sections.reduce((total, section) => total + section.changes.filter((change) => change.state === state).length, 0);
  const summary = (["reworded", "added", "removed"] as const).map((state) => [count(state), CHANGE_LABEL[state].toLowerCase()] as const).filter(([value]) => value > 0).map(([value, label]) => `${value} ${label}`).join(" · ");
  return <div className="resume-changes">
    <p className="resume-changes-summary">{summary}</p>
    {changes.sections.map((section, index) => {
      const changed = section.changes.filter((change) => change.state !== "unchanged");
      const same = section.changes.filter((change) => change.state === "unchanged");
      return <section key={`${section.name}-${index}`} className="resume-changes-section">
        <h4>{section.name}</h4>
        {changed.length > 0 && <ul>{changed.map((change, at) => <li key={at} className={`resume-change is-${change.state}`}>
          <span className="resume-change-tag">{CHANGE_LABEL[change.state as keyof typeof CHANGE_LABEL]}</span>
          <span className="resume-change-text">{change.state === "reworded" ? change.words.map((part, partAt) => part.change === "same" ? <span key={partAt}>{part.text} </span> : part.change === "added" ? <ins key={partAt}>{part.text} </ins> : <del key={partAt}>{part.text} </del>) : change.text}</span>
        </li>)}</ul>}
        {same.length > 0 && <details className="resume-changes-same"><summary>{plural(same.length, "unchanged line")}</summary><ul>{same.map((change, at) => <li key={at}>{change.text}</li>)}</ul></details>}
      </section>;
    })}
  </div>;
}

/**
 * A form question answered from the profile (pay, authorization, a dropdown) or by you for this job. Blank profile facts
 * are typed once here and saved to the profile, so every job uses them (issue #161); a fact that fits none of the
 * options, or a question with no profile fact, is answered for this job only.
 */
export function FormFactEditor({ jobId, question, answer, disabled, onAnswerAnyway }: { jobId: string; question: ApplicationQuestion; answer: QuestionAnswer; disabled: boolean; onAnswerAnyway?: () => void }) {
  const options = question.options ?? [];
  // Saved to the profile: a blank fact, or changing a typed profile answer. Changing a picked option is for this job only.
  const toProfile = isBlankFact(answer) || (answer.source === "profile" && !options.length);
  const [editing, setEditing] = useState(answer.decision === "skip");
  const [value, setValue] = useState("");
  const [problem, setProblem] = useState("");
  const [copied, setCopied] = useState(false);
  useEffect(() => { setEditing(answer.decision === "skip"); setValue(""); setProblem(""); }, [answer.decision, answer.text, answer.reason]);
  async function save(next: string) {
    if (!next.trim()) return;
    setProblem("");
    try {
      if (toProfile) await window.sensei.questions.saveFact(jobId, answer.factKey!, next);
      else await window.sensei.questions.setAnswer(jobId, question.id, next);
      setEditing(false);
    } catch (caught) { setProblem(messageOf(caught, "That answer couldn't be saved.")); }
  }
  if (!editing && answer.text) return <div className="question-fact">
    <p className="question-answer">{answer.text}</p>
    <div className="question-meta">
      <button className="btn-quiet" onClick={() => void navigator.clipboard.writeText(answer.text!).then(() => { setCopied(true); window.setTimeout(() => setCopied(false), 1500); })}>{copied ? "Copied" : "Copy"}</button>
      <button className="btn-link" disabled={disabled} onClick={() => { setValue(options.length ? "" : answer.text ?? ""); setEditing(true); }}>Change{toProfile ? " in profile" : ""}</button>
    </div>
  </div>;
  const label = answer.factKey ? factLabel(answer.factKey) : question.label;
  return <div className="question-fact">
    {answer.decision === "skip" && <p className="question-skip">{answer.reason}</p>}
    <form className="question-fact-row" onSubmit={(event) => { event.preventDefault(); void save(value); }}>
      {options.length
        ? <select aria-label={label} value={value} disabled={disabled} onChange={(event) => { setValue(event.target.value); void save(event.target.value); }}>
            <option value="">Pick one…</option>
            {options.map((option) => <option key={option} value={option}>{option}</option>)}
          </select>
        : <input aria-label={label} value={value} disabled={disabled} maxLength={300} placeholder={answer.factKey ? `e.g. ${factExample(answer.factKey)}` : "Your answer, in a line"} onChange={(event) => setValue(event.target.value)} />}
      {!options.length && <button className="btn-primary" disabled={disabled || !value.trim()}>{toProfile ? "Save to profile" : "Save for this job"}</button>}
      {answer.text && <button type="button" className="btn-link" onClick={() => setEditing(false)}>Cancel</button>}
      {onAnswerAnyway && !options.length && !answer.factKey && <button type="button" className="btn-link" disabled={disabled} onClick={onAnswerAnyway}>Ask Agy</button>}
    </form>
    {problem && <p className="question-issue">⚠ {problem}</p>}
  </div>;
}

/** A form question the profile couldn't answer: only the user can. */
function needsYou(question: QuestionsState["questions"][number], answer: QuestionsState["answers"][number] | undefined): boolean {
  return answer?.decision === "skip" && Boolean(question.logistics) && !question.force;
}

/**
 * Written questions from the posting's application form (or pasted here), answered by a background Agy that never
 * touches the terminal. Agy skips logistics and questions nothing real can answer (shown greyed, with "Answer
 * anyway"); write-yourself questions get notes only.
 */
function QuestionsPanel({ jobId }: { jobId: string }) {
  const [state, setState] = useState<QuestionsState | null>(null);
  const [running, setRunning] = useState(false);
  const [file, setFile] = useState<Map<string, string>>(new Map());
  const [draft, setDraft] = useUiState(`job:${jobId}:question-draft`, "");
  const [problem, setProblem] = useState("");
  const [editing, setEditing] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);
  const [now, setNow] = useState(Date.now());
  const answersPath = `jobs/${jobId}/application_answers.md`;
  const readFile = () => void window.sensei.files.preview(answersPath).then((preview) => setFile(answerSections(preview.content ?? ""))).catch(() => setFile(new Map()));
  useEffect(() => {
    let cancelled = false;
    setState(null); setProblem(""); setEditing(false); // the draft is kept per job (#452)
    setFile(new Map());
    void window.sensei.questions.get(jobId).then((result) => {
      if (cancelled) return;
      setState(result.state);
      setRunning(result.running || result.state?.status === "reading" || result.state?.status === "answering");
      // The answers file exists only once something was answered; don't ask for it before.
      if (result.state?.answers.length) readFile();
    });
    const stop = window.sensei.questions.onUpdated((updatedJob, next) => {
      if (updatedJob !== jobId) return;
      setState(next);
      setRunning(next.status === "reading" || next.status === "answering");
      if ((next.status === "done" || next.status === "failed") && next.answers.length) readFile();
    });
    return () => { cancelled = true; stop(); };
  }, [jobId]);
  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [running]);
  async function submit() {
    if (!draft.trim() || running) return;
    setProblem("");
    try {
      await window.sensei.questions.ask(jobId, draft);
      setDraft("");
      setRunning(true);
    } catch (caught) {
      setProblem(messageOf(caught, "Those questions couldn't be sent."));
    }
  }
  // Copying an answer is using it, so it is saved to the answer bank for later jobs (#162).
  const [kept, setKept] = useState<string | null>(null);
  function copy(id: string, text: string, keep: boolean) {
    void navigator.clipboard.writeText(text).then(() => { setCopied(id); window.setTimeout(() => setCopied((current) => current === id ? null : current), 1500); });
    if (keep) void window.sensei.questions.keep(jobId, id).then((count) => { if (count) setKept(id); }).catch(() => undefined);
  }
  const elapsed = state?.startedAt ? Math.max(0, Math.round((now - Date.parse(state.startedAt)) / 1000)) : 0;
  const timer = `${Math.floor(elapsed / 60)}:${String(elapsed % 60).padStart(2, "0")}`;
  const pending = state?.questions.filter((question) => !state.answers.some((answer) => answer.id === question.id)).length ?? 0;
  const status = !state ? null
    : state.status === "reading" ? <>Reading the application form… <span className="tabular">{timer}</span></>
    : state.status === "answering" ? <>Answering {pending || state.questions.length} question{(pending || state.questions.length) === 1 ? "" : "s"}… <span className="tabular">{timer}</span></>
    : state.status === "done" ? <>{state.message ?? <>Answered in {formatElapsed(state.durationSeconds ?? 0)}{state.source === "posting" && state.sourceUrl ? " from the posting's application form" : ""}.</>}</>
    : state.status === "failed" ? <>Couldn't answer: {state.message} <button className="btn-link" onClick={() => void window.sensei.questions.retry(jobId).then(() => setRunning(true))}>Retry</button></>
    : <>{state.message}</>;
  if (editing) return <div className="questions-panel">
    <div className="questions-status"><button className="btn-link" onClick={() => whenSaved(() => { setEditing(false); void window.sensei.questions.keep(jobId).catch(() => 0).finally(readFile); })}>Done editing</button></div>
    <DocInline path={answersPath} label="answers" />
  </div>;
  return <div className="questions-panel">
    {status && <p className={`questions-status is-${state!.status}`} role="status" aria-live="polite">{running && <span className="run-dot" aria-hidden="true" />}{status}</p>}
    {!state && <p className="doc-inline-empty">Written questions from the application form appear here during the application run (Greenhouse, Ashby, and Lever links). For other jobs, paste the questions below.</p>}
    {state && state.questions.length > 0 && <ol className="question-list">{state.questions.map((question) => {
      const answer = state.answers.find((candidate) => candidate.id === question.id);
      const skipped = answer?.decision === "skip";
      const saved = file.get(question.label.toLowerCase());
      const fileBody = saved && saved !== "_No answer yet._" && !saved.startsWith("_Skipped") ? saved : undefined;
      const text = question.writeYourself || skipped ? null : fileBody ?? answer?.text ?? null;
      const words = text ? text.split(/\s+/).filter(Boolean).length : 0;
      const ids = [...(answer?.storyIds ?? []), ...(answer?.evidenceIds ?? [])];
      const limit = question.sentenceLimit ? `${question.sentenceLimit} sentences` : question.wordLimit ? `${question.wordLimit} words` : null;
      const formFact = Boolean(question.logistics) && !question.force;
      return <li key={question.id} className={`question-card ${question.writeYourself ? "is-yourself" : ""} ${skipped ? "is-skipped" : ""}`}>
        <div className="question-head">
          <h3>{question.label}</h3>
          {question.writeYourself && <span className="fit-chip is-learnable">Write yourself</span>}
          {needsYou(question, answer) ? <span className="fit-chip is-learnable">Needs you</span> : skipped && <span className="fit-chip">Skipped</span>}
          {answer?.source === "profile" && <span className="fit-chip is-met">From your profile</span>}
          {answer?.source === "you" && <span className="fit-chip">Your answer</span>}
          {answer?.source === "bank" && <span className="fit-chip is-met">Saved answer</span>}
        </div>
        {question.writeYourself
          ? <div className="question-notes"><p>The employer asks you to write this one. Notes to draw from:</p><ul>{(answer?.notes ?? []).map((note) => <li key={note}>{note}</li>)}</ul></div>
          : needsYou(question, answer) ? <FormFactEditor jobId={jobId} question={question} answer={answer!} disabled={running} onAnswerAnyway={() => void window.sensei.questions.answerAnyway(jobId, question.id).then(() => setRunning(true))} />
          : skipped ? <p className="question-skip">{answer?.reason ?? "Not a question to answer here."} <button className="btn-link" disabled={running} onClick={() => void window.sensei.questions.answerAnyway(jobId, question.id).then(() => setRunning(true))}>Answer anyway</button></p>
          : formFact && answer?.source ? <FormFactEditor jobId={jobId} question={question} answer={answer} disabled={running} />
          : text ? <div className="question-answer iv-markdown" dangerouslySetInnerHTML={{ __html: markdownHtml(text, [], { readable: true }) }} />
          : <p className="doc-inline-empty">{running ? "Answering…" : "No answer yet."}</p>}
        {!skipped && <div className="question-meta">
          {/* A form fact (Yes/No, a choice) has its own Copy in its editor: no word count or second Copy for it. */}
          {text && !formFact && <span className={`tabular ${question.wordLimit && words > question.wordLimit ? "is-over" : ""}`}>{words} word{words === 1 ? "" : "s"}{limit ? ` · limit ${limit}` : ""}</span>}
          {answer?.source === "bank" && <span>From {answer.bankedFrom ?? "an earlier job"} <button className="btn-link" disabled={running} onClick={() => void window.sensei.questions.answerAnyway(jobId, question.id).then(() => setRunning(true))}>Write a new one</button></span>}
          {ids.length > 0 && <span className="evid" title={ids.join(", ")}>Evidence ⓘ</span>}
          {text && !formFact && <button className="btn-quiet" onClick={() => copy(question.id, text, !question.writeYourself)}>{copied === question.id ? (kept === question.id ? "Copied and saved" : "Copied") : "Copy"}</button>}
        </div>}
        {(answer?.issues ?? []).map((issue) => <p key={issue} className="question-issue">⚠ {issue}</p>)}
      </li>;
    })}</ol>}
    {state && state.answers.length > 0 && <button className="btn-link" onClick={() => setEditing(true)}>Edit answers</button>}
    <form className="question-paste" onSubmit={(event) => { event.preventDefault(); void submit(); }}>
      <label htmlFor={`questions-${jobId}`}>Paste questions</label>
      <textarea id={`questions-${jobId}`} rows={3} value={draft} disabled={running} placeholder="One question per line (or separated by blank lines). Enter to answer, Shift+Enter for a new line." onChange={(event) => setDraft(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); void submit(); } }} />
      <div className="question-paste-row"><span>{problem || theirWords("Answered in the background from your evidence, stories, and the posting; form questions (pay, authorization, dropdowns) come from the profile. The terminal is not used.")}</span><button className="btn-primary" disabled={running || !draft.trim()}>Answer</button></div>
    </form>
  </div>;
}

/** A job's files in three groups: the application, interview prep, and everything else. */
function FilesTab({ jobId, files, onSelect }: { jobId: string; files: FileTreeNode[]; onSelect: (path: string) => void }) {
  const [view, setView] = useUiState<"application" | "interview" | "other">(`job:${jobId}:files-view`, "application");
  const group = (file: FileTreeNode) => file.relativePath.includes("/interviews/") ? "interview" : /evaluation|resume|cover_letter|original_jd/i.test(file.name) ? "application" : "other";
  const shown = files.filter((file) => group(file) === view);
  // A file opens below the list, inside the job page; "Open full view" still opens the standalone document (#21).
  const [openPath, setOpenPath] = useUiState<string | null>(`job:${jobId}:files-open`, null);
  const open = openPath && files.some((file) => file.relativePath === openPath) ? openPath : null;
  const [adding, setAdding] = useState(false);
  async function addFiles(paths?: string[]) {
    setAdding(true);
    try {
      const result = await window.sensei.files.addJobFiles(jobId, paths);
      if (result.added.length) { toast(`${result.added.length === 1 ? "File" : `${result.added.length} files`} added to this job.`); setView("other"); }
      if (result.skipped.length) toast(`Not added: ${result.skipped.map((item) => `${item.name} (${item.reason})`).join("; ")}`);
    } catch (caught) { toast(messageOf(caught, "Couldn't add the files.")); }
    finally { setAdding(false); }
  }
  return <>
    <SubTabs<"application" | "interview" | "other">
      idPrefix="files"
      label="Job files"
      value={view}
      onChange={(next) => whenSaved(() => setView(next))}
      tabs={(["application", "interview", "other"] as const).map((id) => ({ id, label: id === "application" ? "Application" : id === "interview" ? "Interview" : "Other", count: files.filter((file) => group(file) === id).length }))}
    />
    <SubTabPanel idPrefix="files" value={view}>
      <section className="panel"><ArtifactTable files={shown} onSelect={(path) => { if (path !== open) whenSaved(() => setOpenPath(path)); }} empty="No files in this group." /></section>
      {/* Add files to this job (#548): they land in its files folder, listed under Other. */}
      <DropArea label="Add files to this job" onFiles={(paths) => void addFiles(paths)} onChoose={() => void addFiles()} busy={adding} types="PDF, Word, Markdown or text: notes, the offer, emails you saved" />
      {open && <section className="panel files-preview" aria-label="File preview">
        <div className="files-preview-head"><strong>{open.split("/").pop()}</strong><span><button className="btn-link" onClick={() => onSelect(open)}>Open full view</button> <button className="btn-link" onClick={() => whenSaved(() => setOpenPath(null))}>Close</button></span></div>
        <DocInline path={open} label="file" />
      </section>}
    </SubTabPanel>
  </>;
}

/** What the job is: what the work is, then its facts as one list (computed in role-facts.ts). */
/** A job the app has no posting for. */
function PastePosting({ jobId }: { jobId: string }) {
  const [text, setText] = useTypedDraft(`job:${jobId}:posting-paste`, "the pasted job posting");
  const [html, setHtml] = useState<string | undefined>(undefined);
  const [problem, setProblem] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  async function save() {
    if (!text.trim() || saving) return;
    setSaving(true); setProblem(null);
    try { await window.sensei.jobs.addPosting(jobId, text, html); setText(""); toast("Posting added."); }
    catch (caught) { setProblem(messageOf(caught, "The posting could not be saved. Your text is still here.")); }
    finally { setSaving(false); }
  }
  return <form className="panel job-paste" onSubmit={(event) => { event.preventDefault(); void save(); }}>
    <Field label="Paste the posting" note="This job has no posting yet." problem={problem}>{(props) => <textarea {...props} rows={10} value={text}
      onPaste={(event) => setHtml(event.currentTarget.value.trim() ? undefined : event.clipboardData.getData("text/html") || undefined)}
      onChange={(event) => setText(event.target.value)} />}</Field>
    <button className="btn-quiet" disabled={!text.trim() || saving}>{saving ? "Adding…" : "Add the posting"}</button>
  </form>;
}

function RolePanel({ job }: { job: JobFolderSummary }) {
  const role = job.role;
  if (!role) return null;
  const points = role.summary.length ? role.summary : role.responsibilities;
  // Pay, place, and experience always show: a value, or "Not in the posting" (never a silent gap).
  const notStated = <span className="muted">Not in the posting</span>;
  const rows = ([
    // Formatted like everywhere else (#209): pay through formatPay, the place and setup as one line, plus a schedule
    // detail ("3 days in office") only when the posting gives one.
    ["Pay", normalPayText(role.pay) ?? notStated],
    ["Where", [locationLine(job.location, role.workMode), role.workArrangement && /\b(?:day|week|%|travel|hours?)\b/i.test(role.workArrangement) ? role.workArrangement : null].filter(Boolean).join(" · ") || notStated],
    ["Experience", role.experience ?? notStated],
    ["Level", role.seniority ? role.seniority[0]!.toUpperCase() + role.seniority.slice(1) : null],
    ["Travel", role.travel],
    ["Authorization", role.workAuthorization],
    ["Tools", role.tools.length ? role.tools.slice(0, 8).join(", ") : null],
    ["Added", formatJobDate(job.createdAt)],
    ["Posting", role.source ? <a href={role.source} title={role.source}>{role.source.replace(/^https?:\/\/(www\.)?/, "").split("/")[0]}</a> : null],
  ] as Array<[string, React.ReactNode]>).filter((entry) => Boolean(entry[1])).map(([label, value]) => ({ label, value }));
  return <Panel title="The job" className="role-panel">
    {role.company && <p className="role-company">{role.company}</p>}
    {points.length > 0 && <ul className="role-points">{points.slice(0, 2).map((point) => <li key={point}>{point}</li>)}</ul>}
    {points.length > 2 && <details className="must-group"><summary>{points.length - 2} more</summary><ul>{points.slice(2).map((point) => <li key={point}>{point}</li>)}</ul></details>}
    <PropertyList rows={rows} />
    {role.process.length > 0 && <details className="must-group"><summary>Interview process</summary><ul>{role.process.map((step) => <li key={step}>{step}</li>)}</ul></details>}
  </Panel>;
}

const RESULT_LABELS: Record<NonNullable<JobOutcome["result"]>, string> = { rejected: "Rejected", withdrew: "I withdrew", no_reply: "No reply", offer: "Offer", accepted: "Accepted", declined: "Declined the offer" };

/**
 * What happened with a job, for learning: the real interviews (prep alone never counts) and, once closed, how it ended
 * and why. Saved in the tracker (`interviews`, `outcome`); an older "Outcome: …" note is read once and moved over.
 */
function DebriefPanel({ job, prepared, closed, onUpdateTracker, onInsertPrompt }: { job: JobFolderSummary; /** Rounds with prep, from the same list the interview pages show. */ prepared: number; closed: boolean; onUpdateTracker: (update: JobTrackerUpdate) => Promise<void>; onInsertPrompt: (action: Pick<JobAction, "prompt" | "label">) => void }) {
  const notes = job.tracker?.notes ?? "";
  const interviews = job.tracker?.interviews ?? [];
  const legacyReason = /^Outcome: (.*)$/m.exec(notes)?.[1] ?? "";
  const outcome = job.tracker?.outcome ?? null;
  const savedReason = outcome?.reason || legacyReason;
  const [reason, setReason] = useState(savedReason);
  const nextRound = INTERVIEW_ROUNDS.find((round) => round !== "other" && !interviews.some((event) => event.round === round)) ?? "other";
  const [round, setRound] = useState<InterviewRoundKind>(nextRound);
  const [date, setDate] = useState("");
  useEffect(() => { setReason(savedReason); }, [job.id, savedReason]);
  useEffect(() => { setRound(nextRound); setDate(""); }, [job.id, interviews.length]);
  const furthestOf = (events: InterviewEvent[]): JobOutcome["stageReached"] => events.map((event) => event.round).filter((value) => value !== "other").sort((x, y) => INTERVIEW_ROUNDS.indexOf(y) - INTERVIEW_ROUNDS.indexOf(x))[0] ?? (events.length ? "other" : "applied");
  const furthest = furthestOf(interviews);
  const status = effectiveStatus(job);
  const defaultResult: JobOutcome["result"] = status === "withdrawn" ? "withdrew" : status === "rejected" ? "rejected" : status === "offer" ? "offer" : null;
  function saveOutcome(change: Partial<JobOutcome>) {
    const next: JobOutcome = { stageReached: furthest, result: outcome?.result ?? defaultResult, reason: savedReason, date: outcome?.date ?? null, ...change };
    const update: JobTrackerUpdate = { outcome: next };
    if (legacyReason) update.notes = notes.replace(/^Outcome: .*$\n?/m, "").trim();
    void onUpdateTracker(update);
  }
  // Leaving a note saves it, and the same click may add or remove an interview: each change starts from the last one.
  const latest = useRef(interviews);
  useEffect(() => { latest.current = job.tracker?.interviews ?? []; }, [job.id, job.tracker?.interviews]);
  function saveInterviews(events: InterviewEvent[], added = false) {
    latest.current = events;
    void onUpdateTracker({ interviews: events, ...(added && outcome ? { outcome: { ...outcome, stageReached: furthestOf(events) } } : {}) });
  }
  const addInterview = () => saveInterviews([...latest.current, { round, date: date || null, note: "", source: "user" }], true);
  const named = jobLabel(job, " ");
  return <section className="debrief-panel" aria-labelledby="debrief-title">
    <h2 id="debrief-title">What happened? <small>{interviews.length ? `${plural(interviews.length, "interview")} recorded` : prepared ? `Prep for ${plural(prepared, "round")}; record the interviews you actually had` : "Record any interviews you had"}</small></h2>
    {interviews.length > 0 && <ul className="interview-events">{interviews.map((event, index) => <li key={`${event.round}-${index}`}>
      <span>{RECORDED_LABELS[event.round]}</span>{event.date && <span className="muted">{dayWords(event.date)}</span>}
      <button className="btn-link" aria-label={`Remove the ${RECORDED_LABELS[event.round].toLowerCase()} interview`} onClick={() => saveInterviews(latest.current.filter((_, other) => other !== index))}>Remove</button>
      <InterviewNote round={RECORDED_LABELS[event.round]} saved={event.note} onSave={(note) => saveInterviews(latest.current.map((other, at) => at === index ? { ...other, note } : other))} />
    </li>)}</ul>}
    <div className="interview-add">
      <label><span>Interview</span><select value={round} onChange={(event) => setRound(event.target.value as InterviewRoundKind)}>{INTERVIEW_ROUNDS.map((value) => <option key={value} value={value}>{RECORDED_LABELS[value]}</option>)}</select></label>
      <label><span>Date (optional)</span><input type="date" value={date} onChange={(event) => setDate(event.target.value)} /></label>
      <button className="btn-quiet" onClick={addInterview}>Add interview</button>
    </div>
    {closed && <div className="outcome-fields">
      <label><span>Result</span><select value={outcome?.result ?? defaultResult ?? ""} onChange={(event) => saveOutcome({ result: (event.target.value || null) as JobOutcome["result"] })}>
        <option value="">Not set</option>{OUTCOME_RESULTS.map((value) => <option key={value} value={value}>{RESULT_LABELS[value]}</option>)}
      </select></label>
      <label className="outcome-reason"><span>Why it ended, in your words</span><input value={reason} placeholder="e.g. wanted deeper Kubernetes experience" onChange={(event) => setReason(event.target.value)} onBlur={() => { if (reason.trim() !== savedReason || legacyReason) saveOutcome({ reason: reason.trim() }); }} onKeyDown={(event) => { if (event.key === "Enter") (event.target as HTMLInputElement).blur(); }} /></label>
    </div>}
    {interviews.length > 0 && <button className="btn-link" onClick={() => onInsertPrompt({ prompt: `${named} debrief (job: ${job.id})`, label: "Debrief this interview" })}>Ask Agy to debrief</button>}
  </section>;
}

/** How one interview went, in the user's words (#594): saved with that interview when the box is left. */
function InterviewNote({ round, saved, onSave }: { round: string; saved: string; onSave: (note: string) => void }) {
  const [note, setNote] = useState(saved);
  useEffect(() => { setNote(saved); }, [saved]);
  return <textarea className="interview-note" rows={2} maxLength={500} value={note} placeholder="How it went (optional)" aria-label={`How the ${round.toLowerCase()} interview went`}
    onChange={(event) => setNote(event.target.value)} onBlur={() => { if (note.trim() !== saved) onSave(note.trim()); }} />;
}

/**
 * A document with the job posting beside it (#127): the document stays as it is (read, Edit Markdown); the posting is
 * read-only and scrolls on its own. A window too narrow for two readable columns shows the document alone and says so.
 */
/** A document sits in the middle of the page, not against its left edge (#533). */
function DocAlone({ children }: { children: React.ReactNode }) {
  return <div className="doc-alone">{children}</div>;
}

/**
 * The More menu (#550, U199): one tab named "More" whose menu lists the pages you look up, each with a line saying
 * what it holds and a ✓ on the open one. The tab stays "More" and shows as selected while one of them is open.
 */
function JobMoreMenu({ items, active, waiting, onPick }: { /** Findings about neither document. */ waiting: number; items: Array<{ id: string; label: string; count?: number | null; more?: string }>; active: { id: string } | null; onPick: (item: any) => void }) {
  return <details className={`tab-more${active ? " is-active" : ""}`}>
    <summary role="tab" id="job-tab-more" aria-selected={Boolean(active)} aria-haspopup="menu">More{waiting ? <span className="tab-badge" title={`${waiting} to look at in Checks and fit`}><span aria-hidden="true">+{waiting}</span><span className="sr-only">, {waiting} to look at in Checks and fit</span></span> : null}<span aria-hidden="true" className="tab-more-caret">▾</span></summary>
    <div className="menu menu-panel tab-more-menu" role="menu" aria-label="More pages">
      {items.map((item) => <button key={item.id} role="menuitemradio" aria-checked={active?.id === item.id} className="menu-item tab-more-item" onClick={(event) => { (event.currentTarget.closest("details") as HTMLDetailsElement | null)?.removeAttribute("open"); onPick(item); }}>
        <span className="tab-more-check" aria-hidden="true">{active?.id === item.id ? "✓" : ""}</span>
        <span className="tab-more-text"><strong>{item.label}{item.count ? <span className="count"> {item.count}</span> : null}</strong><small>{item.more}</small></span>
      </button>)}
    </div>
  </details>;
}


/**
 * The Posting tab (format plan C1): the posting's own text on the page canvas, without the title and header facts the
 * job header already shows, and the source as one "View original posting" link. Edit opens the whole file.
 */
function PostingView({ path }: { path: string | null }) {
  const [preview, setPreview] = useState<FilePreview | null>(null);
  const [failed, setFailed] = useState(false);
  const [editing, setEditing] = useState(false);
  const record = usePostingReading(editing ? null : path);
  useEffect(() => {
    let cancelled = false;
    setPreview(null);
    setFailed(false);
    if (!path || editing) return;
    void window.sensei.files.preview(path).then((next) => { if (!cancelled) setPreview(next); }).catch(() => { if (!cancelled) setFailed(true); });
    return () => { cancelled = true; };
  }, [path, editing]);
  if (!path) return <p className="doc-inline-empty">No job posting yet.</p>;
  if (editing) return <><div className="posting-view-head"><button className="btn-quiet" onClick={() => whenSaved(() => setEditing(false))}>Done</button></div><DocInline path={path} label="job posting" /></>;
  if (failed) return <p className="doc-inline-empty">The job posting could not be read.</p>;
  if (!preview) return <p className="doc-inline-empty">Reading the job posting…</p>;
  if (preview.contentType === "data-url" || !preview.content) return <DocInline path={path} label="job posting" />;
  const reading = postingReading(preview.content);
  return <div className="posting-view">
    <div className="posting-view-head">
      {reading.sourceUrl && <a className="btn-quiet" href={reading.sourceUrl} target="_blank" rel="noreferrer">View original posting</a>}
      <button className="btn-quiet" onClick={() => setEditing(true)}>Edit</button>
    </div>
    {record?.sections.length
      ? <article className="doc-article posting-article"><PostingSections sections={record.sections} /></article>
      : <article className="doc-article posting-article" dangerouslySetInnerHTML={{ __html: markdownHtml(reading.body) }} />}
  </div>;
}

/**
 * A document shown in place, with the full document view: read it, or press Edit Markdown to change it right here.
 * The file is reread each time the subtab opens, and a save updates the view, so it never shows stale text.
 */
const MATCH_TONE: Record<string, string> = { direct: "met", strong_transferable: "met", adjacent_transferable: "learnable", unclear: "learnable", gap: "gap" };
const MUST_LABEL: Record<string, string> = { met: "Met", learnable: "To learn", blocker: "Blocker" };
const gateLine = (gate: string) => gate.startsWith("manual review") ? "Has a blocker" : gate === "accepted" ? "At or above your bar" : "Below your bar";

/**
 * The fit evaluation drawn from data (#306): the score, Agy's three lines when it wrote them, and one row per
 * requirement and must-have. No document sheet (U140); evaluation.md is for export only.
 */
function EvaluationPanel({ jobId, view }: { jobId: string; view: EvaluationView }) {
  // Agy leaves a line it can't support empty; the user fills or corrects it in place (#309).
  const { edits, save } = useFieldEdits(jobId);
  const lines = [["Strength", "topStrength", view.topStrength], ["Main gap", "mainGap", view.mainGap], ["Recommendation", "recommendation", view.recommendation]] as const;
  return <div className="eval">
    <section className="panel eval-head">
      <p className="eval-score"><strong className="tabular">{view.score.toFixed(1)}</strong><span className="muted"> / 5</span></p>
      <p className="eval-meta">{view.confidence[0]!.toUpperCase()}{view.confidence.slice(1)} confidence · {gateLine(view.gateStatus)}{view.learnablePenalty > 0 ? ` · −${view.learnablePenalty.toFixed(2)} for things to learn` : ""}</p>
      <dl className="eval-lines">{lines.map(([label, key, text]) => <div key={key}><dt>{label}</dt><dd><EditableLine label={label} fieldKey={`evaluation.${key}`} agy={text} edits={edits} onSave={save} multiline /></dd></div>)}</dl>
    </section>
    <section className="panel">
      <h2>Requirements</h2>
      <ul className="eval-rows">{view.requirements.map((row, index) => <li key={`${index}-${row.requirement}`}>
        <span className="eval-req">{row.requirement}</span>
        <span className="eval-area muted">{CATEGORY_LABELS[row.category] ?? row.category} · <span className="tabular">{row.weight}%</span></span>
        <span className={`eval-chip is-${MATCH_TONE[row.classification] ?? "gap"}`} title={row.hasEvidence ? "Backed by your records" : "No record cited"}>{CLASSIFICATION_LABELS[row.classification] ?? row.classification}</span>
      </li>)}</ul>
    </section>
    {view.mustHaves.length > 0 && <section className="panel">
      <h2>Must-haves</h2>
      <ul className="eval-rows">{view.mustHaves.map((row, index) => <li key={`${index}-${row.requirement}`}>
        <span className="eval-req">{row.requirement}{row.note && <span className="eval-note muted">{row.note}</span>}</span>
        <span className={`eval-chip is-${row.status === "blocker" ? "gap" : row.status}`}>{MUST_LABEL[row.status]}</span>
      </li>)}</ul>
    </section>}
  </div>;
}

export function DocInline({ path, label, lineNotes, missing }: { path: string | null; label: string; lineNotes?: DocumentNotes; /** What to say while the file does not exist yet. */ missing?: string }) {
  const [preview, setPreview] = useState<FilePreview | null>(null);
  const [failed, setFailed] = useState<false | "missing" | "unread">(false);
  useEffect(() => {
    let cancelled = false;
    setPreview(null);
    setFailed(false);
    if (!path) return;
    void window.sensei.files.preview(path).then((next) => { if (!cancelled) setPreview(next); }).catch((caught) => { if (!cancelled) setFailed(/ENOENT|not found|no such file/i.test(messageOf(caught, "")) ? "missing" : "unread"); });
    return () => { cancelled = true; };
  }, [path]);
  if (!path) return <p className="doc-inline-empty">No {label} yet. Ask Agy to draft the application.</p>;
  if (failed === "missing" && missing) return <p className="doc-inline-empty">{missing}</p>;
  if (failed) return <p className="doc-inline-empty">The {label} could not be read.</p>;
  if (!preview || preview.relativePath !== path) return <p className="doc-inline-empty">Reading the {label}…</p>;
  return <div className="doc-inline"><DocumentView key={`${preview.relativePath}:${preview.modifiedAt}`} preview={preview} isBaseResume={false} exportHere={false} lineNotes={lineNotes} onExported={() => undefined} onSaved={async (saved) => setPreview(saved)} /></div>;
}

/**
 * Edit details (#114): correct the company, title, location, work setup, or pay the app read from the posting. Saved to
 * the job's `.sensei/job-overrides.json`; a blank field goes back to what the posting says.
 */
function EditJobDetails({ job, onClose, onSaved }: { job: JobFolderSummary; onClose: () => void; onSaved: (job: JobFolderSummary) => void }) {
  type Form = { company: string; title: string; location: string; workMode: string; min: string; max: string; currency: string; period: "year" | "month" | "hour" };
  const [form, setForm] = useState<Form | null>(null);
  // What the form opened with (the job's current details) and the corrections already saved: a field the user doesn't
  // change keeps its saved correction (or none), so the posting still decides it (#203).
  const [start, setStart] = useState<{ form: Form; saved: Awaited<ReturnType<typeof window.sensei.jobs.getOverrides>> } | null>(null);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState("");
  useEffect(() => {
    void window.sensei.jobs.getOverrides(job.id).then((saved) => {
      const pay = saved.pay ?? job.role?.payRange ?? null;
      const initial: Form = {
        company: saved.company ?? job.company ?? "", title: saved.title ?? job.title ?? "", location: saved.location ?? job.location ?? "",
        workMode: saved.workMode ?? job.role?.workMode ?? "",
        min: pay?.min != null ? String(Math.round(pay.min)) : "", max: pay?.max != null ? String(Math.round(pay.max)) : "", currency: pay?.currency ?? "USD", period: pay?.period ?? "year",
      };
      setStart({ form: initial, saved });
      setForm(initial);
    }).catch((caught) => setProblem(messageOf(caught, "The details could not be read.")));
  }, [job.id]);
  useUnsavedEdits(Boolean(form && start) && JSON.stringify(form) !== JSON.stringify(start?.form), onClose);
  if (!form) return problem ? <p className="inline-error" role="alert">{problem}</p> : null;
  const set = (key: keyof NonNullable<typeof form>) => (event: { target: { value: string } }) => setForm({ ...form, [key]: event.target.value });
  // Pay is typed as digits and shown formatted ("$120,000"), in the form's currency.
  const digits = (value: string) => value.replace(/[^0-9]/g, "").replace(/^0+(?=\d)/, "");
  const money = (value: string) => value ? `${PAY_SYMBOLS[form.currency.toUpperCase()] ?? ""}${Number(value).toLocaleString("en-US")}${PAY_SYMBOLS[form.currency.toUpperCase()] ? "" : ` ${form.currency.toUpperCase()}`}` : "";
  const number = (value: string) => { const parsed = Number(value.replace(/[^0-9.]/g, "")); return value.trim() && Number.isFinite(parsed) ? parsed : null; };
  async function save() {
    if (!form || !start) return;
    setSaving(true);
    setProblem("");
    try {
      const min = number(form.min);
      const max = number(form.max);
      const changed = (key: keyof Form) => form[key] !== start.form[key];
      const payChanged = changed("min") || changed("max") || changed("currency") || changed("period");
      onSaved(await window.sensei.jobs.saveOverrides(job.id, {
        company: changed("company") ? form.company : start.saved.company ?? "",
        title: changed("title") ? form.title : start.saved.title ?? "",
        location: changed("location") ? form.location : start.saved.location ?? "",
        workMode: !changed("workMode") ? start.saved.workMode : form.workMode === "remote" || form.workMode === "hybrid" || form.workMode === "onsite" ? form.workMode : null,
        pay: !payChanged ? start.saved.pay : min !== null || max !== null ? { min, max, currency: form.currency || "USD", period: form.period } : null,
      }));
    } catch (caught) { setProblem(messageOf(caught, "The details could not be saved.")); } finally { setSaving(false); }
  }
  return <section className="job-details-form" aria-label="Edit job details">
    <div className="job-details-grid">
      <label><span>Company</span><input value={form.company} onChange={set("company")} placeholder="Not in the posting" /></label>
      <label><span>Title</span><input value={form.title} onChange={set("title")} placeholder="Not in the posting" /></label>
      <label><span>Location</span><input value={form.location} onChange={set("location")} placeholder="Not in the posting" /></label>
      <label><span>Work setup</span><select value={form.workMode} onChange={set("workMode")}><option value="">Not in the posting</option><option value="remote">Remote</option><option value="hybrid">Hybrid</option><option value="onsite">On-site</option></select></label>
      <label><span>Pay from</span><input inputMode="numeric" value={money(form.min)} onChange={(event) => setForm({ ...form, min: digits(event.target.value) })} placeholder="Not in the posting" /></label>
      <label><span>Pay to</span><input inputMode="numeric" value={money(form.max)} onChange={(event) => setForm({ ...form, max: digits(event.target.value) })} placeholder="Not in the posting" /></label>
      <label><span>Currency</span><select value={form.currency} onChange={set("currency")}>{[...new Set([...Object.keys(PAY_SYMBOLS), form.currency])].map((code) => <option key={code} value={code}>{code}</option>)}</select></label>
      <label><span>Per</span><select value={form.period} onChange={set("period")}><option value="year">Year</option><option value="month">Month</option><option value="hour">Hour</option></select></label>
    </div>
    {problem && <p className="inline-error" role="alert">{problem}</p>}
    <div className="job-details-actions">
      <button className="btn-primary" disabled={saving} onClick={() => void save()}>{saving ? "Saving…" : "Save details"}</button>
      <button className="btn-link" disabled={saving} onClick={onClose}>Cancel</button>
    </div>
  </section>;
}

const STRETCH_LABEL = { low: "low", medium: "medium", high: "high" } as const;
/** What the rating's confidence means, in the words of the rating rubric (rating-rubric.md owns the rule). */
const CONFIDENCE_MEANING: Record<string, string> = {
  high: "How sure the rating is. High: most of the posting's key requirements match your experience directly.",
  medium: "How sure the rating is. Medium: your experience matches some key requirements directly and others only in part.",
  low: "How sure the rating is. Low: your experience for the core requirements is mostly related work, not the same work, or unclear.",
};
const STRETCH_LEVEL = ["As evidence", "Reworded", "Framed stronger", "Not supported"] as const;

/** How far the drafts reach past the evidence: shown beside fit, never part of it. */
function StretchSummary({ stretch }: { stretch: NonNullable<JobFolderSummary["stretch"]> }) {
  return <details className={`stretch-summary is-${stretch.level}`}>
    <summary title={theirWords("How far the resume and letter reach past your evidence. Open for the lines.")}>Stretch {STRETCH_LABEL[stretch.level]}, {stretch.tailoredPercent}% of the resume tailored</summary>
    <p className="muted">{theirWords("How far the resume and letter reach past your evidence.")} {stretch.counts.unsupported} not supported, {stretch.counts.framed} framed stronger, {stretch.counts.reworded} reworded, {stretch.counts.asEvidence} as the evidence says.</p>
    {stretch.top.length > 0 && <ul className="stretch-lines">{stretch.top.map((line) => <li key={line.text}><span className="stretch-tag">{STRETCH_LEVEL[line.level]}</span> {line.text.replace(/[*_`]/g, "")}<span className="muted"> ({line.artifact === "resume" ? "resume" : "letter"}) {line.reason}</span></li>)}</ul>}
  </details>;
}

/** The must-haves in one line, gaps first: "3 of 9 must-haves to learn", "1 blocker and 2 to learn, of 9 must-haves". */
export function mustHaveLine(mustHaves: Array<{ status: string }>): string {
  const count = (status: string) => mustHaves.filter((item) => item.status === status).length;
  const [blockers, learn, total] = [count("blocker"), count("learnable"), mustHaves.length];
  if (!blockers && !learn) return total === 1 ? "The one must-have is met" : `All ${total} must-haves met`;
  if (blockers && learn) return `${plural(blockers, "blocker")} and ${learn} to learn, of ${plural(total, "must-have")}`;
  return blockers ? `${plural(blockers, "blocker")} in ${plural(total, "must-have")}` : `${learn} of ${plural(total, "must-have")} to learn`;
}

/** How well the candidate fits, as one list with the gaps first; what is met is one line that opens (U208). */
function FitPanel({ job }: { job: JobFolderSummary }) {
  if (job.rating === null) return <Panel title="Fit" className="fit-panel"><p className="muted">{job.hasApplicationMaterials ? "Not rated yet." : "Rated when the job is drafted."}</p></Panel>;
  const score = jobSettingsScore(job.settingsScore);
  const gate = score.behavior.fit.gate;
  const listed = new Set(job.mustHaves.map((item) => item.requirement.toLowerCase()));
  // These come from the whole evaluation, not the must-have list, so with must-haves shown they say so (U207).
  const gaps = (job.requirementGaps.length ? job.requirementGaps : job.ratingGaps.filter((item) => !/^none\b/i.test(item)).map((item) => item.replace(/^(?:must|req):\d+\s*/i, ""))).filter((gap) => !listed.has(gap.toLowerCase())).slice(0, 6);
  const of = (status: string) => job.mustHaves.filter((item) => item.status === status).map((item) => item.requirement);
  const met = job.mustHaves.length ? of("met") : job.ratingHighlights.slice(0, 4);
  const rows = (items: string[], tone: "blocker" | "learnable" | "met", mark: string, says: string) => items.map((text): AskedRow => ({ id: `${says}:${text}`, text, tone, mark, says }));
  return <Panel title="Fit" className="fit-panel">
    <p className="fit-line"><strong className="tabular">{job.rating.toFixed(1)}</strong> <span className="muted">of 5, {job.rating >= gate ? "at or above your bar" : `below your bar of ${gate.toFixed(1)}`}</span></p>
    {job.mustHaves.length > 0 && <p className="fit-needs">{mustHaveLine(job.mustHaves)}</p>}
    <AskedList key={job.id} rows={[...rows(of("blocker"), "blocker", "✕", "Blocker"), ...rows(of("learnable"), "learnable", "○", "To learn"), ...rows(gaps, "learnable", "○", "Gap"), ...rows(met, "met", "✓", "Met")]} />
    <div className="fit-foot">
      {job.ratingConfidence && <span title={CONFIDENCE_MEANING[job.ratingConfidence]}>{job.ratingConfidence[0]!.toUpperCase()}{job.ratingConfidence.slice(1)} confidence</span>}
      {/* Agy's settings when these drafts were made: a detail of the fit, not a header fact (#221). */}
      {job.hasApplicationMaterials && <span title={`Agy's settings when these drafts were made: ${score.score} of 100. Higher means more lenient.`}>Settings {settingsScoreLabel(score)} <button className="btn-link" onClick={openAgyBehavior}>See the settings</button></span>}
      {job.stretch && <StretchSummary stretch={job.stretch} />}
    </div>
  </Panel>;
}

type AskedRow = { id: string; text: string; tone: "blocker" | "learnable" | "met" | "open"; mark: string; says: string };
/** How many requests stand open; the rest is behind one button (#789). */
const FIRST_ASKED = 5;
/** How many rows show at first: a button is worth it only when it hides three or more. */
export const firstAsked = (rows: number, asks: number): number => { const first = Math.max(FIRST_ASKED, asks); return rows - first < 3 ? rows : first; };
/** What the posting asks for, each with its mark: those to look at first, then Show all. */
function AskedList({ rows, under }: { rows: AskedRow[]; under?: (row: AskedRow) => React.ReactNode }) {
  const [all, setAll] = useState(false);
  // A row with a question under it is never hidden.
  const asks = rows.filter((row) => under?.(row));
  const shown = all ? rows : [...asks, ...rows.filter((row) => !asks.includes(row))].slice(0, firstAsked(rows.length, asks.length));
  if (!rows.length) return null;
  return <><ul className="fit-list">{shown.map((row) => <li key={row.id} className={`is-${row.tone}`}><span aria-hidden="true">{row.mark}</span><span>{row.says && <span className="sr-only">{row.says}: </span>}{row.text}{under?.(row)}</span></li>)}</ul>
    {rows.length > shown.length || all && firstAsked(rows.length, asks.length) < rows.length ? <button className="btn-link" aria-expanded={all} onClick={() => setAll(!all)}>{all ? "Show fewer" : `Show all ${rows.length}`}</button> : null}</>;
}

/** Before a draft: what the posting asks for, and once for a tool the files don't show, whether it was used (#733). */
function AskedPanel({ job, path }: { job: JobFolderSummary; path: string | null }) {
  const posting = usePostingReading(path);
  const tools = useToolNotes(FEATURES.profileQuestions && path && !isArchived(job) ? job.id : null, posting);
  // The duties stand in The job already; one is listed here only when it has a question under it.
  const asked = (posting?.requirements ?? []).filter((item) => item.kind !== "responsibility" || tools.notes.some((note) => note.requestId === item.id));
  if (!asked.length) return null;
  return <Panel title="Requirements" className="fit-panel">
    <AskedList key={job.id} rows={asked.map((item) => ({ id: item.id, text: item.text, tone: "open", mark: "·", says: "" }))} under={(row) => {
      const notes = tools.notes.filter((note) => note.requestId === row.id);
      return notes.length ? <ToolNotes jobId={job.id} notes={notes} onAnswered={tools.reload} /> : null;
    }} />
  </Panel>;
}

/** Where this application stands, in one thin line (#547, U196, U208): what is done, and what each other step still needs. */
function JobProgress({ steps, onChecks, onPdfs }: { steps: JobStep[]; onChecks: () => void; onPdfs: () => void }) {
  return <ol className="job-progress" aria-label="Application progress">
    {steps.map((step) => {
      const open = step.id === "checked" && !step.done ? onChecks : step.id === "pdf" && (step.done || step.note === "out of date") ? onPdfs : null;
      return <li key={step.id} className={step.fix ? "is-fix" : step.done ? "is-done" : step.now ? "is-now" : ""} aria-current={step.now ? "step" : undefined}>
        {step.done && <><span aria-hidden="true">✓ </span><span className="sr-only">Done: </span></>}<span className="job-progress-label">{step.label}</span>{step.note && <>, {open ? <button className="btn-link" onClick={open}>{step.note}</button> : step.note}</>}
      </li>;
    })}
  </ol>;
}

/** How many form questions only the user can answer; the Questions tab's badge. */
function useQuestionsWaiting(jobId: string | null): number {
  const [found, setFound] = useState<{ jobId: string; count: number } | null>(null);
  useEffect(() => {
    if (!jobId) return;
    let cancelled = false;
    const read = (state: QuestionsState | null) => { if (!cancelled) setFound({ jobId, count: state?.questions.filter((question) => needsYou(question, state.answers.find((answer) => answer.id === question.id))).length ?? 0 }); };
    void window.sensei.questions.get(jobId).then((result) => read(result.state)).catch(() => undefined);
    const stop = window.sensei.questions.onUpdated((updated, next) => { if (updated === jobId) read(next); });
    return () => { cancelled = true; stop(); };
  }, [jobId]);
  return found && found.jobId === jobId ? found.count : 0;
}

/** "San Francisco, CA (Remote / Telecommute - United States)" → "San Francisco, CA · Remote"; the full text is the
 * tooltip (U82). */




function ArtifactTable({ files, onSelect, empty }: { files: FileTreeNode[]; onSelect: (path: string) => void; empty: string }) {
  if (!files.length) return <p className="dashboard-empty-copy">{empty}</p>;
  return <div className="artifact-table" role="table" aria-label="Workspace files"><div className="artifact-table-row is-heading" role="row"><span role="columnheader">Document</span><span role="columnheader">Type</span><span role="columnheader">Updated</span><span /></div>{files.map((file) => <button className="artifact-table-row" role="row" key={file.relativePath} onClick={() => onSelect(file.relativePath)}><span role="cell"><strong>{displayJobName(file.name.replace(/\.[^.]+$/, ""))}</strong><small>{file.relativePath}</small></span><span role="cell">{fileTypeLabel(file)}</span><span role="cell">{file.modifiedAt ? formatRelativeDate(file.modifiedAt) : "—"}</span><span role="cell">Open</span></button>)}</div>;
}

function fileTypeLabel(file: FileTreeNode): string {
  if (file.name.toLowerCase().endsWith(".md")) return "Markdown";
  return file.fileType === "docx" ? "Document" : file.fileType ? file.fileType.toUpperCase() : "File";
}



/** Plain titles for the checker's codes (U137): one group per kind, so nobody reads codes or the same line twice. */
const ISSUE_KINDS: Array<[RegExp, string]> = [
  [/GROUNDING/, "Lines your evidence doesn't clearly back"],
  [/PLAN_MISMATCH|DENSITY/, "Resume length differs from your base resume"],
  [/SINGLE_INSTANCE/, "Lines about one time"],
  [/CONFIDENTIAL_NAME/, "Private client or partner names"],
  [/RESUME_CONTENT_INVALID/, "Resume doesn't match your base resume"],
  [/OLD_CONTACT/, "Old contact details"],
  [/EDITED_BY_USER/, "Parts you changed yourself"],
  [/COVER_/, "Cover letter"],
  [/FIT_|EVALUATION/, "Fit evaluation"],
  [/ATS/, "PDF text for applicant systems"],
  // The draft's own records, each named by what is wrong (U207): a bare "Draft files" with a count said nothing.
  [/MANIFEST_STALE|CANONICAL_BASELINE_STALE/, "Career files changed after drafting"],
  [/RUN_STOPPED/, "Draft run stopped before it finished"],
  [/VALIDATION_BUDGET/, "Agy's check on this draft is used up"],
  // These compare the draft's record IDs (run, snapshot, evidence map), never line text, so only a new draft fixes them.
  [/RUN_|SNAPSHOT_|INPUT_|JOB_ID_|EVIDENCE_MAP_MISMATCH|CANONICAL_BASELINE_(?!MISSING)/, "This draft's records are out of step. Draft it again"],
  // The evidence map is missing: the drafts stay reviewable, their lines just weren't machine-checked.
  [/EVIDENCE_MAP_INCOMPLETE/, "Lines weren't checked against your evidence"],
  [/KEYWORDS_MISSING|SKILL_MISSING/, "Keywords the resume leaves out"],
  [/STALE|MISSING/, "Missing or out-of-date document"],
];
export const issueKind = (code: string) => theirWords(ISSUE_KINDS.find(([pattern]) => pattern.test(code))?.[1] ?? "Other things to check");
const issueWhere = (artifact: string) => /resume/i.test(artifact) ? "Resume" : /cover/i.test(artifact) ? "Cover letter" : /evaluation/i.test(artifact) ? "Evaluation" : null;

/**
 * The last check's findings, grouped by kind (U137, #299): each group is one line with where it is and how many;
 * open it for the affected lines, one per row, with what is wrong and what to do (`findingWords`, #581). Codes are in the
 * tooltip for builders.
 */
/** One reason, said once: the same message with the line-specific names taken out is one reason. */
function reasons(items: ApplicationValidationReport["issues"]): Map<string, ApplicationValidationReport["issues"]> {
  const out = new Map<string, ApplicationValidationReport["issues"]>();
  for (const item of items) { const { what } = findingWords(item); out.set(what, [...(out.get(what) ?? []), item]); }
  return out;
}
const plainLine = (text: string) => text.replace(/\*\*|__|`/g, "").replace(/\s+/g, " ").trim();

/** The stale notice names the career files that changed (U207), so the user knows why a redraft is worth it. */
export function staleCopy(changed: string[]): string {
  const names = [...new Set(changed.map((path) => /(^|\/)original_jd\.\w+$/i.test(path) ? "The posting" : path.split("/").pop() ?? path))];
  if (!names.length) return theirWords("Your career files changed after this draft was written. Draft it again to use them.");
  const list = names.length > 3 ? `${names.slice(0, 3).join(", ")} and ${names.length - 3} more` : names.join(", ");
  return `${list} changed after this draft was written. Draft it again to use ${names.length === 1 ? "it" : "them"}.`;
}

/** A passed check's line. */
export function validatedCopy(issues: ApplicationValidationReport["issues"], sent = false): string {
  // Once applied there is nothing left to do before sending (U208): the findings stay, as notes.
  if (sent) return issues.length ? `Checked. ${plural(issues.filter((issue) => issue.severity !== "error").length || issues.length, "note")} from the last check.` : "Checked.";
  // The same count as the header and the findings below (#581).
  return issues.length ? `Checked, with ${checkCountLabel(0, issues.length)} before you send it.` : "Checked. The check found nothing to look at.";
}

/** What became of the posting's keywords: ones not counted, and skills taken off the resume (#574). */
export function KeywordNotes({ notes }: { notes: string[] }) {
  if (!notes.length) return null;
  return <section className="keyword-notes" aria-label="The posting's keywords"><h3 className="check-band">The posting's keywords</h3><ul>{notes.map((note) => <li key={note}>{note}</li>)}</ul></section>;
}

/** The check's findings under the chip's own words (U207): "N to fix" (errors), then "N to check" (warnings). */
export function CheckIssues({ issues, sent = false }: { issues: ApplicationValidationReport["issues"]; sent?: boolean }) {
  const errors = issues.filter((issue) => issue.severity === "error");
  const warnings = issues.filter((issue) => issue.severity !== "error");
  return <div className="check-issues" aria-label="Findings from the last check">
    {errors.length > 0 && <><h3 className="check-band">{checkCountLabel(errors.length, 0)}</h3><CheckGroups issues={errors} /></>}
    {warnings.length > 0 && <><h3 className="check-band">{sent ? plural(warnings.length, "note") : checkCountLabel(0, warnings.length)}</h3><CheckGroups issues={warnings} /></>}
  </div>;
}

function CheckGroups({ issues }: { issues: ApplicationValidationReport["issues"] }) {
  const groups = new Map<string, ApplicationValidationReport["issues"]>();
  for (const issue of issues) groups.set(issueKind(issue.code), [...(groups.get(issueKind(issue.code)) ?? []), issue]);
  return <>
    {[...groups.entries()].map(([title, items]) => {
      const error = items.some((item) => item.severity === "error");
      const where = [...new Set(items.map((item) => issueWhere(item.artifact)).filter(Boolean))].join(" · ");
      return <details key={title} className={`check-group ${error ? "is-error" : "is-warning"}`}>
        <summary title={[...new Set(items.map((item) => item.code))].join(", ")}><span className="check-dot" aria-hidden="true" /><span className="check-title">{title}</span>{where && <span className="check-where">{where}</span>}<span className="check-count tabular">{items.length}</span></summary>
        <ul>{[...reasons(items).entries()].map(([message, lines]) => <li key={message}>
          <span className="check-reason">{message}</span>
          {lines.some((line) => line.explanation?.sentence) && <ul className="check-lines">{lines.filter((line) => line.explanation?.sentence).map((line, index) => { const text = plainLine(line.explanation!.sentence!); return <li key={index} title={text}>{text}</li>; })}</ul>}
          <small>{findingWords(lines.find((line) => line.severity === "error") ?? lines[0]!).todo}</small>
        </li>)}</ul>
      </details>;
    })}
  </>;
}

function ApplicationHealth({ job, files, status, loading, onStatus, onDraft, onRedraft }: { job: JobFolderSummary; files: FileTreeNode[]; status: ApplicationStatus | null; loading: boolean; onStatus: (status: ApplicationStatus) => void; onDraft?: () => void; /** Draft again on a job already sent: offered, never the next step. */ onRedraft?: () => void }) {
  const jobId = job.id;
  const [validating, setValidating] = useState(false);
  const [message, setMessage] = useState("");
  const [lastReport, setLastReport] = useState<ApplicationValidationReport | null>(null);
  useEffect(() => {
    setMessage("");
    setLastReport(null);
  }, [jobId]);
  async function validate() {
    setValidating(true);
    setMessage("");
    try {
      const report = await window.sensei.jobs.validateApplication(jobId);
      setLastReport(report);
      onStatus(await window.sensei.jobs.getApplicationStatus(jobId));
      const errors = report.issues.filter((issue) => issue.severity === "error").length;
      const warnings = report.issues.filter((issue) => issue.severity === "warning").length;
      setMessage(report.status === "passed" ? `Application is reviewable${warnings ? ` with ${warnings} warning${warnings === 1 ? "" : "s"}` : ""}.` : `${errors} error${errors === 1 ? "" : "s"} and ${warnings} warning${warnings === 1 ? "" : "s"}.`);
    } catch (caught) {
      setMessage(messageOf(caught, "Validation could not run."));
    } finally {
      setValidating(false);
    }
  }
  if (loading) return <section className="application-health is-loading"><span>Reading application health…</span></section>;
  if (!status) return null;
  const issues = lastReport?.issues ?? status.validation?.issues ?? [];
  const footprint = status.footprint;
  const sent = effectiveStatus(job) !== "saved";
  const hasEvaluation = files.some((file) => file.name.toLowerCase() === "evaluation.md");
  const hasResume = files.some((file) => /resume\.md$/i.test(file.name));
  const hasCoverLetter = files.some((file) => file.name.toLowerCase() === "cover_letter.md");
  const recommendedAction = !hasEvaluation ? "Review the saved job description" : !hasResume || (FEATURES.coverLetters && !hasCoverLetter) ? "Finish application drafts" : status.state === "validated" ? "Review and export submission PDFs" : "Review the generated application and warnings";
  const validationLabel = validating
    ? "Validating…"
    : lastReport === null
      ? "Validate application"
      : lastReport.status !== "passed"
        ? "Needs review"
        : lastReport.issues.some((issue) => issue.severity === "warning")
          ? "Review warnings"
          : "Validated";
  const stateCopy: Record<ApplicationStatus["state"], string> = {
    not_started: "Not started. Ask Agy to evaluate this job first.",
    snapshot_ready: "Evidence gathered. Drafts are not written yet.",
    matched: "Evaluated. Drafts are not written yet.",
    drafted: sent ? "Not checked since it was drafted." : "Drafted. Run a check before you send it.",
    validated: validatedCopy(issues, sent),
    stale: staleCopy(status.changedSources ?? []),
    invalid: "The last check found problems to fix.",
  };
  return <section className={`app-check is-${status.state}`} aria-label="Application check">
    <header className="app-check-head">
      <div><h2>Application check</h2><p>{stateCopy[status.state]}</p></div>
      {/* A stale or never-made draft is fixed by drafting, so Draft is the page's one primary button then (U207). */}
      <div className="app-check-actions">
        {onDraft && <button className="btn-primary" onClick={onDraft}>{status.state === "stale" ? "Draft again" : "Draft application"}</button>}
        {onRedraft && <button className="btn-quiet" onClick={onRedraft}>Draft again</button>}
        <button className={onDraft ? "btn-quiet" : "btn-primary"} disabled={validating} onClick={() => void validate()}>{validating ? "Checking…" : validationLabel === "Validate application" ? "Run check" : validationLabel}</button>
      </div>
    </header>
    {message && <p className="app-check-message" role="status" aria-live="polite">{message}</p>}
    <ul className="app-check-docs" aria-label="Application documents">
      <li className={hasEvaluation ? "is-ready" : ""}><span aria-hidden="true">{hasEvaluation ? "✓" : "○"}</span>Evaluation</li>
      <li className={hasResume ? "is-ready" : ""}><span aria-hidden="true">{hasResume ? "✓" : "○"}</span>Resume</li>
      {FEATURES.coverLetters && <li className={hasCoverLetter ? "is-ready" : ""}><span aria-hidden="true">{hasCoverLetter ? "✓" : "○"}</span>Cover letter</li>}
    </ul>
    {/* When Draft is the primary button it is the next step, so no second "Next" line (U207). */}
    {!onDraft && !sent && <p className="app-check-next"><strong>Next:</strong> {recommendedAction}.</p>}
    {issues.length > 0 && job.hasApplicationMaterials && <CheckIssues issues={issues} sent={sent} />}
    {job.hasApplicationMaterials && <KeywordNotes notes={(lastReport ?? status.validation)?.keywordNotes ?? []} />}
    {/* Fit, strengths, and gaps live in Overview and Evaluation; Checks lists document checks only (#28). */}
    {(lastReport?.ats?.missingFields.length ?? 0) > 0 && <p className="app-check-message">ATS fields to review: {lastReport?.ats?.missingFields.join(", ")}</p>}
    <details className="app-check-details"><summary>Technical details</summary>
    <div className="application-health-facts">
      <span><small>Snapshot</small>{status.snapshotConsistent ? "Pinned" : "Mismatch"}</span>
      <span><small>Manifest</small>{status.manifestCurrent ? "Current" : "Stale"}</span>
      <span><small>Base resume</small>{footprint ? `${footprint.format.toUpperCase()}, ${footprint.status}` : "Not profiled"}</span>
      <span><small>Template lock</small>{status.templateIntegrity.replaceAll("_", " ")}</span>
      <span><small>Resume density</small>{status.resumeBulletCount === null ? "Not drafted" : `${status.resumeBulletCount} bullets, ${status.currentEmployerBulletCount ?? 0} in current role`}</span>
      <span><small>Recent work</small>{status.recentCurrentEmployerBulletCount === null ? "Not audited" : `${status.recentCurrentEmployerBulletCount} evidence-backed`}</span>
      <span><small>Word target</small>{footprint && footprint.targetWordMin !== null && footprint.targetWordMax !== null ? `${footprint.targetWordMin}-${footprint.targetWordMax}` : "Unavailable"}</span>
    </div>
    {(() => {
      const report = lastReport ?? status.validation;
      const ats = report?.ats;
      const keywordClasses = report?.keywordClasses ?? [];
      if (!ats && keywordClasses.length === 0) return null;
      const supported = keywordClasses.filter((item) => item.classification === "supported").length;
      const transferable = keywordClasses.filter((item) => item.classification === "transferable").length;
      const unsupported = keywordClasses.filter((item) => item.classification === "unsupported").length;
      return <div className="application-health-facts application-ats-facts">
        {ats && <span><small>ATS PDF check</small>{ats.status === "passed" ? "Readable · fields found" : ats.status === "not_exported" ? "Not exported" : ats.status === "unavailable" ? "Unavailable" : `${ats.missingFields.length} fields to review`}</span>}
        {keywordClasses.length > 0 && <span><small>Keyword class</small>{supported} supported · {transferable} transferable · {unsupported} unsupported</span>}
      </div>;
    })()}
    </details>
  </section>;
}
