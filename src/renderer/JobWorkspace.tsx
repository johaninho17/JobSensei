import { useEffect, useMemo, useRef, useState } from "react";
import { formatElapsed } from "../shared/duration";
import { FitRing } from "./BentoPrimitives";
import { CompanyMark, DetailColumns, Panel, PropertyList } from "./Templates";
import { jobSettingsScore, settingsScoreLabel } from "../shared/agy-behavior";
import { DEFAULT_PDF_TEXT_SIZE, INTERVIEW_ROUNDS, OUTCOME_RESULTS, TRACKER_STATUSES, type InterviewEvent, type InterviewRoundKind, type JobOutcome, type JobTrackerUpdate, type TrackerStatus, type ApplicationStatus, type ApplicationValidationReport, type FilePreview, type FileTreeNode, type InterviewOverview, type JobFolderSummary, type PdfTextSize, type QuestionsState, type FramingLine, type ApplicationQuestion, type QuestionAnswer } from "../shared/schemas";
import { factExample, factLabel, isBlankFact } from "../shared/profile-answers";
import { EditableLine, useFieldEdits } from "./EditableLine";
import { overrideLabel } from "../shared/job-overrides";
import { locationLine } from "../shared/posting-fields";
import { PostingSections, usePostingReading } from "./PostingReading";
import { PAY_SYMBOLS, normalPayText } from "../shared/pay";
import { TRACKER_LABELS, effectiveAppliedAt, effectiveStatus, draftedLabel, isArchived } from "../shared/tracker";
import { DRAFT_ACTION_ID, type JobAction } from "./job-actions";
import { markdownHtml } from "./markdown";
import { postingReading } from "../shared/posting-reading";
import { InterviewView, RoundLine } from "./InterviewView";
import { findingWords } from "../shared/check-wording";
import { RECORDED_LABELS, dayWords, interviewSteps, interviewsOpen, openingStep, stepWhen } from "../shared/interview-progress";
import { useNarrowPage } from "./shell-layout";
import { SubTabPanel, SubTabs } from "./SubTabs";
import { DropArea } from "./DropArea";
import { readSession, useUiState, writeSession } from "./ui-state";
import { ReviewPanel } from "./Review";
import type { BulletChange, ResumeChanges } from "../shared/resume-changes";
import { TagEditor } from "./JobOrganize";
import { type JobWorkspaceTab, FitBadge, checkCountLabel, TrackerPill, displayJobName, fileNodes, findNode, formatJobDate, formatRelativeDate, messageOf, plural, toast } from "./app-shared";
import { DocumentView, PdfChip, PdfTextSizeSelect, documentsChanged, pdfsCreated, saveDocumentPdf, usePdfFreshness } from "./Documents";
import { askConfirm } from "./confirm";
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

export function JobWorkspaceDashboard({ evaluationRequest, onOpenJobs, job, status, applicationLoading, overview: loadedOverview, interviewLoading: overviewLoading, jobTree, jobActions, onStatus, onSelect, activeTab, activeRoundId, onNavigate, onInsertPrompt, onUpdateTracker, onJobChanged, onJobRenamed }: { evaluationRequest?: { jobId: string; at: number } | null; onOpenJobs?: () => void; job: JobFolderSummary; status: ApplicationStatus | null; applicationLoading: boolean; overview: InterviewOverview | null; interviewLoading: boolean; jobTree: FileTreeNode[]; jobActions: JobAction[]; onStatus: (status: ApplicationStatus) => void; onSelect: (path: string, anchor?: string) => void; activeTab: JobWorkspaceTab; activeRoundId?: string; onNavigate: (jobId: string, tab: JobWorkspaceTab, roundId?: string) => void; onInsertPrompt: (action: Pick<JobAction, "prompt" | "label">) => void; onUpdateTracker: (update: JobTrackerUpdate) => Promise<void>; onJobChanged: (job: JobFolderSummary) => void; onJobRenamed?: (oldId: string, job: JobFolderSummary) => void }) {
  const pageRef = useRef<HTMLElement>(null);
  const narrowPage = useNarrowPage(pageRef);
  const [editingDetails, setEditingDetails] = useState(false);
  const [renameError, setRenameError] = useState<string | null>(null);
  const trackerStatus = effectiveStatus(job);
  const files = useMemo(() => {
    const root = findNode(jobTree, `jobs/${job.id}`);
    return root ? fileNodes([root]).filter((node) => !node.relativePath.includes("/.sensei/")) : [];
  }, [jobTree, job.id]);
  const applicationFiles = files.filter((file) => /evaluation|resume|cover_letter|original_jd/i.test(file.name));
  const resumeMarkdown = files.find((file) => /_Resume\.md$/i.test(file.name)) ?? files.find((file) => /resume\.md$/i.test(file.name));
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
  const steps = useMemo(() => interviewSteps(overview, job.tracker?.interviews ?? [], interviewsOpen(job)), [overview, job]);
  // The line at the top shows the job's rounds, not the application's steps (#587): always while interviewing, once the
  // application is sent if there is a round or a recorded interview (#590), and on the Interview tab of any job, where it is how you change rounds.
  const showRounds = FEATURES.interviews && (trackerStatus === "interviewing" || trackerStatus === "offer" ? interviewLoading || steps.length > 0 : steps.length > 0 && (trackerStatus === "applied" || activeTab === "interview"));
  const openStep = activeTab === "interview" ? openingStep(steps, activeRoundId, overview?.currentRoundId) : null;
  /** The round page puts its one main button on the title line, in place of the job's next step. */
  const [actionSlot, setActionSlot] = useState<HTMLElement | null>(null);
  const [next, ...more] = jobActions;
  const redraft = jobActions.find((action) => action.id === DRAFT_ACTION_ID);
  // After a run: the most important warnings from the last check, errors first.
  // A job with no drafts has nothing to check, and a rejected, withdrawn or archived one is over: neither shows check
  // counts (U207). The checks page still lists the findings of a closed job that has drafts.
  const allIssues = job.hasApplicationMaterials && !isArchived(job) ? status?.validation?.issues ?? [] : [];
  const errorCount = allIssues.filter((issue) => issue.severity === "error").length;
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
  function openChecks() { setAppView("checks"); onNavigate(job.id, "application"); }
  // The posting and the evaluation open inside the job page (Application tab), keeping the header and tabs (#21).
  function openAppView(view: ApplicationView) { setAppView(view); onNavigate(job.id, "application"); }
  // Compare with base (#550, U198): the resume or letter against the base it started from, in place of the document.
  const [comparing, setComparing] = useUiState<boolean>(`job:${job.id}:compare`, false);
  const [letterChanges, setLetterChanges] = useState<ResumeChanges | null>(null);
  useEffect(() => {
    let cancelled = false;
    if (!coverLetterMarkdown) { setLetterChanges(null); return; }
    void window.sensei.jobs.letterChanges(job.id).then((next) => { if (!cancelled) setLetterChanges(next); }).catch(() => { if (!cancelled) setLetterChanges(null); });
    return () => { cancelled = true; };
  }, [job.id, coverLetterMarkdown?.relativePath, comparing]);
  const view: ApplicationView = appView === "changes" ? "resume" : appView === "evaluation" ? "checks" : appView;
  const compareChanges = view === "resume" ? resumeChanges : view === "letter" ? letterChanges : null;
  const showCompare = activeTab === "application" && compareChanges !== null && (view === "resume" || view === "letter");
  // The fit ring opens Checks and fit at the fit (#550).
  useEffect(() => { if (activeTab === "application" && appView === "evaluation") document.getElementById("job-fit")?.scrollIntoView({ block: "start" }); }, [activeTab, appView]);
  // One tab row (U89, U195): the documents you work on are plain tabs; the pages you look up (Checks and fit, the
  // Posting) sit in one More menu (#550, U199). A tab or item shows only when there is something in it.
  type JobTabItem = { id: string; label: string; count?: number | null; tab: JobWorkspaceTab; view?: ApplicationView; more?: string };
  const tabItems: JobTabItem[] = [
    { id: "overview", label: "Overview", tab: "overview" },
    ...(FEATURES.candidates && resumeMarkdown ? [{ id: "review", label: "Review", tab: "application" as const, view: "review" as const }] : []),
    ...(resumeMarkdown ? [{ id: "resume", label: "Resume", tab: "application" as const, view: "resume" as const }] : []),
    ...(FEATURES.coverLetters && (coverLetterMarkdown || letterSkipped) ? [{ id: "letter", label: "Cover letter", tab: "application" as const, view: "letter" as const }] : []),
    ...(FEATURES.applicationQuestions && job.hasApplicationMaterials ? [{ id: "questions", label: "Questions", tab: "application" as const, view: "questions" as const }] : []),
    ...(job.hasApplicationMaterials || allIssues.length || evaluation ? [{ id: "checks", label: "Checks and fit", count: allIssues.length || null, tab: "application" as const, view: "checks" as const, more: "What the last check found, and how well you fit" }] : []),
    ...(jobDescription ? [{ id: "posting", label: "Posting", tab: "application" as const, view: "posting" as const, more: "The job posting as it was saved" }] : []),
    ...(FEATURES.interviews ? [{ id: "interview", label: "Interview", count: rounds.length || null, tab: "interview" as const }] : []),
    // A narrow page keeps its tabs on one row (U211).
    { id: "files", label: "Files", count: files.length, tab: "files", ...(narrowPage ? { more: "Everything saved for this job" } : {}) },
  ];
  const isActive = (item: JobTabItem) => item.tab === activeTab && (item.tab !== "application" || item.view === view);
  const anyActive = tabItems.some(isActive);
  const documents: Array<[string, FileTreeNode | undefined]> = [["Job description", jobDescription], ["Evaluation", evaluation], ["Resume", resumeMarkdown], ["Cover letter", coverLetterMarkdown]];
  return <section className="job-page" ref={pageRef}>
    <header className="job-head">
      <div className="job-head-text">
        {/* Breadcrumb, title, and the one primary action on the title's line (#225; Attune reference). */}
        <nav className="job-head-crumbs" aria-label="Breadcrumb">{onOpenJobs ? <button className="btn-link" onClick={onOpenJobs}>Jobs</button> : <span>Jobs</span>}<span aria-hidden="true">/</span><span className="job-head-company">{job.company ?? displayJobName(job.name)}</span></nav>
        <div className="job-head-title">
          <div className="job-head-name">
            <CompanyMark name={job.company ?? displayJobName(job.name)} size="l" />
            <h1>{job.title ?? "Role not recorded"}</h1>
          </div>
            {/* The next step is a split button at the right of the title line: the page's one primary action (#221, #225). */}
            {openStep && <span className="job-head-action" ref={setActionSlot} />}
            {!openStep && next?.recommended && trackerStatus !== "rejected" && trackerStatus !== "withdrawn" && <span className="next-split job-head-action" role="group" aria-label="Next step">
              <button className="btn-primary" title={`Sends this request to Agy for ${job.company ?? displayJobName(job.name)}, ${job.title ?? "this job"}.`} onClick={() => onInsertPrompt(next)}><span className="next-split-label">Next</span> {next.label}</button>
              {more.length > 0 && <details className="jobs-more next-split-more"><summary aria-label="Other next steps">▾</summary><div className="jobs-more-menu menu">{more.slice(0, 6).map((action) => <button key={action.id} className="menu-item" onClick={() => onInsertPrompt(action)}>{action.label}</button>)}</div></details>}
            </span>}
        </div>
        <div className="job-head-meta">
          <label className={`tracker-select is-${trackerStatus}`}><span className="sr-only">Application status</span><select value={trackerStatus} onChange={(event) => void onUpdateTracker({ status: event.target.value as TrackerStatus })}>{TRACKER_STATUSES.map((value) => <option key={value} value={value}>{value === "saved" && job.hasApplicationMaterials ? draftedLabel() : TRACKER_LABELS[value]}</option>)}</select></label>
          {job.rating !== null && (evaluation
            ? <button className="job-head-fit" title={`Fit ${job.rating.toFixed(1)} of 5 · open the evaluation`} aria-label={`Fit ${job.rating.toFixed(1)} of 5, open the evaluation`} onClick={() => openAppView("evaluation")}><FitRing rating={job.rating} size={36} /></button>
            : <span className="job-head-fit" title={`Fit ${job.rating.toFixed(1)} of 5`}><FitRing rating={job.rating} size={36} /></span>)}
          {locationLine(job.location, job.role?.workMode ?? null) && <span>{locationLine(job.location, job.role?.workMode ?? null)}</span>}
          {/* The last check's result is a count you can open, not a sentence (U89). */}
          {allIssues.length > 0 && <button className={`check-chip ${allIssues.some((issue) => issue.severity === "error") ? "is-error" : ""}`} title="From the last check of this application" onClick={openChecks}>{checkCountLabel(errorCount, allIssues.length - errorCount)}</button>}
          {/* One PDFs control in the header line, so the tab row stays one line (U89). */}
          {resumeMarkdown && <JobPdfExportButton jobId={job.id} resumePath={resumeMarkdown.relativePath} coverLetterPath={coverLetterMarkdown?.relativePath ?? null} />}
          {/* Added date, corrected fields, and Edit details live in the header's menu (U82). */}
          <details className="jobs-more job-head-more">
            <summary aria-label="Job details">⋯</summary>
            <div className="jobs-more-menu menu">
              <p className="menu-note">Added {formatJobDate(job.createdAt)}</p>
              {/* A new posting of a role you had before gets its own job; this opens the earlier one (#456). */}
              {job.earlierJobId && <button className="menu-item" onClick={(event) => { (event.currentTarget.closest("details") as HTMLDetailsElement | null)?.removeAttribute("open"); onNavigate(job.earlierJobId!, "overview"); }}>Open the earlier posting</button>}
              {job.editedFields.length > 0 && <p className="menu-note job-edited" title="You corrected these; re-reading the posting never changes them.">Edited: {job.editedFields.map((field) => overrideLabel(field).toLowerCase()).join(", ")}</p>}
              {!editingDetails && <button className="menu-item" onClick={(event) => { (event.currentTarget.closest("details") as HTMLDetailsElement | null)?.removeAttribute("open"); setEditingDetails(true); }}>Edit details</button>}
              {/* After a corrected company or title, the folder and resume file can follow it (#115). */}
              {onJobRenamed && job.editedFields.some((field) => field === "company" || field === "title") && <button className="menu-item" onClick={(event) => {
                (event.currentTarget.closest("details") as HTMLDetailsElement | null)?.removeAttribute("open");
                void window.sensei.jobs.renameFolder(job.id).then((next) => onJobRenamed(job.id, next), (error: unknown) => setRenameError(error instanceof Error ? error.message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, "") : String(error)));
              }}>Rename folder to match</button>}
              <button className="menu-item" onClick={(event) => { (event.currentTarget.closest("details") as HTMLDetailsElement | null)?.removeAttribute("open"); void onUpdateTracker({ archivedAt: job.tracker?.archivedAt ? null : localDay() }); }}>{job.tracker?.archivedAt ? "Unarchive" : "Archive"}</button>
            </div>
          </details>
        </div>
      </div>
    </header>
    {renameError && <p className="inline-error" role="alert">{renameError}</p>}
    {editingDetails && <EditJobDetails job={job} onClose={() => setEditingDetails(false)} onSaved={(next) => { onJobChanged(next); setEditingDetails(false); }} />}
    {showRounds ? interviewLoading ? <div className="round-line" aria-busy="true" /> : <RoundLine steps={steps} currentId={openStep?.id ?? null} onSelect={navigateRound} onAdd={steps.some((step) => step.round?.status === "planned") || ["offer", "rejected", "withdrawn"].includes(trackerStatus ?? "") ? undefined : () => onInsertPrompt({ prompt: `Prepare ${job.company ?? job.name} ${job.title ?? ""} next interview round (job: ${job.id})`.replace(/\s+/g, " "), label: "Prepare next round" })} />
      : job.hasApplicationMaterials && trackerStatus !== "rejected" && trackerStatus !== "withdrawn" && <JobProgress jobId={job.id} status={trackerStatus} issues={allIssues.length} errors={errorCount} onChecks={openChecks} />}
    <div className="workspace-tabs-row">
      {/* Plain tabs (U195), then one More menu for the pages you look up (#550, U199). */}
      <nav className="workspace-tabs" role="tablist" aria-label="Job sections">{(() => {
        const go = (item: JobTabItem) => { if (item.view) setAppView(item.view); onNavigate(job.id, item.tab, item.tab === "interview" ? activeRoundId : undefined); };
        const tabButton = (item: JobTabItem) => { const active = isActive(item) || (!anyActive && item.id === "overview"); return <button key={item.id} role="tab" id={`job-tab-${item.id}`} aria-selected={active} className={active ? "is-active" : ""} onClick={() => go(item)}>{item.label}{item.count ? <span>{item.count}</span> : null}</button>; };
        const more = tabItems.filter((item) => item.more);
        return [
          ...tabItems.filter((item) => !item.more).map(tabButton),
          more.length > 0 && <JobMoreMenu key="more" items={more} active={more.find(isActive) ?? null} onPick={go} />,
        ];
      })()}</nav>
      {showCompare && <button className="btn-quiet btn-small compare-toggle" aria-pressed={comparing} title={`Show what changed from your base ${view === "resume" ? "resume" : "cover letter"}`} onClick={() => setComparing(!comparing)}>{comparing ? `Show the ${view === "resume" ? "resume" : "letter"}` : "Compare with base"}{!comparing && compareChanges?.changed ? <span className="count">{plural(compareChanges.changed, "change")}</span> : null}</button>}
    </div>
    {activeTab === "overview" && <div className="job-overview">
      {FEATURES.interviews && (trackerStatus === "rejected" || trackerStatus === "withdrawn" || trackerStatus === "interviewing" || trackerStatus === "offer") && <DebriefPanel job={job} prepared={rounds.filter((round) => round.status !== "planned").length} closed={trackerStatus === "rejected" || trackerStatus === "withdrawn"} onUpdateTracker={onUpdateTracker} onInsertPrompt={onInsertPrompt} />}
      <div className="overview-cols">
        <div className="overview-col">
          <RolePanel job={job} />
        </div>
        <div className="overview-col">
          <section className="panel">
            <h2>Fit</h2>
            {job.rating === null ? <p className="muted">Not rated yet. Ask Agy to evaluate this job.</p> : <>
              {/* The score itself is the header's fit ring (U79); this card explains it. */}
              <p className="fit-score" title={job.ratingConfidence ? CONFIDENCE_MEANING[job.ratingConfidence] : undefined}>{job.ratingConfidence ? `${job.ratingConfidence[0]!.toUpperCase()}${job.ratingConfidence.slice(1)} confidence` : "Rated"}</p>
              {/* Agy's settings when these drafts were made: a detail of the fit, not a header fact (#221). */}
              {job.hasApplicationMaterials && (() => { const score = jobSettingsScore(job.settingsScore); return <span className={`settings-score fit-settings is-${score.band}`} title={`Agy's settings when these drafts were made: ${score.score} of 100 (${settingsScoreLabel(score).split(" ")[1]}). Higher means more lenient. See Agy → Behavior.`}>Settings <strong className="tabular">{score.score}</strong> {settingsScoreLabel(score).split(" ")[1]}</span>; })()}
              {job.stretch && <StretchSummary stretch={job.stretch} />}
              <FitTabs mustHaves={job.mustHaves} gaps={job.requirementGaps.length ? job.requirementGaps : job.ratingGaps.filter((item) => !/^none\b/i.test(item)).map((item) => item.replace(/^(?:must|req):\d+\s*/i, ""))} strengths={job.mustHaves.length === 0 ? job.ratingHighlights.slice(0, 4) : []} />
            </>}
          </section>
          {/* Shown once there are rounds; the Interview tab has the empty state (#223). */}
          {FEATURES.interviews && (interviewLoading || rounds.length > 0) && <section className="panel">
            <h2>Interviews</h2>
            {interviewLoading ? <p className="muted">Reading rounds…</p> : <ol className="round-list">{steps.map((step) => <li key={step.id}>{step.round ? <button className="btn-link" onClick={() => navigateRound(step.id)}>{step.label}</button> : <span>{step.label}</span>}<span className={`round-state is-${step.state}`}>{stepWhen(step)}</span></li>)}</ol>}
          </section>}
          <TrackerPanel job={job} onUpdate={onUpdateTracker} />
        </div>
      </div>
    </div>}
    {activeTab === "application" && <>
      <div role="tabpanel" aria-label="Application document" className="app-doc-panel">
        {FEATURES.candidates && view === "review" && <ReviewPanel job={job} onUpdateTracker={onUpdateTracker} onOpenResume={() => setAppView("resume")} />}
        {view === "resume" && (comparing && resumeChanges ? <ChangesView changes={resumeChanges} base="resume" /> : <DocAlone><FramingLines jobId={job.id} artifact="resume" onReverted={() => setDocVersion((value) => value + 1)} /><DocInline key={docVersion} path={resumeMarkdown?.relativePath ?? null} label="resume" /></DocAlone>)}
        {view === "letter" && (letterSkipped ? <p className="muted doc-skipped">No cover letter: {letterSkipped}</p> : comparing && letterChanges ? <ChangesView changes={letterChanges} base="cover letter" /> : <DocAlone><FramingLines jobId={job.id} artifact="cover-letter" onReverted={() => undefined} /><DocInline path={coverLetterMarkdown?.relativePath ?? null} label="cover letter" /></DocAlone>)}
        {FEATURES.applicationQuestions && view === "questions" && <QuestionsPanel jobId={job.id} />}
        {/* The posting with the facts rail beside it (#551, mock C): fit and must-haves while you read. */}
        {view === "posting" && <DetailColumns main={<PostingView path={jobDescription?.relativePath ?? null} />} rail={<>
          <Panel title="Fit" action={job.rating !== null && (status?.evaluation || evaluation) ? <button className="btn-link" onClick={() => openAppView("evaluation")}>Open</button> : undefined}>
            {job.rating === null ? <p className="muted">Not rated yet.</p> : <p className="peek-fit"><FitBadge rating={job.rating} gate={jobSettingsScore(job.settingsScore).behavior.fit.gate} /> <span className="muted">{job.ratingConfidence ? `${job.ratingConfidence[0]!.toUpperCase()}${job.ratingConfidence.slice(1)} confidence` : "Rated"}</span></p>}
            {job.mustHaves.length > 0 && <ul className="peek-musts">{job.mustHaves.map((item) => <li key={item.requirement} className={`is-${item.status}`}><span className="peek-must-state">{item.status === "met" ? "Met" : item.status === "learnable" ? "Learnable" : "Blocker"}</span>{item.requirement}</li>)}</ul>}
          </Panel>
          <Panel title="Details"><PropertyList rows={[
            { label: "Company", value: job.company ?? displayJobName(job.name) },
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
  if (!changes.changed) return <p className="doc-inline-empty">Every line matches your base {base}.</p>;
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
function FormFactEditor({ jobId, question, answer, disabled, onAnswerAnyway }: { jobId: string; question: ApplicationQuestion; answer: QuestionAnswer; disabled: boolean; onAnswerAnyway?: () => void }) {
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
  const label = answer.factKey ? factLabel(answer.factKey) : "Your answer";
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
    <div className="questions-status"><button className="btn-link" onClick={() => { setEditing(false); void window.sensei.questions.keep(jobId).catch(() => 0).finally(readFile); }}>Done editing</button></div>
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
      const needsYou = skipped && formFact;
      return <li key={question.id} className={`question-card ${question.writeYourself ? "is-yourself" : ""} ${skipped ? "is-skipped" : ""}`}>
        <div className="question-head">
          <h3>{question.label}</h3>
          {question.writeYourself && <span className="fit-chip is-learnable">Write yourself</span>}
          {needsYou ? <span className="fit-chip is-learnable">Needs you</span> : skipped && <span className="fit-chip">Skipped</span>}
          {answer?.source === "profile" && <span className="fit-chip is-met">From your profile</span>}
          {answer?.source === "you" && <span className="fit-chip">Your answer</span>}
          {answer?.source === "bank" && <span className="fit-chip is-met">Saved answer</span>}
        </div>
        {question.writeYourself
          ? <div className="question-notes"><p>The employer asks you to write this one. Notes to draw from:</p><ul>{(answer?.notes ?? []).map((note) => <li key={note}>{note}</li>)}</ul></div>
          : needsYou ? <FormFactEditor jobId={jobId} question={question} answer={answer!} disabled={running} onAnswerAnyway={() => void window.sensei.questions.answerAnyway(jobId, question.id).then(() => setRunning(true))} />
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
      <div className="question-paste-row"><span>{problem || "Answered in the background from your evidence, stories, and the posting; form questions (pay, authorization, dropdowns) come from your profile. The terminal is not used."}</span><button className="btn-primary" disabled={running || !draft.trim()}>Answer</button></div>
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
      onChange={setView}
      tabs={(["application", "interview", "other"] as const).map((id) => ({ id, label: id === "application" ? "Application" : id === "interview" ? "Interview" : "Other", count: files.filter((file) => group(file) === id).length }))}
    />
    <SubTabPanel idPrefix="files" value={view}>
      <section className="panel"><ArtifactTable files={shown} onSelect={setOpenPath} empty="No files in this group." /></section>
      {/* Add files to this job (#548): they land in its files folder, listed under Other. */}
      <DropArea label="Add files to this job" onFiles={(paths) => void addFiles(paths)} onChoose={() => void addFiles()} busy={adding} types="PDF, Word, Markdown or text: notes, the offer, emails you saved" />
      {open && <section className="panel files-preview" aria-label="File preview">
        <div className="files-preview-head"><strong>{open.split("/").pop()}</strong><span><button className="btn-link" onClick={() => onSelect(open)}>Open full view</button> <button className="btn-link" onClick={() => setOpenPath(null)}>Close</button></span></div>
        <DocInline path={open} label="file" />
      </section>}
    </SubTabPanel>
  </>;
}

/** What the job is: research summary or responsibilities, company line, and the facts (computed in role-facts.ts). */
function RolePanel({ job }: { job: JobFolderSummary }) {
  const role = job.role;
  if (!role) return null;
  const points = role.summary.length ? role.summary : role.responsibilities;
  // Pay, work setup, and experience always show: a value, or "Not in the posting" (never a silent gap).
  const notStated = <span className="role-missing">Not in the posting</span>;
  const facts = ([
    // Formatted like everywhere else (#209): pay through formatPay, the place and setup as one line, plus a schedule
    // detail ("3 days in office") only when the posting gives one.
    ["Pay", normalPayText(role.pay) ?? notStated],
    ["Work", [locationLine(job.location, role.workMode), role.workArrangement && /\b(?:day|week|%|travel|hours?)\b/i.test(role.workArrangement) ? role.workArrangement : null].filter(Boolean).join(" · ") || notStated],
    ["Experience", role.experience ?? notStated],
    ["Level", role.seniority ? role.seniority[0]!.toUpperCase() + role.seniority.slice(1) : null],
    ["Travel", role.travel],
    ["Authorization", role.workAuthorization],
    ["Must-haves", role.requiredCount ? `${role.requiredCount} in the posting` : null],
    ["Tools", role.tools.length ? role.tools.slice(0, 8).join(", ") : null],
    ["Posting", role.source ? <a href={role.source} title={role.source}>{role.source.replace(/^https?:\/\/(www\.)?/, "").split("/")[0]}</a> : null],
  ] as Array<[string, React.ReactNode]>).filter((entry) => Boolean(entry[1]));
  return <section className="panel role-panel">
    <h2>Role</h2>
    {role.company && <p className="role-company">{role.company}</p>}
    {points.length > 0 && <ul className="role-points">{points.slice(0, 2).map((point) => <li key={point}>{point}</li>)}</ul>}
    {points.length > 2 && <details className="must-group"><summary>{points.length - 2} more</summary><ul>{points.slice(2).map((point) => <li key={point}>{point}</li>)}</ul></details>}
    {facts.length > 0 && <dl className="role-facts">{facts.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>}
    {role.process.length > 0 && <details className="must-group"><summary>Interview process</summary><ul>{role.process.map((step) => <li key={step}>{step}</li>)}</ul></details>}
  </section>;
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
  function addInterview() {
    const event: InterviewEvent = { round, date: date || null, note: "", source: "user" };
    const events = [...interviews, event];
    void onUpdateTracker({ interviews: events, ...(outcome ? { outcome: { ...outcome, stageReached: furthestOf(events) } } : {}) });
  }
  const company = job.company ?? displayJobName(job.name);
  return <section className="debrief-panel" aria-labelledby="debrief-title">
    <h2 id="debrief-title">What happened? <small>{interviews.length ? `${plural(interviews.length, "interview")} recorded` : prepared ? `Prep for ${plural(prepared, "round")}; record the interviews you actually had` : "Record any interviews you had"}</small></h2>
    {interviews.length > 0 && <ul className="interview-events">{interviews.map((event, index) => <li key={`${event.round}-${index}`}>
      <span>{RECORDED_LABELS[event.round]}</span>{event.date && <span className="muted">{dayWords(event.date)}</span>}
      <button className="btn-link" aria-label={`Remove the ${RECORDED_LABELS[event.round].toLowerCase()} interview`} onClick={() => void onUpdateTracker({ interviews: interviews.filter((_, other) => other !== index) })}>Remove</button>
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
    {interviews.length > 0 && <button className="btn-link" onClick={() => onInsertPrompt({ prompt: `${company} debrief (job: ${job.id})`, label: "Debrief this interview" })}>Ask Agy to debrief</button>}
  </section>;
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
function JobMoreMenu({ items, active, onPick }: { items: Array<{ id: string; label: string; count?: number | null; more?: string }>; active: { id: string } | null; onPick: (item: any) => void }) {
  return <details className={`tab-more${active ? " is-active" : ""}`}>
    <summary role="tab" id="job-tab-more" aria-selected={Boolean(active)} aria-haspopup="menu">More<span aria-hidden="true" className="tab-more-caret">▾</span></summary>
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
  if (editing) return <><div className="posting-view-head"><button className="btn-quiet" onClick={() => setEditing(false)}>Done</button></div><DocInline path={path} label="job posting" /></>;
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

export function DocInline({ path, label }: { path: string | null; label: string }) {
  const [preview, setPreview] = useState<FilePreview | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let cancelled = false;
    setPreview(null);
    setFailed(false);
    if (!path) return;
    void window.sensei.files.preview(path).then((next) => { if (!cancelled) setPreview(next); }).catch(() => { if (!cancelled) setFailed(true); });
    return () => { cancelled = true; };
  }, [path]);
  if (!path) return <p className="doc-inline-empty">No {label} yet. Ask Agy to draft the application.</p>;
  if (failed) return <p className="doc-inline-empty">The {label} could not be read.</p>;
  if (!preview || preview.relativePath !== path) return <p className="doc-inline-empty">Reading the {label}…</p>;
  return <div className="doc-inline"><DocumentView key={`${preview.relativePath}:${preview.modifiedAt}`} preview={preview} isBaseResume={false} exportHere={false} onExported={() => undefined} onDirtyChange={() => undefined} onSaved={async (saved) => setPreview(saved)} /></div>;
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

/**
 * Lines that reach further than the framing setting (#97), as one closed chip above the resume or letter (#195): each
 * line with its reason, Keep, and (when the base resume has a line in the same place) Revert. Nothing shows once every
 * line is decided. The validator decides the lines; this only asks.
 */
function FramingLines({ jobId, artifact, onReverted }: { jobId: string; artifact: FramingLine["artifact"]; onReverted: () => void }) {
  const [lines, setLines] = useState<FramingLine[] | null>(null);
  const [busy, setBusy] = useState("");
  const [problem, setProblem] = useState("");
  useEffect(() => {
    let cancelled = false;
    setLines(null);
    setProblem("");
    void window.sensei.jobs.framingLines(jobId).then((next) => { if (!cancelled) setLines(next); }).catch(() => { if (!cancelled) setLines([]); });
    return () => { cancelled = true; };
  }, [jobId]);
  async function choose(line: FramingLine, choice: "keep" | "revert") {
    setBusy(line.text);
    setProblem("");
    try {
      setLines(await window.sensei.jobs.framingChoice(jobId, line.text, choice));
      if (choice === "revert") onReverted();
    } catch (caught) { setProblem(messageOf(caught, "That didn't work.")); } finally { setBusy(""); }
  }
  const open = (lines ?? []).filter((line) => line.artifact === artifact && !line.kept);
  // Nothing to decide, nothing shown (#195): kept lines need no reminder.
  if (!open.length) return null;
  const plain = (text: string) => text.replace(/[*_`]/g, "");
  // A chip that opens the lines, not a card above the document (U89, Teal's review panel). Closed until asked.
  return <details className="framing-review" aria-label="Lines past your framing setting">
    <summary title={`Further than your framing setting. Keep a line you can explain in an interview${artifact === "resume" ? ", or revert it to your base resume's line" : ""}.`}><span className="check-chip">{plural(open.length, "line")} past your framing setting</span></summary>
    <div className="framing-lines">
      <ul>{open.map((line) => <li key={line.text}>
        <p className="framing-line-text">{plain(line.text)}</p>
        <p className="muted">{line.reason}{line.revertTo ? <> Revert puts back: “{plain(line.revertTo)}”</> : null}</p>
        <div className="framing-line-actions">
          {line.revertTo && <button className="btn-quiet" disabled={Boolean(busy)} onClick={() => void choose(line, "revert")}>{busy === line.text ? "Working…" : "Revert"}</button>}
          <button className="btn-link" disabled={Boolean(busy)} onClick={() => void choose(line, "keep")}>Keep</button>
        </div>
      </li>)}</ul>
      {problem && <p className="inline-error" role="alert">{problem}</p>}
    </div>
  </details>;
}

const STRETCH_LABEL = { low: "Low", medium: "Medium", high: "High" } as const;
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
    <summary title="How far the resume and letter reach past your evidence. Open for the lines."><span className="stretch-label">Stretch: {STRETCH_LABEL[stretch.level]}</span><span className="muted"> · {stretch.tailoredPercent}% of the resume tailored</span></summary>
    <p className="muted">How far the resume and letter reach past your evidence. {stretch.counts.unsupported} not supported, {stretch.counts.framed} framed stronger, {stretch.counts.reworded} reworded, {stretch.counts.asEvidence} as the evidence says.</p>
    {stretch.top.length > 0 && <ul className="stretch-lines">{stretch.top.map((line) => <li key={line.text}><span className="stretch-tag">{STRETCH_LEVEL[line.level]}</span> {line.text.replace(/[*_`]/g, "")}<span className="muted"> ({line.artifact === "resume" ? "resume" : "letter"}) {line.reason}</span></li>)}</ul>}
  </details>;
}

/** The posting's required items as rated, grouped so blockers and learnable gaps are seen first. */
/** Must-haves as one line, with the groups (blockers, to learn, gaps, met) folded away until opened. */
/**
 * The Fit card's lists as tabs built into the card (#226; Attune reference): Blockers, To learn, Met, Gaps, and
 * Strengths when there are no must-haves, each with its count; the active list shows below. Blockers open first.
 */
/** The must-haves line: every must-have is counted once, so the parts add up to the total ("4 of 8 met · 4 to learn"). */
export function mustHaveLine(mustHaves: Array<{ status: string }>): string {
  const count = (status: string) => mustHaves.filter((item) => item.status === status).length;
  return [`${count("met")} of ${mustHaves.length} met`, count("learnable") ? `${count("learnable")} to learn` : "", count("blocker") ? plural(count("blocker"), "blocker") : ""].filter(Boolean).join(" · ");
}

function FitTabs({ mustHaves, gaps = [], strengths = [] }: { mustHaves: JobFolderSummary["mustHaves"]; gaps?: string[]; strengths?: string[] }) {
  const lists: Array<{ id: string; label: string; tone: string; items: string[] }> = [
    { id: "blocker", label: "Blockers", tone: "blocker", items: mustHaves.filter((item) => item.status === "blocker").map((item) => item.requirement) },
    { id: "learnable", label: "To learn", tone: "learnable", items: mustHaves.filter((item) => item.status === "learnable").map((item) => item.requirement) },
    { id: "met", label: "Met", tone: "met", items: mustHaves.filter((item) => item.status === "met").map((item) => item.requirement) },
    // Gaps come from the whole evaluation, not the must-have list, so with must-haves shown they say so (U207).
    { id: "gap", label: mustHaves.length ? "Other gaps" : "Gaps", tone: "gap", items: gaps.slice(0, 6) },
    { id: "strength", label: "Strengths", tone: "met", items: strengths },
  ].filter((list) => list.items.length > 0);
  const [picked, setPicked] = useState<string | null>(null);
  if (!lists.length) return null;
  const active = lists.find((list) => list.id === picked) ?? lists[0]!;
  return <div className="fit-tabs">
    {mustHaves.length > 0 && <p className="must-line"><strong>Must-haves</strong> {mustHaveLine(mustHaves)}</p>}
    <div className="fit-tabs-row" role="tablist" aria-label="Fit details">{lists.map((list) => <button key={list.id} role="tab" aria-selected={list.id === active.id} className={`fit-tab is-${list.tone}`} onClick={() => setPicked(list.id)}><span>{list.label}</span><strong className="tabular">{list.items.length}</strong></button>)}</div>
    <ul className="fit-tabs-list" role="tabpanel" aria-label={active.label}>{active.items.map((item) => <li key={item}>{item}</li>)}</ul>
  </div>;
}

/**
 * Where this application stands (#547, U196): Drafted · Checked · PDF ready · Applied · Interview, each a ✓ when done,
 * the first one not done marked as now. It reads state the page already has and adds no new action: the checks step
 * opens Checks, everything else is done where it lives (the PDF chip, the status picker).
 */
export function jobProgressSteps(input: { issues: number; errors?: number; pdf: "none" | "stale" | "current"; status: string }) {
  const applied = ["applied", "interviewing", "offer"].includes(input.status);
  const interviewing = ["interviewing", "offer"].includes(input.status);
  const steps = [
    { id: "drafted", label: "Drafted", done: true, note: "Resume and letter" },
    { id: "checked", label: "Checked", done: input.issues === 0, // The same words as the check chip in the header.
    note: input.issues === 0 ? "Nothing to check" : checkCountLabel(input.errors ?? 0, input.issues - (input.errors ?? 0)) },
    { id: "pdf", label: "PDF ready", done: input.pdf === "current", note: input.pdf === "current" ? "Drag it into the form" : input.pdf === "stale" ? "Out of date" : "Make it above the resume" },
    { id: "applied", label: "Applied", done: applied, note: applied ? "Sent" : "Mark when sent" },
    { id: "interview", label: "Interview", done: interviewing, note: interviewing ? "In progress" : "Prep when invited" },
  ];
  const now = steps.findIndex((step) => !step.done);
  return steps.map((step, index) => ({ ...step, state: step.done ? "done" as const : index === now ? "now" as const : "later" as const }));
}

function JobProgress({ jobId, status, issues, errors, onChecks }: { jobId: string; status: string; issues: number; errors: number; onChecks: () => void }) {
  const freshness = usePdfFreshness(jobId).filter((item) => item.kind === "resume");
  const pdf = freshness.length === 0 || freshness.some((item) => item.state === "none") ? "none" : freshness.some((item) => item.state === "stale") ? "stale" : "current";
  return <ol className="job-progress" aria-label="Application progress">
    {jobProgressSteps({ issues, errors, pdf, status }).map((step) => <li key={step.id} className={`is-${step.state}`} aria-current={step.state === "now" ? "step" : undefined}>
      <span className="job-progress-label"><span aria-hidden="true">{step.state === "done" ? "✓" : step.state === "now" ? "●" : "○"}</span>{step.id === "checked" && !step.done ? <button className="btn-link" onClick={onChecks}>{step.label}</button> : step.label}</span>
      <span className="job-progress-note">{step.note}</span>
    </li>)}
  </ol>;
}

/**
 * One PDFs control for the job (U82, U89): a check on the button when the PDFs are current, a dot when one is older
 * than its document, and a toast when they are made. Its menu holds the PDFs themselves (#127: drag onto an
 * application's file field, show in Finder/Explorer, copy the path; copying an out-of-date one asks first,
 * `electron/pdf-freshness.ts` owns the rule), the text size, and Create/Update.
 */
function JobPdfExportButton({ jobId, resumePath, coverLetterPath }: { jobId: string; resumePath: string | null; coverLetterPath: string | null }) {
  const freshness = usePdfFreshness(jobId);
  const pdfs = freshness.filter((item): item is typeof item & { pdf: string } => Boolean(item.pdf));
  const stale = freshness.filter((item) => item.state === "stale");
  const current = pdfs.length > 0 && pdfs.every((item) => item.state === "current");
  const [working, setWorking] = useState(false);
  const [textSize, setTextSize] = useState<PdfTextSize>(DEFAULT_PDF_TEXT_SIZE);
  // Recruiter Edition: start from the recruiter's default PDF text size (Settings → Defaults for every candidate).
  useEffect(() => { if (FEATURES.candidates) void window.sensei.candidates.recruiterSettings().then((settings) => setTextSize(settings.defaults.pdfTextSize), () => undefined); }, []);
  // A job may have no cover letter (recruiter plan R7); the resume alone is then exported.
  const missing = !resumePath;
  const folderApp = navigator.userAgent.includes("Mac") ? "Finder" : "Explorer";
  const label = (kind: string) => kind === "resume" ? "Resume PDF" : "Cover letter PDF";
  async function exportApplicationPdfs() {
    if (!resumePath) return;
    setWorking(true);
    try {
      await window.sensei.files.exportMarkdownPdf(resumePath, textSize);
      if (coverLetterPath) await window.sensei.files.exportMarkdownPdf(coverLetterPath, textSize);
      toast(coverLetterPath ? "PDFs saved." : "Resume PDF saved.");
      pdfsCreated(resumePath);
      documentsChanged();
    } catch (caught) {
      toast(`PDF creation failed: ${messageOf(caught, "unknown error")}`);
    } finally { setWorking(false); }
  }
  async function copyPath(pdf: string, kind: string, isStale: boolean) {
    if (isStale && !await askConfirm({ title: `Copy the out-of-date ${kind === "resume" ? "resume" : "cover letter"} PDF?`, body: "It was made before your last edit, so it has the old text. Update PDFs first to send the new one.", confirmLabel: "Copy anyway" })) return;
    try { await window.sensei.files.copyPdfPath(pdf); toast(`${label(kind)} path copied.`); }
    catch (caught) { toast(messageOf(caught, "Couldn't copy the path.")); }
  }
  const title = working ? "Creating PDFs" : stale.length ? (stale.length === 1 ? `The ${stale[0]!.kind === "resume" ? "resume" : "cover letter"} PDF is older than your last edit` : "The PDFs are older than your last edits") : current ? "PDFs are up to date" : "Create PDFs";
  return <details className="jobs-more pdf-menu">
    <summary className={stale.length ? "is-stale" : current ? "is-current" : undefined} title={title} aria-label={`PDFs: ${title}`}>
      {working ? "Creating…" : "PDFs"}{!working && current && <span className="pdf-state" aria-hidden="true">✓</span>}{!working && stale.length > 0 && <span className="pdf-state is-stale" aria-hidden="true">●</span>}
    </summary>
    <div className="jobs-more-menu menu menu-panel">
      {pdfs.map((item) => { const isStale = item.state === "stale"; return <div key={item.pdf} className={`pdf-row ${isStale ? "is-stale" : ""}`}>
        <PdfChip source={item.source} item={item} compact />
        <button className="icon-button" title={`Show in ${folderApp}`} aria-label={`Show ${label(item.kind)} in ${folderApp}`} onClick={() => void window.sensei.files.revealPdf(item.pdf).catch((caught: unknown) => toast(messageOf(caught, "Couldn't show the PDF.")))}>↗</button>
        <button className="icon-button" title="Copy path" aria-label={`Copy ${label(item.kind)} path`} onClick={() => void copyPath(item.pdf, item.kind, isStale)}>⧉</button>
      </div>; })}
      {pdfs.length > 0 && <p className="menu-note">Drag a PDF onto an application's file field.</p>}
      <PdfTextSizeSelect value={textSize} onChange={setTextSize} disabled={working} />
      <button className="btn-primary" disabled={missing || working} title={missing ? "A tailored resume is required" : coverLetterPath ? "Create PDFs for this job's resume and cover letter" : "Create a PDF of this job's resume"} onClick={(event) => { (event.currentTarget.closest("details") as HTMLDetailsElement | null)?.removeAttribute("open"); void exportApplicationPdfs(); }}>{stale.length || current ? "Update PDFs" : "Create PDFs"}</button>
    </div>
  </details>;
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
const MATCHED_SKILLS = "Skills Agy matched in other words";
const ISSUE_KINDS: Array<[RegExp, string]> = [
  [/GROUNDING|BEYOND_EVIDENCE|PAST_FRAMING/, "Lines your evidence doesn't clearly back"],
  [/PLAN_MISMATCH|DENSITY/, "Resume length differs from the plan"],
  [/COVER_LETTER/, "Cover letter"],
  [/FIT_SCORING|EVALUATION/, "Fit evaluation"],
  [/ATS/, "PDF text for applicant systems"],
  // The draft's own records, each named by what is wrong (U207): a bare "Draft files" with a count said nothing.
  [/MANIFEST_STALE|CANONICAL_BASELINE_STALE/, "Career files changed after drafting"],
  [/RUN_STOPPED/, "Draft run stopped before it finished"],
  // These compare the draft's record IDs (run, snapshot, evidence map), never line text, so only a new draft fixes them.
  [/RUN_|SNAPSHOT_MISSING|INPUT_MISSING|JOB_ID_MISSING|EVIDENCE_MAP_MISMATCH/, "This draft's records are out of step. Draft it again"],
  // The evidence map is missing: the drafts stay reviewable, their lines just weren't machine-checked.
  [/EVIDENCE_MAP_INCOMPLETE/, "Lines weren't checked against your evidence"],
  [/KEYWORD_REWORDED/, MATCHED_SKILLS],
  [/KEYWORDS_MISSING/, "Keywords the resume leaves out"],
  [/STALE|MISSING/, "Missing or out-of-date document"],
];
export const issueKind = (code: string) => ISSUE_KINDS.find(([pattern]) => pattern.test(code))?.[1] ?? code.toLowerCase().replace(/_/g, " ").replace(/^\w/, (letter) => letter.toUpperCase());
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
  const names = [...new Set(changed.map((path) => path.split("/").pop() ?? path))];
  if (!names.length) return "Your career files changed after this draft was written. Draft it again to use them.";
  const list = names.length > 3 ? `${names.slice(0, 3).join(", ")} and ${names.length - 3} more` : names.join(", ");
  return `${list} changed after this draft was written. Draft it again to use ${names.length === 1 ? "it" : "them"}.`;
}

const matchedSkills = (issues: ApplicationValidationReport["issues"]) => issues.filter((issue) => issueKind(issue.code) === MATCHED_SKILLS);

/** A passed check's line. A skill that rests on Agy's reading alone is named first, so nobody sends it unseen (#574). */
export function validatedCopy(issues: ApplicationValidationReport["issues"]): string {
  const count = matchedSkills(issues).length;
  // The same count as the header and the findings below (#581).
  if (issues.length > count) return `Checked, with ${checkCountLabel(0, issues.length)} before you send it${count ? `, first the ${plural(count, "skill")} Agy matched in other words` : ""}.`;
  return count ? `Checked. Before you send it, look at the ${plural(count, "skill")} Agy matched in other words, below.` : "Checked and ready to send.";
}

/** What became of the posting's keywords: ones not counted, and skills taken off the resume (#574). */
export function KeywordNotes({ notes }: { notes: string[] }) {
  if (!notes.length) return null;
  return <section className="keyword-notes" aria-label="The posting's keywords"><h3 className="check-band">The posting's keywords</h3><ul>{notes.map((note) => <li key={note}>{note}</li>)}</ul></section>;
}

/** The check's findings under the chip's own words (U207): "N to fix" (errors), then "N to check" (warnings). */
export function CheckIssues({ issues }: { issues: ApplicationValidationReport["issues"] }) {
  const errors = issues.filter((issue) => issue.severity === "error");
  const warnings = issues.filter((issue) => issue.severity !== "error");
  return <div className="check-issues" aria-label="Findings from the last check">
    {errors.length > 0 && <><h3 className="check-band">{checkCountLabel(errors.length, 0)}</h3><CheckGroups issues={errors} /></>}
    {warnings.length > 0 && <><h3 className="check-band">{checkCountLabel(0, warnings.length)}</h3><CheckGroups issues={warnings} /></>}
  </div>;
}

function CheckGroups({ issues }: { issues: ApplicationValidationReport["issues"] }) {
  const groups = new Map<string, ApplicationValidationReport["issues"]>();
  // Matched skills come first and open: the user decides on each one (#574).
  for (const issue of [...matchedSkills(issues), ...issues.filter((item) => !matchedSkills(issues).includes(item))]) groups.set(issueKind(issue.code), [...(groups.get(issueKind(issue.code)) ?? []), issue]);
  return <>
    {[...groups.entries()].map(([title, items]) => {
      const error = items.some((item) => item.severity === "error");
      const where = [...new Set(items.map((item) => issueWhere(item.artifact)).filter(Boolean))].join(" · ");
      return <details key={title} className={`check-group ${error ? "is-error" : "is-warning"}${title === MATCHED_SKILLS ? " is-matched" : ""}`} open={title === MATCHED_SKILLS}>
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
    drafted: "Drafted. Run a check before you send it.",
    validated: validatedCopy(issues),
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
    {!onDraft && <p className="app-check-next"><strong>Next:</strong> {recommendedAction}.</p>}
    {issues.length > 0 && job.hasApplicationMaterials && <CheckIssues issues={issues} />}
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
