import { ProfileOverview } from "./ReadyFiles";
import { Tailor } from "./Tailor";
import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent, type PointerEvent as ReactPointerEvent } from "react";
import { OverviewView, describeApplication } from "./OverviewView";
import { lastConversationOf } from "../shared/agy-conversation-words";
import { asJob } from "../shared/application-history";
import { ContentNotice } from "./ContentNotice";
import { ConfirmHost, askConfirm } from "./confirm";
import { goTarget, neighborJob, statusKeyAction } from "../shared/shortcuts";
import { isRecordingPath } from "../shared/recordings";
import { activeInterviews } from "../shared/interview-progress";
import { createPortal } from "react-dom";
import { TRACKER_STATUSES, type JobQueue, type JobTrackerUpdate, type TrackerStatus, type RunStatus, type ApplicationStatus, type CandidateProfile, type ContextManifest, type FilePreview, type FileTreeNode, type InterviewOverview, type AutoArchiveDays, type JobFolderSummary, type RememberedApplication, type SearchResult, type Settings, type WorkspaceSummary } from "../shared/schemas";
import { canGoFirst, newQueueItem, joinQueue, moveToFront, queueItemFor, queuePlace, quotaWaitText, withJobBack, withoutJob } from "../shared/job-queue";
import { taskForAction } from "../shared/agy-models";
import { jobsToCsv } from "../shared/jobs-csv";
import { TRACKER_LABELS, effectiveAppliedAt, effectiveStatus, isArchived, liveApplicationCount, readyToSend, STALE_DAYS, staleApplications, draftedAgain, undoMove } from "../shared/tracker";
import { agySignedIn, needsOnlyAgy, type Readiness, type ReadinessItem } from "../shared/readiness";
import { DRAFT_ACTION_ID, buildJobActions, type JobAction } from "./job-actions";
import { SearchPalette, type PaletteAction } from "./SearchPalette";
import { SettingsView } from "./SettingsView";
import { InterviewView } from "./InterviewView";
import { BaseResumeTab, CandidateSettingsTab, ProfilePage } from "./CandidateProfile";
import { RecruiterSettingsDialog } from "./RecruiterSettings";
import { PostingsView } from "./Postings";
import { ReportsView } from "./Reports";
import { CandidateGate, CandidateResumeCard, CandidateSwitcher, RecruiterNotes } from "./Candidates";
import { PipelineView } from "./Pipeline";
import { type CandidatesState } from "../shared/candidates";
import { JobSearchView } from "./JobSearchView";
import { ProfileQuestions } from "./ProfileQuestions";
import { DataAnalysis, DataAnalysisLine } from "./DataAnalysis";
import { BulletBankPanel } from "./BulletBankPanel";
import { SavedAnswers, SavedAnswersLine } from "./SavedAnswers";
import { DocsView } from "./DocsView";
import { AgyView } from "./AgyView";
import { CONTINUE_LIMIT, agyBehaviorSchema, clearBeforeJob, effectiveBehavior } from "../shared/agy-behavior";
import type { AgyAction } from "../shared/agy-actions";
import { findDuplicateJob, NO_FACETS } from "../shared/job-organize";
import { isTypingTarget, routeFile, routePaste } from "../shared/drop-router";
import { autoDraftPicks, searchProgressText, type SearchRun, type SearchStatus } from "../shared/job-search";
import { IS_MAC, type JobWorkspaceTab, type PromptRequest, displayJobName, jobCompany, filePaths, findNode, messageOf, OPEN_SETTINGS_EVENT, onFavoritesChanged, plural, storedFavoriteJobIds, workspaceLabel, jobLabel } from "./app-shared";
import type { NextStep } from "./job-main-action";
import { RUN_KIND_LABEL, runFailed, TerminalPanel } from "./TerminalPanel";
import { CSV_COLUMNS, JobsHome, SetupLine, jobsTabsWithCounts, type JobsFilter, type JobsTab } from "./JobsHome";
import { ContextAdder, ContextHome, SetupHome } from "./SetupAndContext";
import { FirstSetup } from "./FirstSetup";
import { setupShell } from "../shared/first-setup";
import { DocumentView } from "./Documents";
import { DocInline, JobWorkspaceDashboard } from "./JobWorkspace";
import { moveToCandidate, openCandidate, showAllCandidates } from "./switch-candidate";
import { createQueueRunner, type QueueRunnerParts } from "./queue-runner";
import { showLine, useLineNews, type LineRef } from "./agy-line";
import { setSingleKeys, singleKeysOn } from "./single-keys";
import { pageName, windowTitle } from "./window-title";
import { hasUnsavedEdits, leaveBoxOnClose, leaveEdits, whenSaved } from "./unsaved";
import { InterviewsHome } from "./InterviewsHome";
import { AGY_PARTS, AGY_TAB_KEPT, AGY_TAB_KEY, INTERVIEWS_VIEW_KEY, INTERVIEW_PARTS, PROFILE_VIEW_KEY, SEARCH_PARTS, SEARCH_VIEW_KEY, PROFILE_PARTS, sideParts, type AgyTab, type ContextView, type InterviewsView, type SearchView } from "./page-parts";
import { SideGroup } from "./SideGroup";
import { leaveRequest, OPEN_JOB_REQUEST, readSaved, takeRequest, useScrollMemory, useSharedUiState, writeSaved, writeSession } from "./ui-state";
import { useDismiss } from "./menu-dismiss";
import { AGY_SLIM, GRIP, PAGE_MIN, shellLayout, useWindowWidth } from "./shell-layout";
import { MockInterviewView } from "./MockInterviewView";
import { UNNAMED_CLIENT } from "../shared/posting-company";
import { movedLine, undoApplies, withToast, withoutMovesOf } from "./move-toasts";
import { AddJobPanel, addedToast, type AddJobPrefill } from "./AddJobPanel";

const emptyWorkspace: WorkspaceSummary = { path: "", repositoryRoot: "", status: "unconfigured", contextFileCount: 0, jobCount: 0, hasIndex: false, hasCandidateProfile: false, hasBaseResume: false, agyAvailable: false, warnings: [] };
const emptySettings: Settings = { schemaVersion: 1, workspacePath: null, baseResumePath: null, secondaryResumePaths: [], linkedinProfilePath: null, updatedAt: "" };
const LEFT_PANEL_MIN = 190;
const LEFT_PANEL_COLLAPSE_THRESHOLD = 120;
const LEFT_PANEL_MAX = 560;
const RIGHT_PANEL_MIN = 300;
const RIGHT_PANEL_MAX = 900;
type JobLocation = { kind: "job"; jobId: string; tab: JobWorkspaceTab; roundId?: string };
type PageLocation = { kind: "overview-home" } | { kind: "jobs-home" } | { kind: "search-home"; focus?: string } | { kind: "interviews-home" } | { kind: "mock-home" } | { kind: "context-home" } | { kind: "setup-home"; /** The tab to open on, from the sidebar. */ view?: ContextView } | { kind: "pipeline-home" } | { kind: "docs-home" } | { kind: "settings-home" } | { kind: "agy-home" } | { kind: "postings-home" } | { kind: "reports-home" };
type WorkspaceLocation =
  | PageLocation
  | JobLocation
  | { kind: "document"; relativePath: string; jobId: string | null; anchor?: string; returnTo: JobLocation | PageLocation };

/** One string per place the user can be, for what is remembered per place (scroll). */
function locationKey(location: WorkspaceLocation): string {
  if (location.kind === "job") return `job:${location.jobId}:${location.tab}:${location.roundId ?? ""}`;
  if (location.kind === "document") return `document:${location.relativePath}`;
  return location.kind;
}

function storedPanelNumber(key: string, fallback: number): number {
  const value = Number(readSaved(key));
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

function storedPanelOpen(key: string): boolean {
  return readSaved(key) !== "closed";
}

export function App() {
  const params = new URLSearchParams(window.location.search);
  if (FEATURES.interviews && params.get("interviewWorkspace") === "1") return <InterviewWorkspaceStandalone jobId={params.get("jobId") ?? ""} roundId={params.get("roundId") ?? ""} />;
  // Recruiter Edition: the candidate list comes first; the workspace is the open candidate's folder.
  if (FEATURES.candidates) return <CandidateGate>{(candidates) => <WorkspaceApp candidates={candidates} />}</CandidateGate>;
  return <WorkspaceApp />;
}

function WorkspaceApp({ candidates }: { candidates?: CandidatesState }) {
  const [workspace, setWorkspace] = useState(emptyWorkspace);
  const workspaceStatusRef = useRef(workspace.status);
  workspaceStatusRef.current = workspace.status;
  const [tree, setTree] = useState<FileTreeNode[]>([]);
  const [selectedPath, setSelectedPath] = useState<string | null>(null);
  const [preview, setPreview] = useState<FilePreview | null>(null);
  const [baseResume, setBaseResume] = useState<string | null>(null);
  const [jobs, setJobs] = useState<JobFolderSummary[]>([]);
  /** Applications whose job was deleted (#648): Overview counts them, and adding the posting again says so. */
  const [deletedJobs, setDeletedJobs] = useState<RememberedApplication[]>([]);
  const [selectedCareerPaths, setSelectedCareerPaths] = useState<string[]>([]);
  const [selectedJobFiles, setSelectedJobFiles] = useState<string[]>([]);
  const [selectionInitialized, setSelectionInitialized] = useState(false);
  const [jobTree, setJobTree] = useState<FileTreeNode[]>([]);
  const [contextManifest, setContextManifest] = useState<ContextManifest | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [resumeSettings, setResumeSettings] = useState<Settings>(emptySettings);
  const [candidateProfile, setCandidateProfile] = useState<CandidateProfile | null>(null);
  const [interviewOverview, setInterviewOverview] = useState<InterviewOverview | null>(null);
  const [interviewLoading, setInterviewLoading] = useState(false);
  const [applicationStatus, setApplicationStatus] = useState<ApplicationStatus | null>(null);
  const [applicationLoading, setApplicationLoading] = useState(false);
  const [theme, setTheme] = useState<"dark" | "light">(() => readSaved("sensei-theme-v2") === "dark" ? "dark" : "light");
  const [activeJobId, setActiveJobId] = useState<string | null>(null);
  const [leftPanelWidth, setLeftPanelWidth] = useState(() => storedPanelNumber("sensei-left-panel-width", 236));
  const [rightPanelWidth, setRightPanelWidth] = useState(() => storedPanelNumber("sensei-right-panel-width", 430));
  const windowWidth = useWindowWidth();
  /** The sidebar opened over the page, where there is no room beside it (#585). */
  const [sidebarFloat, setSidebarFloat] = useState(false);
  const sidebarRef = useRef<HTMLElement>(null);
  const sidebarButton = useRef<HTMLButtonElement>(null);
  const wasCovered = useRef(false);
  const [leftPanelOpen, setLeftPanelOpen] = useState(() => storedPanelOpen("sensei-left-panel-state"));
  // The Recruiter Edition starts with the Agy chat hidden (it still runs); the queue and job pages show progress.
  const [rightPanelOpen, setRightPanelOpen] = useState(() => FEATURES.candidates ? readSaved("sensei-right-panel-state") === "open" : storedPanelOpen("sensei-right-panel-state"));
  const [searchOpen, setSearchOpen] = useState(false);
  const [settingsModalOpen, setSettingsModalOpen] = useState(false);
  const [treeRevealPath, setTreeRevealPath] = useState<string | null>(null);
  const [promptRequest, setPromptRequest] = useState<PromptRequest | null>(null);
  const promptRequestId = useRef(0);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [jobsStatusGroup, setJobsStatusGroup] = useState<string | null>(null);
  // Favorites fold like the Jobs views; a remembered choice wins, otherwise more than 3 starts folded (U89).
  const [favoritesOpenPick, setFavoritesOpenPick] = useState<boolean | null>(() => { try { const value = readSaved("sensei-side-favorites"); return value === null ? null : value === "open"; } catch { return null; } });
  // The open part of each page: the page's tabs and the sidebar's entries mark and change the same one (#817).
  const [interviewsPart, openInterviewsPart] = useSharedUiState<InterviewsView>(INTERVIEWS_VIEW_KEY, "active");
  const [searchPart, openSearchPart] = useSharedUiState<SearchView>(SEARCH_VIEW_KEY, "matches");
  const [agyPart, openAgyPart] = useSharedUiState<AgyTab>(AGY_TAB_KEY, "activity", AGY_TAB_KEPT);
  const [profilePart, openProfilePart] = useSharedUiState<ContextView>(PROFILE_VIEW_KEY, FEATURES.tailor ? "overview" : "setup");
  /** Interviews ▸ Mock Interview (#279): the mock page, where any current job and any round can be practiced. */
  const openMockInterview = () => void showPage("mock-home");
  const [update, setUpdate] = useState<{ version: string; url: string } | null>(null);
  const [notificationsOn, setNotificationsOn] = useState(() => { try { return readSaved("sensei-notifications") !== "off"; } catch { return true; } });
  useEffect(() => { writeSaved("sensei-notifications", notificationsOn ? "on" : "off"); }, [notificationsOn]);
  // The system-wide "add the copied job link" shortcut (issue #168): on by default, remembered per computer.
  const [addJobShortcutOn, setAddJobShortcutOn] = useState(() => { try { return readSaved("sensei-add-job-shortcut") !== "off"; } catch { return true; } });
  /** True while a job from the shortcut is being added, so a question it needs (duplicate, company) says to open the app. */
  const shortcutAdding = useRef(false);
  const [jobQueue, setJobQueue] = useState<JobQueue>({ autoRun: true, items: [] });
  // The add-job panel (#516): open with what to read first, or empty from the Jobs page's Add job button.
  const [addJob, setAddJob] = useState<{ prefill: AddJobPrefill | null; key: number } | null>(null);
  const openAddJob = (prefill: AddJobPrefill | null) => { void showPage("jobs-home"); setAddJob({ prefill, key: Date.now() }); };
  const [agyReady, setAgyReady] = useState(false);
  /** "Open evaluation" from the Jobs page: the job page opens on its evaluation (#329). */
  const [evaluationRequest, setEvaluationRequest] = useState<{ jobId: string; at: number } | null>(null);
  const queueRef = useRef(jobQueue);
  /** How many queued jobs the current Agy conversation has held (#112); the profile, read inside the queue's timer. */
  const jobsInConversation = useRef(0);
  // Before the first queued draft, a candidate with no base letter gets one written (#469); checked once per session.
  const baseLetterGate = useRef<"unknown" | "writing" | "done">("unknown");
  const profileRef = useRef(candidateProfile);
  profileRef.current = candidateProfile;
  useEffect(() => { if (workspace.status === "ready") void window.sensei.queue.get().then((queue) => { queueRef.current = queue; setJobQueue(queue); }).catch(() => undefined); }, [workspace.status]);
  async function saveQueue(next: JobQueue) {
    queueRef.current = next;
    setJobQueue(next);
    try { const saved = await window.sensei.queue.save(next); if (queueRef.current === next) { queueRef.current = saved; setJobQueue(saved); } }
    catch (caught) { setError(messageOf(caught, "Unable to save the job queue.")); }
  }
  const [companyAsk, setCompanyAsk] = useState<{ title: string | null; via: string | null; resolve: (company: string | null) => void } | null>(null);
  /** Asks which company a posting is for (a recruiting agency's posting names it `via`); null when the user skips. */
  const askCompany = (title: string | null, via: string | null = null) => {
    if (shortcutAdding.current) notify("JobSensei has a question", "Which company is this job at? Open JobSensei to finish adding it.");
    return new Promise<string | null>((resolve) => setCompanyAsk({ title, via, resolve }));
  };
  const runningItem = jobQueue.items.find((item) => item.status === "running");
  const busyJobLabel = runningItem ? runningItem.label ?? runningItem.url ?? "a queued job" : null;
  /**
   * Adds a job to the queue: a link, or a pasted JD saved under the new item's ID. Returns how many
   * jobs are ahead of it. A paste that is not a job description throws (the caller decides what to do).
   */
  const [readiness, setReadiness] = useState<Readiness | null>(null);
  /** Known to be signed out: a job sent to Agy waits for the user, not for Agy. */
  const needsSignIn = readiness !== null && !agySignedIn(readiness);
  /** Counts requests for Profile's Sources tab; each one draws the page again on that tab. */
  const [profileVisit, setProfileVisit] = useState(0);
  // The first-run flow is finished once (per computer); existing workspaces with jobs never see it.
  const [onboardingDone, setOnboardingDone] = useState(() => { try { return readSaved("sensei-onboarding-done") === "1"; } catch { return false; } });
  function finishOnboarding() {
    setOnboardingDone(true);
    writeSaved("sensei-onboarding-done", "1");
    showPage("jobs-home");
  }
  // Agy's own screen beside the setup page, while the user signs in there (#576). Never the saved panel state.
  // Counts the starts, so "Start over" moves the keyboard to Agy's screen again; 0 is closed.
  const [agySigningIn, setAgySigningIn] = useState(0);
  async function loadReadiness() { try { const next = await window.sensei.setup.readiness(); setReadiness(next); return next; } catch { return null; } }
  /** An application whose job was deleted is still an application: adding the role again says so first (#648). */
  async function confirmNotApplied(incoming: { url?: string | null; company?: string | null; title?: string | null }): Promise<boolean> {
    const found = findDuplicateJob(deletedJobs.map(asJob), incoming);
    if (!found) return true;
    if (shortcutAdding.current) notify("JobSensei has a question", "You may have applied to this job before. Open JobSensei to finish adding it.");
    return askConfirm({ title: found.samePosting === false ? "You applied to an earlier posting of this role" : "You applied to this before", body: `${describeApplication(found.job)}. You deleted that job, but it still counts as an application.`, confirmLabel: "Add it again", risk: "none" });
  }
  async function forgetApplication(application: RememberedApplication) {
    const job = asJob(application);
    if (!(await askConfirm({ title: `Forget ${[job.company, job.title].filter(Boolean).join(", ") || job.name}?`, body: "It leaves your numbers, and JobSensei won't know you applied. This can't be undone.", confirmLabel: "Forget", risk: "loses" }))) return;
    try { await window.sensei.jobs.forget(application.id, application.deletedAt!); setDeletedJobs(await window.sensei.jobs.listDeleted()); }
    catch (caught) { setError(messageOf(caught, "Couldn't forget that application.")); }
  }
  /** A job the user already has is asked about before it is added again (#456: a new posting never lands in an old job). */
  async function confirmNotDuplicate(incoming: { url?: string | null; company?: string | null; title?: string | null }): Promise<boolean> {
    const found = findDuplicateJob(jobs, incoming);
    if (!found) return confirmNotApplied(incoming);
    // The same posting, still in the line: adding it again could only be refused later (#595).
    const inLine = found.samePosting ? queueItemFor(queueRef.current, found.job.id) : null;
    if (inLine && inLine.status !== "needs_attention") throw new Error("This job is already waiting for Agy.");
    if (shortcutAdding.current) notify("JobSensei has a question", "You may already have this job. Open JobSensei to finish adding it.");
    const existing = found.job;
    const which = `${[existing.company, existing.title].filter(Boolean).join(", ") || existing.name} (${TRACKER_LABELS[effectiveStatus(existing)].toLowerCase()}, added ${new Date(existing.createdAt).toLocaleDateString()})`;
    // An applied or archived job is never drafted over: a new posting, or the same one after applying, gets its own job (#456).
    if (found.samePosting) return askConfirm({ title: "You already have this job", body: `${which}. Add it again anyway? If you applied or archived it, the new drafts get their own job.`, confirmLabel: "Add it again", risk: "none" });
    if (found.samePosting === false) return askConfirm({ title: "An earlier posting of this role", body: `${which}. This posting is added as its own job; the earlier one stays as it is.`, confirmLabel: "Add as a new job", risk: "none" });
    return askConfirm({ title: "You have a job with this company and title", body: `${which}. If this is a new posting, it gets its own job and the earlier one stays as it is.`, confirmLabel: "Add", risk: "none" });
  }
  async function queueJob(input: { kind: "link"; url: string; batch?: { index: number; size: number } } | { kind: "paste"; text: string; note?: string; html?: string } | { kind: "found"; id: string; auto?: boolean } | { kind: "saved"; jobId: string } | { kind: "staged"; id: string; url: string | null; company: string; title: string }, manual: boolean): Promise<number> {
    // The app says what setup is missing before a job reaches Agy (electron/setup-readiness.ts owns the rules).
    const ready = await loadReadiness();
    // "Draft now" joins the line without a sign-in: the job's page then says it waits for one, with the button (#823).
    if (ready && !ready.ready && !(input.kind === "saved" && needsOnlyAgy(ready))) throw new Error(needsOnlyAgy(ready) ? ready.blocker! : `${ready.blocker} Open Profile in the sidebar.`);
    // Links are fetched here, by the app: Agy's sandbox has no network. The saved posting is queued like a paste,
    // and a page that can't be read is reported now instead of stalling the queue.
    const item = newQueueItem({ kind: "paste", label: null, note: input.kind === "paste" ? input.note : null }, new Date(), manual);
    if (input.kind === "staged") {
      // From the add-job panel (#516): already staged and read, with the fields the user confirmed saved in its header.
      if (!(await confirmNotDuplicate({ url: input.url, company: input.company, title: input.title }))) throw new Error("Not added: you already have this job.");
      item.id = input.id;
      item.url = input.url;
      item.label = [input.company, input.title].filter(Boolean).join(", ") || input.url;
    } else if (input.kind === "saved") {
      // A saved job (posting only): its own posting goes to the queue and the drafts land in its folder.
      const waiting = queueItemFor(queueRef.current, input.jobId);
      if (waiting && waiting.status !== "needs_attention") throw new Error("This job is already waiting for Agy.");
      item.jobId = input.jobId;
      const meta = await window.sensei.jobs.stageSaved(input.jobId, item.id);
      item.label = [meta.company, meta.title].filter(Boolean).join(", ") || input.jobId;
    } else if (FEATURES.candidates && input.kind !== "found") {
      // Recruiter Edition: the posting is saved once in the library, then copied to each candidate chosen for it.
      let posting = input.kind === "link" ? await window.sensei.candidates.stageLink(input.url, item.id) : await window.sensei.candidates.stagePaste(input.text, item.id);
      if (!posting.company) {
        const firstLine = input.kind === "paste" ? input.text.split("\n").map((line) => line.replace(/^#+\s*/, "").trim()).find(Boolean)?.slice(0, 80) ?? null : null;
        const company = await askCompany(posting.title ?? firstLine);
        if (company) posting = await window.sensei.candidates.setPostingCompany(item.id, company);
      }
      // Inside a candidate, a job is for that candidate (plan Q4): no question. Sending one posting to several
      // candidates happens on the recruiter's Postings page.
      if (!candidates?.activeId) throw new Error("Open a candidate first, or add the posting on the Postings page.");
      const sent = await window.sensei.candidates.send(item.id, [candidates.activeId]);
      if (sent.queued.length) showToast(`Queued for ${plural(sent.queued.length, "other candidate")}; their jobs run after this candidate's queue`);
      if (sent.proposed.length) showToast(`Waiting for approval from ${plural(sent.proposed.length, "candidate")}; send them the shortlist from All candidates`);
      if (!sent.active) return 0;
      item.id = sent.active.pasteId;
      if (sent.active.jobId) { item.jobId = sent.active.jobId; void refresh(true); }
      item.label = sent.active.label;
      item.url = input.kind === "link" ? input.url : null;
    } else if (input.kind === "found") {
      // A Job Search match: its posting is already saved and cleaned, so it is copied to the queue without a fetch.
      item.label = await window.sensei.jobSearch.stage(input.id, item.id, input.auto === true);
    } else if (input.kind === "link") {
      let meta = await window.sensei.jobs.stageLink(input.url, item.id);
      // A link whose page names no employer (a job site, or a recruiting agency's posting): ask, as for a paste (#415).
      if (!meta.company) {
        const company = await askCompany(meta.title, meta.via ?? null);
        if (company) meta = await window.sensei.jobs.setStagedCompany(item.id, company);
      }
      if (!(await confirmNotDuplicate({ url: input.url, company: meta.company, title: meta.title }))) throw new Error("Not added: you already have this job.");
      item.url = input.url;
      item.label = [meta.company, meta.title].filter(Boolean).join(", ") || input.url;
    } else {
      let meta = await window.sensei.jobs.stagePastedJd(input.text, item.id, input.html);
      // Without a title label, a JD usually starts with the role name; not when the reader warned about it (#503).
      const firstLine = meta.warnings?.length ? null : input.text.split("\n").map((line) => line.replace(/^#+\s*/, "").trim()).find(Boolean)?.slice(0, 80) ?? null;
      // A paste that never names the employer: ask, so the job is never named after a team or business unit.
      if (!meta.company) {
        const company = await askCompany(meta.title ?? firstLine, meta.via ?? null);
        if (company) meta = await window.sensei.jobs.setStagedCompany(item.id, company);
      }
      if (!(await confirmNotDuplicate({ company: meta.company, title: meta.title ?? firstLine }))) throw new Error("Not added: you already have this job.");
      item.label = [meta.company, meta.title ?? firstLine].filter(Boolean).join(", ") || null;
    }
    // Every posting is a job before it waits (#578), so it shows in Jobs and opens while Agy is busy or signed out.
    // Without a company or title there is no folder to name yet; the draft run makes it. In the Recruiter
    // Edition the postings library saves the job (#673).
    if (!FEATURES.candidates && !item.jobId) {
      const saved = await window.sensei.jobs.saveStaged(item.id).catch(() => null);
      if (saved) { item.jobId = saved.jobId; void refresh(true); }
    }
    return addToQueue(item, input.kind === "saved");
  }
  /** Adds a staged posting to this window's queue, before the waiting ones for "Draft now"; returns how many jobs are ahead of it. */
  async function addToQueue(item: JobQueue["items"][number], first = false): Promise<number> {
    const joined = joinQueue(queueRef.current, item, first);
    if (!joined.added) throw new Error("This job is already waiting for Agy.");
    await saveQueue(joined.queue);
    return joined.ahead;
  }
  // Finished queue items leave the queue; the job itself is on the Jobs page (and a notification said so).
  useEffect(() => {
    if (jobQueue.items.some((item) => item.status === "done")) void saveQueue({ ...jobQueue, items: jobQueue.items.filter((item) => item.status !== "done") });
  }, [jobQueue]);
  // Queue runner: while links wait or run, check the latest run every 5 seconds; send the next link when Agy is idle.
  /** The job on screen, for the runner: it never starts a job whose documents are being edited (#735). */
  const viewedJobIdRef = useRef<string | null>(null);
  const queueParts = useRef<QueueRunnerParts | null>(null);
  queueParts.current = {
    queue: () => queueRef.current,
    save: saveQueue,
    latestRun: () => lastRunRef.current,
    terminal: window.sensei.terminal,
    onReady: setAgyReady,
    notify,
    stillNoQuota: () => showToast("Agy still has no quota left"),
    beingEdited: (jobId) => jobId !== null && viewedJobIdRef.current === jobId && hasUnsavedEdits(),
    prepared: async () => {
      if (baseLetterGate.current === "unknown") {
        const status = await window.sensei.baseLetter?.status().catch(() => "off" as const);
        if (status === "needed") {
          baseLetterGate.current = "writing";
          notify("Writing your base cover letter", "Every letter starts from it. Edit it in Settings → Writing.");
          void window.sensei.baseLetter.write().then((result) => {
            baseLetterGate.current = "done";
            if (result.error) notify("Couldn't write a base cover letter", result.error);
          });
        } else baseLetterGate.current = "done";
      }
      return baseLetterGate.current === "done";
    },
    // Recruiter Edition: move on to the next candidate with jobs waiting. Switching reloads the window, so their jobs run
    // in their own folder with their own Agy.
    lineEnded: async (queue) => {
      if (!FEATURES.candidates) return false;
      const next = await window.sensei.candidates.nextQueued().catch(() => null);
      if (!next) return false;
      await saveQueue(queue);
      const waiting = `${next.name}: ${plural(next.waiting, "job")} waiting`;
      // With unsaved text on screen it stays here; the recruiter opens the next candidate when ready.
      if (await moveToCandidate(next.id).catch(() => false)) notify("Moving to the next candidate", waiting);
      else notify("Open the next candidate when you're ready", waiting);
      return true;
    },
    // Jobs continue one conversation, cleared every CONTINUE_LIMIT jobs, unless the user turned continuing off (#373); the
    // Recruiter Edition keeps each candidate's conversation (its own --continue).
    beforeSend: async () => {
      if (!FEATURES.candidates && clearBeforeJob(effectiveBehavior(profileRef.current?.preferences.agy), jobsInConversation.current)) {
        await window.sensei.terminal.write("/clear\r");
        await new Promise((resolve) => window.setTimeout(resolve, 2500));
        jobsInConversation.current = 0;
      }
      jobsInConversation.current += 1;
    },
    // A queued draft never opens the Agy panel (#247): it runs in the background; the job list shows its progress.
    onSent: (text, item) => window.dispatchEvent(new CustomEvent("sensei-agy-sent", { detail: { text, label: item.label ?? item.url ?? "Queued job" } })),
  };
  // Kept for the life of the window, so two of its steps never overlap.
  const runQueue = useRef<(() => Promise<void>) | null>(null);
  if (!runQueue.current) runQueue.current = createQueueRunner(() => queueParts.current!);
  const queueActivity = [...jobQueue.items.map((item) => item.status), jobQueue.quotaWait?.asked].join(",");
  useEffect(() => {
    if (!jobQueue.items.some((item) => item.status === "queued" || item.status === "running")) return;
    const tick = () => void runQueue.current?.();
    tick();
    const timer = window.setInterval(tick, 5000);
    return () => window.clearInterval(timer);
  }, [jobQueue.autoRun, queueActivity]);
  // Run watcher: the main process pushes the latest run when it changes (one watcher for the whole app). Here the app
  // notifies when a run finishes and starts written answers, even with the Agy panel closed.
  const [latestRun, setLatestRun] = useState<RunStatus | null>(null);
  const lastRunRef = useRef<RunStatus | null>(null);
  const askedQuestions = useRef(new Set<string>());
  const onRunRef = useRef<(run: RunStatus | null) => void>(() => undefined);
  onRunRef.current = (run) => {
    const previous = lastRunRef.current;
    lastRunRef.current = run;
    setLatestRun(run);
    // An application run starts the background answers for its posting's written questions as soon as the run's
    // snapshot exists (the evidence the answers need). Once per job: main skips jobs that already have answers.
    if (FEATURES.applicationQuestions && run?.kind === "application" && run.jobId && (run.state === "running" || Date.now() - Date.parse(run.at) < 15 * 60_000) && !askedQuestions.current.has(run.jobId)) {
      askedQuestions.current.add(run.jobId);
      void window.sensei.questions.auto(run.jobId).catch(() => undefined);
    }
    if (previous?.state === "running" && run && run.state !== "running" && previous.kind === run.kind && previous.jobId === run.jobId) {
      notify(runFailed(run) ? run.kind === "fetch" ? "A posting could not be read" : `${RUN_KIND_LABEL[run.kind]} stopped` : `${RUN_KIND_LABEL[run.kind]} finished`, run.label);
    }
  };
  useEffect(() => {
    if (workspace.status !== "ready") return;
    void window.sensei.runs.latest().then((run) => onRunRef.current(run)).catch(() => undefined);
    return window.sensei.runs.onChanged((run) => onRunRef.current(run));
  }, [workspace.status]);
  useEffect(() => { if (workspace.status === "ready") void window.sensei.app.checkUpdate().then(setUpdate).catch(() => undefined); }, [workspace.status]);
  // Keyboard shortcuts (the "?" panel lists them). Ignored while typing or when a dialog is open.
  const goPrefix = useRef(0);
  // The order of the Jobs list the user last saw ([ and ] follow it) and a closing status key waiting for its second press.
  const jobOrder = useRef<string[]>([]);
  const armedStatus = useRef<{ key: string; at: number } | null>(null);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (event.defaultPrevented || target?.matches("input, textarea, select, [contenteditable='true']")) return;
      const mod = event.metaKey || event.ctrlKey;
      if (mod && event.key.toLowerCase() === "j") { event.preventDefault(); setRightPanelOpen((open) => !open); return; }
      if (mod && event.key === ",") { event.preventDefault(); openSettings(); return; }
      if (mod || event.altKey || document.querySelector("[aria-modal='true']")) return;
      if (!singleKeysOn()) return;
      if (event.key === "?") { event.preventDefault(); setShortcutsOpen(true); return; }
      if (event.key === "g") { goPrefix.current = Date.now(); return; }
      if (Date.now() - goPrefix.current < 1200) {
        goPrefix.current = 0;
        const page = goTarget(event.key, { jobSearch: FEATURES.jobSearch, interviews: FEATURES.interviews, agyPage: FEATURES.agyPage });
        if (page) { event.preventDefault(); void showPage(page); }
        return;
      }
      const location = navigationHistory[navigationIndex];
      const job = location?.kind === "job" ? jobs.find((candidate) => candidate.id === location.jobId) : null;
      if (!job) return;
      if (event.key === "[" || event.key === "]") {
        const next = neighborJob(job.id, event.key === "]" ? 1 : -1, jobOrder.current, jobs.map((candidate) => candidate.id));
        if (next) { event.preventDefault(); void openJob(next); }
      } else if (/^[1-6]$/.test(event.key)) {
        event.preventDefault();
        const status = TRACKER_STATUSES[Number(event.key) - 1]!;
        if (statusKeyAction(event.key, armedStatus.current, Date.now()) === "arm") {
          armedStatus.current = { key: event.key, at: Date.now() };
          showToast(`Press ${event.key} again to mark ${jobCompany(job)} as ${TRACKER_LABELS[status]}.`);
          return;
        }
        armedStatus.current = null;
        void updateTracker(job.id, { status });
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });
  // One drop zone (#349, #350): a file dropped, or text pasted outside a text field, on any page is filed by kind
  // (src/shared/drop-router.ts decides; the queue, career import, and recording import file it). A page's own drop
  // area, where the user picked a kind, handles its drop first.
  const [dropping, setDropping] = useState(false);
  const fileDropRef = useRef<(paths: string[]) => Promise<void>>(async () => undefined);
  const filePasteRef = useRef<(text: string, html?: string) => Promise<void>>(async () => undefined);
  fileDropRef.current = async (paths) => {
    const routes = paths.map((path) => ({ path, route: routeFile(path, { interviews: FEATURES.interviews }) }));
    const career = { structured: [] as string[], broad: [] as string[] };
    const recordings = { interview: [] as string[], practice: [] as string[] };
    const unknown: string[] = [];
    for (const { path, route } of routes) {
      if (route.to === "career") career[route.kind].push(path);
      else if (route.to === "recording") recordings[route.kind].push(path);
      else unknown.push(path.split(/[\\/]/).pop() ?? path);
    }
    for (const kind of ["structured", "broad"] as const) if (career[kind].length) await addContextFiles(kind, career[kind]);
    for (const kind of ["interview", "practice"] as const) if (recordings[kind].length) await addRecordingFiles(recordings[kind], kind);
    if (unknown.length) showToast(`Not sure what ${unknown.length === 1 ? unknown[0] : `${unknown.length} files`} ${unknown.length === 1 ? "is" : "are"}. Add ${unknown.length === 1 ? "it" : "them"} from Profile or Interviews.`);
  };
  filePasteRef.current = async (text, html) => {
    const route = routePaste(text, { interviews: FEATURES.interviews });
    if (route.to === "unknown") return;
    try {
      if (route.to === "recording-text") {
        const result = await window.sensei.content.importRecordingText(text, "interview", null);
        const added = newlyAdded(result);
        showToast("Added your notes to Interviews as a real interview", added.length ? () => void undoAdded(added) : undefined);
        return;
      }
      // A posting or job links pasted on the window open the add-job panel to confirm their fields (#516, U183).
      if (!FEATURES.candidates) { openAddJob(route.to === "job-links" ? { kind: "link", urls: route.urls } : { kind: "paste", text: route.text, html }); return; }
      const inputs = route.to === "job-links" ? route.urls.map((url) => ({ kind: "link" as const, url })) : [{ kind: "paste" as const, text: route.text, html }];
      for (const input of inputs) {
        const before = new Set(queueRef.current.items.map((item) => item.id));
        const ahead = await queueJob(input, true);
        const added = queueRef.current.items.find((item) => !before.has(item.id));
        showToast(`Job added to the queue. ${ahead ? `${plural(ahead, "job")} ahead of it.` : "It's next."}`, added ? () => void removeQueued(added.id) : undefined);
      }
    } catch (caught) { showToast(messageOf(caught, "Couldn't add what you pasted.")); }
  };
  useEffect(() => {
    const hasFiles = (event: DragEvent) => Boolean(event.dataTransfer?.types.includes("Files"));
    let depth = 0;
    const enter = (event: DragEvent) => { if (hasFiles(event)) { depth += 1; setDropping(true); } };
    const leave = (event: DragEvent) => { if (hasFiles(event)) { depth = Math.max(0, depth - 1); if (!depth) setDropping(false); } };
    // A file dropped outside a drop area would make the window open that file in place of the app.
    const over = (event: DragEvent) => { if (hasFiles(event)) event.preventDefault(); };
    // Reset on the way down: a page drop area may stop the drop before it reaches the window.
    const reset = () => { depth = 0; setDropping(false); };
    const drop = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      const handled = event.defaultPrevented;
      event.preventDefault();
      if (handled || workspaceStatusRef.current !== "ready") return;
      const paths = [...(event.dataTransfer?.files ?? [])].map((file) => window.sensei.files.pathForFile(file)).filter(Boolean);
      if (paths.length) void fileDropRef.current(paths);
    };
    const paste = (event: ClipboardEvent) => {
      if (event.defaultPrevented || isTypingTarget(event.target as HTMLElement | null) || workspaceStatusRef.current !== "ready") return;
      const text = event.clipboardData?.getData("text/plain") ?? "";
      if (!text.trim()) return;
      event.preventDefault();
      // The page's own formatting rides along, so headings and lists survive (#505).
      void filePasteRef.current(text, event.clipboardData?.getData("text/html") || undefined);
    };
    window.addEventListener("dragenter", enter);
    window.addEventListener("dragleave", leave);
    window.addEventListener("dragover", over);
    window.addEventListener("drop", reset, true);
    window.addEventListener("dragend", reset);
    window.addEventListener("drop", drop);
    window.addEventListener("paste", paste);
    return () => { window.removeEventListener("dragenter", enter); window.removeEventListener("dragleave", leave); window.removeEventListener("dragover", over); window.removeEventListener("drop", reset, true); window.removeEventListener("dragend", reset); window.removeEventListener("drop", drop); window.removeEventListener("paste", paste); };
  }, []);
  // New career files since the user last reviewed Career context (first run: everything counts as seen).
  const [knownContext, setKnownContext] = useState<string[] | null>(() => { try { const raw = readSaved("sensei-known-context"); return raw ? JSON.parse(raw) as string[] : null; } catch { return null; } });
  const contextFiles = filePaths(tree).filter((path) => path.startsWith("context/"));
  const newContextFiles = knownContext ? contextFiles.filter((path) => !knownContext.includes(path)) : [];
  function markContextReviewed() {
    setKnownContext(contextFiles);
    writeSaved("sensei-known-context", JSON.stringify(contextFiles));
  }
  useEffect(() => { if (knownContext === null && contextFiles.length) markContextReviewed(); }, [knownContext === null, contextFiles.length]);
  const [storyBankPath, setStoryBankPath] = useState<string | null>(null);
  // The badge counts recordings added since the list was last opened; the tab counts all worth reading (U134).
  // Job Search runs in the main process; the app hears its progress and result on every page.
  const [searchStatus, setSearchStatus] = useState<SearchStatus>({ running: false, source: null, progress: null, startedAt: null });
  const [searchNew, setSearchNew] = useState(0);
  const searchFinishedRef = useRef<(run: SearchRun | null) => void>(() => undefined);
  // Setup readiness follows the workspace, profile, settings, and files; while a required step is missing it is
  // checked again every 15 seconds (for example, Agy finishing its sign-in in the panel).
  useEffect(() => { if (workspace.status === "ready") void loadReadiness(); }, [workspace, candidateProfile, resumeSettings, tree, settingsModalOpen]);
  // Agy finishing its sign-in is announced by the main process (#326), so the count never waits for another reload.
  useEffect(() => window.sensei.setup.onChanged(() => void loadReadiness()), []);
  useEffect(() => {
    if (workspace.status !== "ready" || readiness?.ready) return;
    const timer = window.setInterval(() => void loadReadiness(), 15_000);
    return () => window.clearInterval(timer);
  }, [workspace.status, readiness?.ready]);
  useEffect(() => { if (FEATURES.interviewProfile && workspace.status === "ready") void window.sensei.profile.preview().then((preview) => setStoryBankPath(preview.storyBankPath)).catch(() => undefined); }, [workspace.status, jobTree]);
  const [favoriteIds, setFavoriteIds] = useState<Set<string>>(storedFavoriteJobIds);
  useEffect(() => onFavoritesChanged(setFavoriteIds), []);
  const [recentJobIds, setRecentJobIds] = useState<string[]>(() => { try { return JSON.parse(readSaved("sensei-recent-jobs") ?? "[]") as string[]; } catch { return []; } });
  useEffect(() => {
    if (!activeJobId) return;
    setRecentJobIds((current) => {
      const next = [activeJobId, ...current.filter((id) => id !== activeJobId)].slice(0, 8);
      writeSaved("sensei-recent-jobs", JSON.stringify(next));
      return next;
    });
  }, [activeJobId]);
  const [navigationHistory, setNavigationHistory] = useState<WorkspaceLocation[]>([{ kind: "jobs-home" }]);
  const [navigationIndex, setNavigationIndex] = useState(0);
  const previewRequestId = useRef(0);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    writeSaved("sensei-theme", theme);
    writeSaved("sensei-theme-v2", theme);
  }, [theme]);
  useEffect(() => { writeSaved("sensei-left-panel-width", String(leftPanelWidth)); }, [leftPanelWidth]);
  useEffect(() => { writeSaved("sensei-right-panel-width", String(rightPanelWidth)); }, [rightPanelWidth]);
  useEffect(() => { writeSaved("sensei-left-panel-state", leftPanelOpen ? "open" : "closed"); }, [leftPanelOpen]);
  useEffect(() => { writeSaved("sensei-right-panel-state", rightPanelOpen ? "open" : "closed"); }, [rightPanelOpen]);
  useEffect(() => {
    const toggleSearch = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setSearchOpen((open) => !open);
      }
    };
    window.addEventListener("keydown", toggleSearch);
    return () => window.removeEventListener("keydown", toggleSearch);
  }, []);
  useEffect(() => {
    const navigateWithKeyboard = (event: KeyboardEvent) => {
      const back = (event.altKey && event.key === "ArrowLeft") || ((event.metaKey || event.ctrlKey) && event.key === "[");
      const forward = (event.altKey && event.key === "ArrowRight") || ((event.metaKey || event.ctrlKey) && event.key === "]");
      if (!back && !forward) return;
      const target = event.target as HTMLElement | null;
      if (target?.matches("input, textarea, select, [contenteditable='true']")) return;
      event.preventDefault();
      navigateHistory(back ? -1 : 1);
    };
    window.addEventListener("keydown", navigateWithKeyboard);
    return () => window.removeEventListener("keydown", navigateWithKeyboard);
  }, [navigationHistory, navigationIndex]);

  function panelMaximum(side: "left" | "right"): number {
    const oppositeWidth = side === "left"
      ? (layout.agy ? rightPanelWidth + GRIP : 0)
      : (layout.docked ? leftPanelWidth : 0) + GRIP;
    const minimum = side === "left" ? LEFT_PANEL_MIN : RIGHT_PANEL_MIN;
    const hardMaximum = side === "left" ? LEFT_PANEL_MAX : RIGHT_PANEL_MAX;
    return Math.max(minimum, Math.min(hardMaximum, windowWidth - oppositeWidth - PAGE_MIN));
  }

  function setPanelWidth(side: "left" | "right", width: number) {
    const minimum = side === "left" ? LEFT_PANEL_MIN : RIGHT_PANEL_MIN;
    const next = Math.round(Math.max(minimum, Math.min(panelMaximum(side), width)));
    if (side === "left") setLeftPanelWidth(next);
    else setRightPanelWidth(next);
  }

  function beginPanelResize(side: "left" | "right", event: ReactPointerEvent<HTMLDivElement>) {
    event.preventDefault();
    const startX = event.clientX;
    // From the width on screen: in a narrow window the panel is narrower than the user's own width.
    const startWidth = side === "left" ? leftPanelWidth : layout.agy;
    const move = (pointerEvent: PointerEvent) => {
      const delta = pointerEvent.clientX - startX;
      if (side === "left" && startWidth + delta <= LEFT_PANEL_COLLAPSE_THRESHOLD) {
        setLeftPanelOpen(false);
        return;
      }
      setPanelWidth(side, startWidth + (side === "left" ? delta : -delta));
    };
    const finish = () => {
      document.body.classList.remove("is-resizing-panels");
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", finish);
      window.removeEventListener("pointercancel", finish);
    };
    document.body.classList.add("is-resizing-panels");
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", finish);
    window.addEventListener("pointercancel", finish);
  }

  function resizePanelWithKeyboard(side: "left" | "right", event: ReactKeyboardEvent<HTMLDivElement>) {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    const direction = event.key === "ArrowRight" ? 1 : -1;
    const width = side === "left" ? leftPanelWidth : layout.agy;
    setPanelWidth(side, width + direction * (side === "left" ? 20 : -20));
  }

  async function refresh(silent = false, changedPaths: string[] = []) {
    if (!silent) { setLoading(true); setError(null); }
    try {
      const summary = await window.sensei.workspace.getSummary();
      // Known before the page is chosen, so setup never flashes up after the last job is deleted (#666).
      if (FEATURES.overview && summary.status === "ready" && summary.jobCount === 0) setDeletedJobs(await window.sensei.jobs.listDeleted().catch(() => []));
      setWorkspace(summary);
      if (summary.status === "ready") {
        // The jobs show as soon as they are read, not after the file trees and settings (#729).
        const jobsRead = window.sensei.jobs.list().then(setJobs);
        const [nextTree, nextBase, , nextJobTree, nextSettings, nextProfile] = await Promise.all([window.sensei.files.listTree(), window.sensei.files.getBaseResume(), jobsRead, window.sensei.jobs.listTree(), window.sensei.settings.get(), window.sensei.profile.get()]);
        setTree(nextTree);
        setBaseResume(nextBase);
        setResumeSettings(nextSettings);
        setDeletedJobs(FEATURES.overview ? await window.sensei.jobs.listDeleted().catch(() => []) : []);
        setJobTree(nextJobTree);
        setCandidateProfile(nextProfile);
        const defaultCareerPaths = selectionInitialized ? selectedCareerPaths : [...filePaths(nextTree).filter((path) => path.startsWith("context/structured/") && path !== "context/structured/README.md"), ...[nextSettings.baseResumePath, ...nextSettings.secondaryResumePaths, nextSettings.linkedinProfilePath].filter((path): path is string => Boolean(path))];
        if (!selectionInitialized) { setSelectedCareerPaths(defaultCareerPaths); setSelectionInitialized(true); }
        // A change inside job folders the context does not use cannot change the manifest.
        const jobFilesOnly = changedPaths.length > 0 && changedPaths.every((path) => path.startsWith("jobs/") && !selectedJobFiles.includes(path));
        if (nextBase && !(jobFilesOnly && selectionInitialized)) {
          setContextManifest(await window.sensei.context.getManifest({ careerPaths: defaultCareerPaths, structuredPaths: defaultCareerPaths.filter((path) => path.startsWith("context/structured/")), broadPaths: defaultCareerPaths.filter((path) => path.startsWith("context/broad/")), jobPaths: selectionInitialized ? selectedJobFiles : [], jobIds: [] }));
        } else if (!nextBase) {
          setContextManifest(null);
        }
      }
    } catch (caught) { if (!silent) setError(messageOf(caught, "Unable to read the workspace.")); }
    finally { if (!silent) setLoading(false); }
  }

  useEffect(() => { void refresh(); }, []);
  useEffect(() => {
    return window.sensei.workspace.onChanged((paths) => { void refresh(true, paths); });
  }, [selectionInitialized, selectedCareerPaths, selectedJobFiles]);

  async function applyLocation(location: WorkspaceLocation) {
    if (location.kind === "document") {
      const requestId = ++previewRequestId.current;
      setSelectedPath(location.relativePath);
      setActiveJobId(location.jobId);
      setError(null);
      try {
        const nextPreview = await window.sensei.files.preview(location.relativePath);
        if (requestId === previewRequestId.current) setPreview(nextPreview);
      } catch (caught) {
        if (requestId === previewRequestId.current) {
          setPreview(null);
          setError(messageOf(caught, "Unable to preview that file."));
        }
      }
      return;
    }
    previewRequestId.current += 1;
    setSelectedPath(null);
    setPreview(null);
    setActiveJobId(location.kind === "job" ? location.jobId : null);
    setError(null);
  }

  function pushLocation(location: WorkspaceLocation) {
    setNavigationHistory((current) => [...current.slice(0, navigationIndex + 1), location].slice(-60));
    setNavigationIndex((current) => Math.min(current + 1, 59));
    void applyLocation(location);
  }


  function currentReturnLocation(jobId: string | null): JobLocation | PageLocation {
    const current = navigationHistory[navigationIndex];
    if (current?.kind === "job" || current?.kind === "search-home" || current?.kind === "interviews-home" || current?.kind === "mock-home" || current?.kind === "context-home" || current?.kind === "setup-home" || current?.kind === "pipeline-home" || current?.kind === "docs-home" || current?.kind === "settings-home" || current?.kind === "agy-home" || current?.kind === "postings-home" || current?.kind === "reports-home" || current?.kind === "overview-home") return current;
    if (current?.kind === "document") return current.returnTo;
    return jobId ? { kind: "job", jobId, tab: "overview" } : { kind: "jobs-home" };
  }

  async function selectFile(relativePath: string, anchor?: string) {
    if (relativePath === selectedPath && preview) return;
    if (!(await leaveEdits())) return;
    const jobId = relativePath.match(/^jobs\/([^/]+)/)?.[1] ?? null;
    pushLocation({ kind: "document", relativePath, jobId, anchor, returnTo: currentReturnLocation(jobId) });
  }

  async function closeDocument() {
    if (!(await leaveEdits())) return;
    const current = navigationHistory[navigationIndex];
    if (current?.kind === "document") {
      const nextHistory = navigationHistory.map((entry, index) => index === navigationIndex ? current.returnTo : entry);
      setNavigationHistory(nextHistory);
      void applyLocation(current.returnTo);
    }
  }

  async function navigateHistory(direction: -1 | 1) {
    const nextIndex = navigationIndex + direction;
    const next = navigationHistory[nextIndex];
    if (!next) return;
    if (!(await leaveEdits())) return;
   
    setNavigationIndex(nextIndex);
    void applyLocation(next);
  }

  function openSearchResult(result: SearchResult) {
    // A Job result is the job itself, not a file in its folder (#580).
    if (result.kind === "job" && result.jobId) { void openJob(result.jobId); return; }
    if (!result.relativePath) return;
    if (result.jobId) setActiveJobId(result.jobId);
    setTreeRevealPath(result.relativePath);
    void selectFile(result.relativePath);
  }

  // Recruiter Edition: a job picked in the Pipeline for another candidate opens once that candidate has loaded.
  useEffect(() => {
    if (!FEATURES.candidates || !jobs.length) return;
    let pending: string | null = null;
    pending = takeRequest(OPEN_JOB_REQUEST);
    if (pending && jobs.some((job) => job.id === pending)) openJob(pending);
  }, [jobs.length > 0]);

  async function openJob(jobId: string) {
    if (!(await leaveEdits())) return;
    pushLocation({ kind: "job", jobId, tab: "overview" });
  }

  /** Profile on its Sources tab, also when Profile is already open on another tab (it remembers the last one). */
  async function openSources() {
    if (!(await leaveEdits())) return;
    setProfileVisit((visit) => visit + 1);
    if (currentLocation.kind !== "context-home") pushLocation({ kind: "context-home" });
  }
  async function showPage(kind: PageLocation["kind"]) {
    // Already there: nothing is left, so nothing is asked or marked as saved.
    if (currentLocation.kind === kind) return;
    if (!(await leaveEdits())) return;
    pushLocation({ kind });
  }
  /** A sidebar entry: its page, on that part. On the page already, only the part changes; either way unsaved edits ask first. */
  async function openPart(location: PageLocation, choose: () => void) {
    if (!(await leaveEdits())) return;
    choose();
    if (currentLocation.kind !== location.kind) pushLocation(location);
  }
  /** Settings is a page (#561); the Recruiter Edition keeps its small dialog. */
  function openSettings() { if (FEATURES.candidates) setSettingsModalOpen(true); else void showPage("settings-home"); }
  // Asked for from inside a page (the call sheet's blank answers, #643); leaving asks about unsaved edits as usual.
  const openSettingsRef = useRef<() => void>(() => undefined);
  openSettingsRef.current = () => openSettings();
  useEffect(() => {
    const open = () => openSettingsRef.current();
    window.addEventListener(OPEN_SETTINGS_EVENT, open);
    return () => window.removeEventListener(OPEN_SETTINGS_EVENT, open);
  }, []);
  function showJobsHome() { showPage("jobs-home"); }
  /** Opens Jobs on one status view with only the given quick filter on, so the list is the jobs a count named. */
  function showJobsList(tab: JobsTab, filter: JobsFilter = "all") {
    writeSession("jobs:query", "");
    writeSession("jobs:facets", NO_FACETS);
    writeSession("jobs:filter", filter);
    setJobsStatusGroup(tab);
    showPage("jobs-home");
  }

  /** The page of a line's job; the page then shows the line (agy-line.ts). */
  function openLine(about: LineRef) { void openJobView(about.jobId, "application"); }
  useLineNews((about, ask) => {
    const job = jobsRef.current.find((candidate) => candidate.id === about.jobId);
    showToast(`${ask.state === "changed" ? "Agy changed a line" : ask.state === "same" ? "Agy changed nothing" : "Agy gave no answer about a line"} in the ${about.document} for ${job ? jobCompany(job) : "a job"}.`, undefined, () => { openLine(about); showLine(about); });
  });
  async function openJobView(jobId: string, tab: JobWorkspaceTab, roundId?: string) {
    const current = navigationHistory[navigationIndex];
    if (current?.kind === "job" && current.jobId === jobId && current.tab === tab && current.roundId === roundId) return;
    if (!(await leaveEdits())) return;
    pushLocation({ kind: "job", jobId, tab, roundId });
  }

  function insertJobPrompt(action: Pick<JobAction, "prompt" | "label"> & Partial<Pick<JobAction, "id" | "jobId">>) {
    // Drafting a saved job is the app's own step: the job joins the queue (it never interrupts a running job).
    if (action.id === DRAFT_ACTION_ID && action.jobId) { void draftSavedJob(action.jobId); return; }
    promptRequestId.current += 1;
    setRightPanelOpen(true);
    setPromptRequest({ id: promptRequestId.current, text: action.prompt, label: action.label, task: taskForAction(action.id ?? "") as NonNullable<PromptRequest["task"]> });
  }

  /** The last conversation about a job, looked up when its menu opens (#801). */
  async function conversationAbout(jobId: string): Promise<string | null> {
    return lastConversationOf(jobId, await window.sensei.terminal.conversations(), jobs, jobQueue.items)?.id ?? null;
  }

  /** Opens a conversation in the Agy panel. Agy restarts for it, so never while it drafts a job. */
  async function openConversation(id: string) {
    if (busyJobLabel) { showToast(`Agy is working on ${busyJobLabel}. Open the conversation when it is done.`); return; }
    try { await window.sensei.terminal.openConversation(id); setRightPanelOpen(true); } catch (caught) { setError(messageOf(caught, "Couldn't open that conversation.")); }
  }

  /** Runs a button from the Agy page through the path that already does that work (`src/shared/agy-actions.ts`). */
  function runAgyAction(action: AgyAction) {
    const run = action.run;
    if (run.kind === "prompt") { insertJobPrompt({ prompt: run.text, label: action.label, id: action.id }); return; }
    if (run.call === "new-conversation") {
      // Without Agy the panel holds a plain shell, which must not get Agy's command; the panel offers to get Agy (#646).
      if (readiness?.agyInstalled === false) { setRightPanelOpen(true); return; }
      // Cleared in place (#110): the panel stays as it is and the queue counts the next job as the first.
      void window.sensei.terminal.write("/clear\r").then(() => { jobsInConversation.current = 0; showToast("Started a new conversation. Your files are not touched."); }, (caught) => setError(messageOf(caught, "Couldn't start a new conversation.")));
      return;
    }
    if (run.call === "open-conversations") return;
    if (run.call === "open-recordings") { writeSession(INTERVIEWS_VIEW_KEY, "learned"); showPage("interviews-home"); return; }
    if (run.call === "open-job-search") { showPage("search-home"); return; }
    setError(null);
    void window.sensei.jobSearch.run(run.call === "search-watched" ? "watched" : "search").then(
      () => showToast(run.call === "search-watched" ? "Checking watched companies. Matches appear in Job Search." : "Search started. You'll be told when it finishes."),
      (caught) => setError(messageOf(caught, "Unable to start the search.")));
  }

  /** Why a draft asked for on a job's page didn't start; that page says it at its button. */
  const [draftProblem, setDraftProblem] = useState<{ jobId: string; message: string } | null>(null);
  async function draftSavedJob(jobId: string): Promise<void> {
    setError(null); setDraftProblem(null);
    try {
      // Already waiting: it moves to the front instead of standing in the line twice (#823).
      const waiting = queueItemFor(queueRef.current, jobId);
      const ahead = waiting?.status === "queued"
        ? (await saveQueue(moveToFront(queueRef.current, waiting.id)), queueRef.current.items.some((item) => item.status === "running") ? 1 : 0)
        : await queueJob({ kind: "saved", jobId }, true);
      showToast(ahead ? "Next in line, after the job Agy is drafting now." : "Next in line for Agy.");
    } catch (caught) {
      const message = messageOf(caught, "Unable to send this job for drafts.");
      if (currentLocation.kind === "job" && viewedJob?.id === jobId) setDraftProblem({ jobId, message });
      else setError(message);
    }
  }

  // Read by Undo, which runs after later renders.
  const jobsRef = useRef(jobs);
  jobsRef.current = jobs;

  /** Saves tracker fields. A status move returns its Undo. `undoOf` is the status an Undo takes back: a job moved again since then keeps its later status (#586). */
  async function updateTracker(jobId: string, update: JobTrackerUpdate, options: { quiet?: boolean; undoOf?: TrackerStatus } = {}): Promise<(() => Promise<void>) | undefined> {
    const now = jobsRef.current.find((candidate) => candidate.id === jobId);
    if (!undoApplies(now, options.undoOf)) return;
    setError(null);
    try {
      const job = jobs.find((candidate) => candidate.id === jobId);
      // The first save keeps the derived status and applied date, so editing a note never resets a job to Saved.
      const derived = job && !job.tracker ? effectiveAppliedAt(job) : null;
      const seeded: JobTrackerUpdate = job && !job.tracker ? { status: effectiveStatus(job), ...(derived ? { appliedAt: derived } : {}), ...update } : update;
      const tracker = await window.sensei.jobs.updateTracker(jobId, seeded);
      setJobs((current) => current.map((job) => job.id === jobId ? { ...job, tracker } : job));
      if (now && tracker.status !== effectiveStatus(now)) setToasts((current) => withoutMovesOf(current, jobId));
      if (!job || (!update.status && update.archivedAt === undefined)) return;
      // An application already sent needs no draft: the job leaves the line, and Undo puts it back (#678).
      const line = queueRef.current;
      const waiting = update.status && effectiveStatus(job) === "saved" && update.status !== "saved" ? queueItemFor(line, jobId) : null;
      const left = waiting && waiting.status !== "running" ? waiting : null;
      if (left) await saveQueue(withoutJob(line, jobId));
      const undo = async () => {
        if (left && undoApplies(jobsRef.current.find((candidate) => candidate.id === jobId), tracker.status)) await saveQueue(withJobBack(queueRef.current, left, line));
        const drafted = draftedAgain(job, update);
        if (drafted) { await updateTracker(jobId, drafted, { quiet: true, undoOf: tracker.status }); return; }
        // Exactly what the job had before, unless it changed since: then only this change is taken back.
        const restored = await window.sensei.jobs.restoreTracker(jobId, job.tracker, tracker.updatedAt);
        if (restored !== undefined) {
          setJobs((current) => current.map((candidate) => candidate.id === jobId ? { ...candidate, tracker: restored } : candidate));
          setToasts((current) => withoutMovesOf(current, jobId));
          return;
        }
        const current = jobsRef.current.find((candidate) => candidate.id === jobId)?.tracker ?? tracker;
        await updateTracker(jobId, update.status ? undoMove(job, tracker, current) : { archivedAt: job.tracker?.archivedAt ?? null }, { quiet: true, undoOf: update.status && tracker.status });
      };
      if (!options.quiet && update.status && update.status !== effectiveStatus(job)) {
        showToast(`${movedLine({ ...job, tracker })}${left ? ". It no longer waits for Agy." : ""}`, () => void undo(), undefined, jobId);
      }
      return undo;
    } catch (caught) { setError(messageOf(caught, "Unable to save the job status.")); }
  }

  function showToast(message: string, undo?: () => void, open?: () => void, movedJobId?: string) {
    const id = Date.now() + Math.random();
    setToasts((current) => withToast(current, { id, message, undo, open, movedJobId }));

  }

  // Applications with no reply archive themselves once the user said yes (#650; electron/auto-archive.ts owns the rule).
  // Checked when the app opens a workspace, every hour, and when the choice changes.
  const [archiveDays, setArchiveDays] = useState<AutoArchiveDays | undefined>(undefined);
  const archiving = useRef(false);
  /** Starred jobs and jobs waiting for Agy stay where they are. */
  const neverArchived = () => [...storedFavoriteJobIds(), ...queueRef.current.items.flatMap((item) => item.jobId ? [item.jobId] : [])];
  async function sweepQuiet(firstYes = false) {
    if (archiving.current) return;
    archiving.current = true;
    try {
      const archived = await window.sensei.jobs.archiveQuiet(neverArchived());
      if (!archived.length) return;
      await refresh(true);
      const undo = async () => {
        try {
          if (firstYes) setArchiveDays(await window.sensei.jobs.setAutoArchiveDays(null));
          await window.sensei.jobs.undoArchive(archived);
          await refresh(true);
        } catch (caught) { setError(messageOf(caught, "Couldn't bring those applications back.")); }
      };
      // Stays until it is closed: jobs that leave Active must not do so unseen.
      setToasts((current) => withToast(current, { keep: true, id: Date.now() + Math.random(), message: `${plural(archived.length, "application")} with no reply archived. ${archived.length === 1 ? "It still counts" : "They still count"} as applied.`, undo: () => void undo(), open: () => showJobsList("archived"), openLabel: "Show" }));
    } catch (caught) { setError(messageOf(caught, "Couldn't archive applications with no reply.")); }
    finally { archiving.current = false; }
  }
  const sweepRef = useRef(sweepQuiet);
  sweepRef.current = sweepQuiet;
  useEffect(() => {
    if (!FEATURES.overview || workspace?.status !== "ready") return;
    void window.sensei.jobs.autoArchiveDays().then((days) => { setArchiveDays(days); if (days !== null) void sweepRef.current(); }, () => undefined);
    const timer = window.setInterval(() => void sweepRef.current(), 3_600_000);
    return () => window.clearInterval(timer);
  }, [workspace?.status, workspace?.path]);
  /** Overview's line and the Jobs menu: archives them now, and from then on by itself. */
  async function startAutoArchive() {
    const kept = new Set(neverArchived());
    const quiet = staleApplications(jobs);
    const count = quiet.filter((job) => !kept.has(job.id)).length;
    const staying = quiet.length - count;
    if (!count) { showToast("These are starred or waiting for Agy, so they stay."); return; }
    if (!(await askConfirm({ title: `Archive ${plural(count, "application")} with no reply?`, body: `${count === 1 ? "It leaves Active but still counts" : "They leave Active but still count"} as applied, and nothing is deleted.${staying ? ` ${staying} more ${staying === 1 ? "stays because it is" : "stay because they are"} starred or waiting for Agy.` : ""} From now on JobSensei archives an application by itself after ${STALE_DAYS} days with no news. You can change that in Settings, under Privacy and data.`, confirmLabel: "Archive", risk: "none" }))) return;
    try { setArchiveDays(await window.sensei.jobs.setAutoArchiveDays(STALE_DAYS)); } catch (caught) { setError(messageOf(caught, "Couldn't save that choice.")); return; }
    await sweepQuiet(true);
  }

  // When a run finishes: say what it found, then queue strong matches only if the user turned auto-draft on.
  searchFinishedRef.current = (run) => {
    if (!FEATURES.jobSearch) return;
    void (async () => {
      if (!run) { showToast("The job search stopped unexpectedly."); return; }
      const current = await window.sensei.jobSearch.get().catch(() => null);
      if (!current) return;
      const picks = run.status === "done" ? autoDraftPicks(current.state, current.settings, new Date(), effectiveBehavior(candidateProfile?.preferences.agy).search) : [];
      let sent = 0;
      for (const item of picks) { try { await queueJob({ kind: "found", id: item.id, auto: true }, false); sent += 1; } catch { break; } }
      setSearchNew(current.state.items.filter((item) => item.status === "new").length - sent);
      notify(run.status === "failed" ? "Job search didn't finish" : "Job search finished", run.status === "failed" ? run.error ?? "" : `${run.added} new match${run.added === 1 ? "" : "es"}${sent ? `; ${sent} sent for drafts` : ""}. Open Job Search to see them.`);
    })();
  };
  // A scheduled search (app closed or in the background) writes its matches to disk and marks strong ones for drafts.
  // The app checks on start, on focus, and every minute: it shows the new count and queues the marked drafts.
  const pendingBusy = useRef(false);
  async function pickUpScheduled() {
    if (!FEATURES.jobSearch) return;
    const current = await window.sensei.jobSearch.get().catch(() => null);
    if (!current) return;
    setSearchStatus((status) => status.running && !status.scheduled ? status : current.status);
    setSearchNew(current.state.items.filter((item) => item.status === "new").length);
    if (!current.state.pendingDrafts.length || pendingBusy.current) return;
    pendingBusy.current = true;
    try {
      const done: string[] = [];
      for (const id of current.state.pendingDrafts) {
        const item = current.state.items.find((candidate) => candidate.id === id);
        if (item?.status === "new") { try { await queueJob({ kind: "found", id, auto: true }, false); } catch { break; } }
        done.push(id);
      }
      if (done.length) {
        await window.sensei.jobSearch.clearPending(done);
        showToast(`Sent ${done.length} strong match${done.length === 1 ? "" : "es"} from the scheduled search for drafts.`);
      }
    } finally { pendingBusy.current = false; }
  }
  useEffect(leaveBoxOnClose, []);
  useEffect(() => {
    if (!FEATURES.jobSearch) return;
    const onFocus = () => void pickUpScheduled();
    window.addEventListener("focus", onFocus);
    const timer = window.setInterval(() => void pickUpScheduled(), 60_000);
    return () => { window.removeEventListener("focus", onFocus); window.clearInterval(timer); };
  }, [workspace?.path]);
  useEffect(() => {
    if (!FEATURES.jobSearch) return;
    void pickUpScheduled();
    const offStatus = window.sensei.jobSearch.onStatus(setSearchStatus);
    const offFinished = window.sensei.jobSearch.onFinished((run) => searchFinishedRef.current(run));
    const offUpdated = window.sensei.jobSearch.onUpdated((state) => setSearchNew(state.items.filter((item) => item.status === "new").length));
    const offRated = window.sensei.jobSearch.onRated((message) => notify("Light rating finished", message));
    return () => { offStatus(); offFinished(); offUpdated(); offRated(); };
  }, [workspace?.path]);

  // Making a job's PDFs marks a drafted job applied (regular app), with Undo back to Drafted.
  const pdfsCreatedRef = useRef<(jobId: string) => void>(() => undefined);
  pdfsCreatedRef.current = (jobId) => {
    const job = jobs.find((candidate) => candidate.id === jobId);
    if (!FEATURES.pdfsMarkApplied || !job || !readyToSend(job)) return;
    const now = new Date();
    const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
    void updateTracker(jobId, { status: "applied", appliedAt: today }, { quiet: true }).then((undo) =>
      showToast(`${jobCompany(job)}: PDFs made, marked as applied`, undo && (() => void undo()), undefined, jobId));
  };
  useEffect(() => {
    const onPdfs = (event: Event) => pdfsCreatedRef.current(String((event as CustomEvent).detail ?? ""));
    window.addEventListener("sensei-pdfs-created", onPdfs);
    return () => window.removeEventListener("sensei-pdfs-created", onPdfs);
  }, []);

  useEffect(() => {
    const onAnnounce = (event: Event) => {
      const detail = (event as CustomEvent<string | { message: string; undo: () => void } | null>).detail;
      if (detail && typeof detail === "object") showToast(detail.message, detail.undo);
      else showToast(detail ?? "");
    };
    window.addEventListener("sensei-announce", onAnnounce);
    return () => window.removeEventListener("sensei-announce", onAnnounce);
  }, []);

  /** A desktop notification when the window is in the background; a toast when it is in front. */
  function notify(title: string, body: string) {
    if (!notificationsOn) return;
    if (document.hasFocus()) { showToast(`${title}. ${body}`); return; }
    try { new Notification(title, { body, silent: false }); } catch { showToast(`${title}. ${body}`); }
  }
  /** A press of the system-wide shortcut: the copied link goes through the same path as the Add jobs box. */
  async function addFromShortcut(url: string | null) {
    if (!url) { notify("No job link copied", "Copy a job posting's link, then press the shortcut again."); return; }
    shortcutAdding.current = true;
    try {
      const ahead = await queueJob({ kind: "link", url }, true);
      notify("Job added to the queue", ahead ? `${plural(ahead, "job")} ahead of it.` : "It's next.");
    } catch (caught) {
      notify("Couldn't add this job", messageOf(caught, "Paste the job description in Add jobs instead."));
    } finally {
      shortcutAdding.current = false;
    }
  }
  const addFromShortcutRef = useRef(addFromShortcut);
  addFromShortcutRef.current = addFromShortcut;
  useEffect(() => window.sensei.queue.onAddJobShortcut((press) => void addFromShortcutRef.current(press.url)), []);
  useEffect(() => {
    writeSaved("sensei-add-job-shortcut", addJobShortcutOn ? "on" : "off");
    if (workspace.status !== "ready") return;
    void window.sensei.queue.setAddJobShortcut(addJobShortcutOn).then((state) => {
      if (state.enabled && !state.registered) showToast("Another app is using ⌥⇧⌘J (Ctrl Alt Shift J), so the add-job shortcut is off. Close that app and turn it on again from ⌘K.");
    }).catch(() => undefined);
  }, [addJobShortcutOn, workspace.status]);

  async function updateContext(careerPaths: string[], jobPaths: string[]) {
    setError(null);
    try {
      setContextManifest(await window.sensei.terminal.setContext({
        careerPaths,
        structuredPaths: careerPaths.filter((path) => path.startsWith("context/structured/")),
        broadPaths: careerPaths.filter((path) => path.startsWith("context/broad/")),
        jobPaths,
        jobIds: [],
      }));
    }
    catch (caught) { setError(messageOf(caught, "Unable to update terminal context.")); }
  }

  async function togglePath(path: string, checked: boolean) {
    const isJobPath = path.startsWith("jobs/");
    const sourceTree = isJobPath ? jobTree : tree;
    const node = findNode(sourceTree, path);
    const paths = (node ? filePaths([node]) : [path]).filter((candidate) => candidate !== "context/denylist.md");
    const setter = isJobPath ? setSelectedJobFiles : setSelectedCareerPaths;
    const current = isJobPath ? selectedJobFiles : selectedCareerPaths;
    const next = checked ? [...new Set([...current, ...paths])] : current.filter((value) => !paths.includes(value));
    setter(next);
    await updateContext(isJobPath ? selectedCareerPaths : next, isJobPath ? next : selectedJobFiles);
  }

  async function chooseResume(role: "base" | "secondary" | "linkedin") {
    setError(null);
    try { await applyResumeSettings(await window.sensei.settings.chooseResume(role)); }
    catch (caught) { setError(messageOf(caught, "Unable to update resume sources.")); }
  }
  async function applyResumeSettings(nextSettings: Settings) {
    // A conversation that drafted from the old base resume would copy its lines, so the next job starts a new one (#839).
    if (nextSettings.baseResumePath !== baseResume && jobsInConversation.current > 0) jobsInConversation.current = CONTINUE_LIMIT;
    setResumeSettings(nextSettings);
    setBaseResume(nextSettings.baseResumePath);
    const nextCareerPaths = [...new Set([...selectedCareerPaths, nextSettings.baseResumePath, ...nextSettings.secondaryResumePaths, nextSettings.linkedinProfilePath]
      .filter((path): path is string => Boolean(path)))];
    setSelectedCareerPaths(nextCareerPaths);
    await updateContext(nextCareerPaths, selectedJobFiles);
    await refresh();
  }

  /** What each Setup action does in the app (Setup page and the first-run flow). */
  function runSetupAction(action: ReadinessItem["action"]) {
    if (action === "resume" || action === "other-resumes") void chooseResume(action === "resume" ? "base" : "secondary").then(() => loadReadiness());
    else if (action === "agy") setRightPanelOpen(true);
    else if (action === "context") void openSources();
    else if (action === "folder") void window.sensei.files.reveal("").catch(() => undefined);
    else if (action !== "none") openSettings();
  }

  /** Files added from the app are copied into context, checked for Agy, and not flagged as "new" (the user just chose them). */
  /** Ticks one context file for Agy (recruiter notes are saved as one). */
  async function checkContextPath(path: string) {
    const nextCareerPaths = [...new Set([...selectedCareerPaths, path])];
    setSelectedCareerPaths(nextCareerPaths);
    await refresh();
    await updateContext(nextCareerPaths, selectedJobFiles);
    void loadReadiness();
  }

  async function addContextFiles(kind: "structured" | "broad", paths?: string[]) {
    setError(null);
    try {
      const result = paths ? await window.sensei.context.importPaths(paths, kind) : await window.sensei.context.addFiles(kind);
      if (!result.added.length && !result.skipped.length) return;
      const nextCareerPaths = [...new Set([...selectedCareerPaths, ...result.added])];
      setSelectedCareerPaths(nextCareerPaths);
      await refresh();
      await updateContext(nextCareerPaths, selectedJobFiles);
      const seen = [...new Set([...(knownContext ?? []), ...result.added])];
      setKnownContext(seen);
      writeSaved("sensei-known-context", JSON.stringify(seen));
      const copied = result.added.length - result.skipped.filter((item) => item.reason.startsWith("already added")).length;
      const skipped = result.skipped.filter((item) => !item.reason.startsWith("already added"));
      // New files are read into evidence rows to approve on Profile (U145); the check runs in the background.
      if (copied && FEATURES.dataAnalysis) void window.sensei.analysis.run().catch(() => undefined);
      const fresh = newlyAdded(result);
      showToast([copied ? `Added ${plural(copied, "file")} to career files${FEATURES.dataAnalysis ? ". Rows to approve will appear on Profile" : ", checked for Agy"}` : "", skipped.length ? `Skipped ${skipped.map((item) => `${item.name} (${item.reason})`).join("; ")}` : ""].filter(Boolean).join(". ") || "Those files were already in context", fresh.length ? () => void undoAdded(fresh) : undefined);
      void loadReadiness();
    } catch (caught) { setError(messageOf(caught, "Unable to add those files.")); }
  }

  /** The copies an import made this time (a file already there is reported, not copied again). */
  function newlyAdded(result: { added: string[]; skipped: Array<{ reason: string }> }): string[] {
    const existing = new Set(result.skipped.map((item) => /^already added as (.+)$/.exec(item.reason)?.[1]).filter(Boolean));
    return result.added.filter((path) => !existing.has(path.split("/").pop()));
  }
  /** Undo for a drop or paste: the copies go to the Trash; the user's originals were never moved. */
  async function undoAdded(paths: string[]) {
    try {
      for (const path of paths) await window.sensei.files.deletePath(path);
      setSelectedCareerPaths((current) => current.filter((path) => !paths.includes(path)));
      await refresh();
      showToast(paths.length === 1 ? "Removed it" : `Removed ${paths.length} files`);
    } catch (caught) { setError(messageOf(caught, "Couldn't remove those files.")); }
  }
  async function removeQueued(id: string) {
    const current = queueRef.current;
    const item = current.items.find((candidate) => candidate.id === id);
    if (!item || item.status !== "queued") { showToast("That job has already started."); return; }
    await saveQueue({ ...current, items: current.items.filter((candidate) => candidate.id !== id) });
    showToast("Removed it from the queue");
  }
  async function addRecordingFiles(paths: string[], kind: "interview" | "practice") {
    try {
      const result = await window.sensei.content.importRecordingPaths(paths, kind, null);
      const fresh = newlyAdded(result);
      const skipped = result.skipped.filter((item) => !item.reason.startsWith("already added"));
      showToast([fresh.length ? `Added ${plural(fresh.length, kind === "practice" ? "practice interview" : "recording")} to Interviews` : "", ...skipped.map((item) => `${item.name}: ${item.reason}`)].filter(Boolean).join(". ") || "Those recordings were already added", fresh.length ? () => void undoAdded(fresh) : undefined);
    } catch (caught) { showToast(messageOf(caught, "Couldn't add those recordings.")); }
  }

  async function removeSecondary(path: string) {
    if (!(await askConfirm({ title: `Remove ${path} from secondary resumes?`, body: "The file itself is not deleted.", confirmLabel: "Remove", risk: "none" }))) return;
    setError(null);
    try {
      const nextSettings = await window.sensei.settings.removeSecondary(path);
      setResumeSettings(nextSettings);
      const nextCareerPaths = selectedCareerPaths.filter((candidate) => candidate !== path);
      setSelectedCareerPaths(nextCareerPaths);
      await updateContext(nextCareerPaths, selectedJobFiles);
      await refresh();
    } catch (caught) { setError(messageOf(caught, "Unable to remove the secondary resume.")); }
  }

  async function deletePath(path: string) {
    const job = jobs.find((candidate) => candidate.relativePath === path);
    const applied = FEATURES.overview && job !== undefined && effectiveStatus(job) !== "saved";
    if (!(await askConfirm({ title: `Move ${job ? jobLabel(job) : path} to Trash?`, body: `You can recover it from your system Trash or Recycle Bin.${applied ? " It still counts as an application on Dashboard." : ""}`, confirmLabel: "Move to Trash", risk: "loses" }))) return;
    setError(null);
    try {
      const deletedPrefix = `${path}/`;
      const nextCareerPaths = selectedCareerPaths.filter((candidate) => candidate !== path && !candidate.startsWith(deletedPrefix));
      const nextJobFiles = selectedJobFiles.filter((candidate) => candidate !== path && !candidate.startsWith(deletedPrefix));
      await window.sensei.files.deletePath(path);
      const trashedJob = jobs.find((job) => job.relativePath === path);
      if (trashedJob && queueItemFor(queueRef.current, trashedJob.id)) await saveQueue(withoutJob(queueRef.current, trashedJob.id));
      if (selectedPath === path || selectedPath?.startsWith(deletedPrefix)) { setSelectedPath(null); setPreview(null); }
      setSelectedCareerPaths(nextCareerPaths);
      setSelectedJobFiles(nextJobFiles);
      await refresh();
      await updateContext(nextCareerPaths, nextJobFiles);
    } catch (caught) { setError(messageOf(caught, "Unable to move that file or folder to Trash.")); }
  }

  async function markdownSaved(nextPreview: FilePreview) {
    setPreview(nextPreview);
   
    const [nextTree, nextJobTree] = await Promise.all([window.sensei.files.listTree(), window.sensei.jobs.listTree()]);
    setTree(nextTree);
    setJobTree(nextJobTree);
    await updateContext(selectedCareerPaths, selectedJobFiles);
  }

  const configured = workspace.status === "ready" && Boolean(workspace.path);
  const resumeReady = readiness ? readiness.items.find((item) => item.id === "resume")?.state === "done" : workspace.hasBaseResume;
  // The Recruiter Edition has no first-run steps: a candidate is ready once their resume is in (recruiter plan R8).
  // Someone who deleted every job has still used the app: their applications stay in reach on Dashboard (#666).
  const jobsOnRecord = workspace.jobCount + deletedJobs.length;
  const needsSetup = configured && (FEATURES.candidates ? !resumeReady : !workspace.hasCandidateProfile || !resumeReady || (!onboardingDone && jobsOnRecord === 0));
  const setupView = setupShell({ needsSetup, candidates: FEATURES.candidates, jobCount: jobsOnRecord, signingIn: agySigningIn > 0, panelOpen: rightPanelOpen, onProfile: navigationHistory[navigationIndex]?.kind === "setup-home" });
  // The sign-in screen keeps its own width beside the directions; only the sidebar steps aside for it.
  const signInWidth = Math.min(520, windowWidth * 0.44);
  const layout = shellLayout({ window: windowWidth, sidebarOpen: leftPanelOpen && !setupView.firstRun, sidebarWidth: leftPanelWidth, agyOpen: setupView.panel, agyWidth: setupView.signIn ? signInWidth : rightPanelWidth });
  const agyCovers = layout.cover && !setupView.signIn;
  const sidebarFloats = sidebarFloat && !layout.docked && !setupView.firstRun;
  const sidebarShown = layout.docked || sidebarFloats;
  /** With room, shows or hides the sidebar and remembers it. Without, opens it over the page and saves nothing. */
  function toggleSidebar() {
    if (layout.fits) setLeftPanelOpen((open) => !open);
    else setSidebarFloat((open) => !open);
  }
  useDismiss(sidebarRef, sidebarFloats, () => { if (sidebarRef.current?.contains(document.activeElement)) sidebarButton.current?.focus(); setSidebarFloat(false); }, sidebarButton);
  useEffect(() => { if (layout.fits) setSidebarFloat(false); }, [layout.fits]);
  useEffect(() => { if (sidebarFloats) (sidebarRef.current?.querySelector<HTMLElement>('[aria-current="page"]') ?? sidebarRef.current?.querySelector<HTMLElement>(".side-nav button"))?.focus(); }, [sidebarFloats]);
  // Going to a page while Agy fills the window shows that page. An Agy opened by the same step stays.
  const shownLocation = navigationHistory[navigationIndex];
  useEffect(() => { if (wasCovered.current) setRightPanelOpen(false); }, [shownLocation]);
  useEffect(() => { wasCovered.current = agyCovers; });
  const activeJobIds = contextManifest?.selectedJobIds ?? [];
  const activeJobs = activeJobIds.map((id) => jobs.find((job) => job.id === id)).filter((job): job is JobFolderSummary => Boolean(job));
  const viewedPath = preview?.relativePath ?? selectedPath;
  const viewedJobId = viewedPath?.match(/^jobs\/([^/]+)/)?.[1] ?? activeJobId;
  viewedJobIdRef.current = viewedJobId;
  const viewedJob = viewedJobId ? jobs.find((job) => job.id === viewedJobId) ?? null : null;
  useEffect(() => {
    let cancelled = false;
    setInterviewOverview(null);
    // Editions without interviews register no interview handlers (src/shared/edition.ts), so nothing is asked for.
    if (!viewedJobId || !FEATURES.interviews) { setInterviewLoading(false); return; }
    setInterviewLoading(true);
    void window.sensei.interviews.getOverview(viewedJobId)
      .then((overview) => { if (!cancelled) setInterviewOverview(overview); })
      .catch(() => { if (!cancelled) setInterviewOverview(null); })
      .finally(() => { if (!cancelled) setInterviewLoading(false); });
    return () => { cancelled = true; };
  }, [viewedJobId, jobTree]);
  useEffect(() => {
    let cancelled = false;
    setApplicationStatus(null);
    if (!viewedJobId) { setApplicationLoading(false); return; }
    setApplicationLoading(true);
    void window.sensei.jobs.getApplicationStatus(viewedJobId)
      .then((status) => { if (!cancelled) setApplicationStatus(status); })
      .catch(() => { if (!cancelled) setApplicationStatus(null); })
      .finally(() => { if (!cancelled) setApplicationLoading(false); });
    return () => { cancelled = true; };
  }, [viewedJobId, jobTree]);
  const sourceCount = [...(contextManifest?.selectedStructuredPaths ?? []), ...(contextManifest?.selectedBroadPaths ?? [])]
    .filter((path) => !path.startsWith("context/structured/company/") && !path.startsWith("context/broad/company/")).length;
  const activeContextDetail = configured
    ? `${sourceCount} source${sourceCount === 1 ? "" : "s"}${activeJobs.length > 0 ? ` · ${activeJobs.map((job) => job.title ?? job.company ?? "Job workspace").join(", ")}` : ""} · Terminal: ${workspaceLabel(workspace.path)}/`
    : "Open the local workspace to begin";
  const actionTargetJob = viewedJob ?? (activeJobs.length === 1 ? activeJobs[0] : null);
  const currentLocation = navigationHistory[navigationIndex] ?? { kind: "jobs-home" as const };
  // The reason belongs to the visit it was asked on.
  useEffect(() => setDraftProblem(null), [navigationIndex]);
  // Each page and job tab comes back scrolled where the user left it (#452).
  const viewerRef = useRef<HTMLElement>(null);
  useScrollMemory(locationKey(currentLocation), viewerRef);
  const pageTitle = setupView.firstRun ? null : currentLocation.kind === "document" ? preview?.name ?? null
    : currentLocation.kind === "job" ? viewedJob && [viewedJob.title ?? "Role not recorded", jobCompany(viewedJob)].join(", ") : pageName(currentLocation.kind);
  const candidateName = candidates?.candidates.find((candidate) => candidate.id === candidates.activeId)?.displayName;
  useEffect(() => { document.title = windowTitle(pageTitle, candidateName, EDITION.productName); }, [pageTitle, candidateName]);
  const [nextStep, setNextStep] = useState<NextStep | null>(null);
  const jobActions = buildJobActions(
    actionTargetJob,
    actionTargetJob?.id === viewedJobId ? interviewOverview : null,
    actionTargetJob?.id === viewedJobId ? applicationStatus : null,
    ["waiting", "running"].includes((actionTargetJob && queuePlace(jobQueue, actionTargetJob.id)?.state) ?? ""),
  );
  const recentForStatus = recentJobIds.slice(0, 3).map((id) => jobs.find((job) => job.id === id)).filter((job): job is JobFolderSummary => Boolean(job) && job!.id !== viewedJob?.id);
  const paletteActions: PaletteAction[] = [
    ...(FEATURES.agyPage ? [{ id: "go-agy", title: "Go to Agy", subtitle: "Everything Agy can do: actions for this job, interviews, job search, and Agy's own commands", keywords: "assistant actions commands model run", shortcut: "g a", run: () => showPage("agy-home") }] : []),
    { id: "go-docs", title: "Go to Docs", subtitle: "How to get the best results, your data, how Agy uses it, Agy commands", keywords: "help guide documentation commands model theme", shortcut: "g d", run: () => showPage("docs-home") },
    { id: "go-jobs", title: "Go to Jobs", subtitle: "All jobs, the queue, and the status strip", keywords: "home list cards", shortcut: "g j", run: () => showPage("jobs-home") },
    ...(FEATURES.interviews ? [{ id: "go-interviews", title: "Go to Interviews", subtitle: "Every job with interview prep", keywords: "rounds prep", shortcut: "g i", run: () => showPage("interviews-home") }] : []),
    { id: "go-context", title: FEATURES.candidates ? "Go to the candidate's files" : "Go to Profile: career sources", subtitle: FEATURES.candidates ? "Their resume, files, and your notes" : "Resumes and sources Agy reads", keywords: "files sources resume", shortcut: "g c", run: () => void openSources() },
    ...[["interviewing", "Interviewing"], ["applied", "Applied"], ["offer", "Offer"], ["archived", "Archived"], ["saved", "Saved"]].map(([group, label]) => ({ id: `filter:${group}`, title: `Show ${label.toLowerCase()} jobs`, subtitle: "Filter the Jobs page by status", keywords: `status:${group} filter`, run: () => { setJobsStatusGroup(group!); showPage("jobs-home"); } })),
    ...recentForStatus.flatMap((job) => TRACKER_STATUSES.filter((status) => status !== effectiveStatus(job)).map((status) => ({ id: `tracker:${job.id}:${status}`, title: `Mark ${jobCompany(job)} as ${TRACKER_LABELS[status].toLowerCase()}`, subtitle: job.title ?? "Recent job", keywords: `status ${status}`, run: () => void updateTracker(job.id, { status }) }))),
    { id: "export-csv", title: "Export all jobs to CSV", subtitle: "Save a spreadsheet of every job", keywords: "csv excel spreadsheet download", run: () => void window.sensei.jobs.exportCsv(jobsToCsv(jobs, CSV_COLUMNS)).then((path) => { if (path) showToast(`Saved ${jobs.length} jobs to ${path.split(/[\\/]/).pop()}`); }) },
    { id: "queue-toggle", title: jobQueue.autoRun ? "Pause the job queue" : "Resume the job queue", subtitle: `${jobQueue.items.filter((item) => item.status === "queued").length} waiting`, keywords: "queue links automatic", run: () => void saveQueue({ ...jobQueue, autoRun: !jobQueue.autoRun }) },
    { id: "add-job-shortcut", title: addJobShortcutOn ? "Turn the add-job shortcut off" : "Turn the add-job shortcut on", subtitle: `${IS_MAC ? "⌥⇧⌘J" : "Ctrl Alt Shift J"} from any app adds the copied job link`, keywords: "global hotkey clipboard link queue", run: () => setAddJobShortcutOn((on) => !on) },
    { id: "notifications", title: notificationsOn ? "Turn notifications off" : "Turn notifications on", subtitle: "Run finished, queue done", keywords: "alerts notify", run: () => setNotificationsOn((on) => !on) },
    { id: "shortcuts", title: "Show keyboard shortcuts", subtitle: "Every shortcut in one list", keywords: "keys help", shortcut: "?", run: () => setShortcutsOpen(true) },
    ...(viewedJob ? TRACKER_STATUSES.filter((status) => status !== effectiveStatus(viewedJob)).map((status) => ({
      id: `tracker:${status}`,
      title: `Mark as ${TRACKER_LABELS[status].toLowerCase()}`,
      subtitle: `${jobCompany(viewedJob)}, ${viewedJob.title ?? "this job"}`,
      keywords: `status tracker ${status}`,
      shortcut: String(TRACKER_STATUSES.indexOf(status) + 1),
      run: () => void updateTracker(viewedJob.id, { status }),
    })) : []),
    ...jobActions.map((action) => ({
      id: `job-action:${action.id}`,
      title: action.label,
      subtitle: `${action.company} · Insert into Command Center`,
      keywords: `${action.group} ${action.prompt}${action.id === "team-panel-interview" ? " final panel executive panel" : ""}`,
      run: () => insertJobPrompt(action),
    })),
    {
      id: "toggle-files",
      title: sidebarShown ? "Collapse navigation" : "Expand navigation",
      subtitle: "Adjust the integrated workspace navigator",
      keywords: "files navigation context jobs",
      run: toggleSidebar,
    },
    {
      id: "toggle-terminal",
      shortcut: IS_MAC ? "⌘J" : "Ctrl J",
      title: rightPanelOpen ? "Hide Command Center" : "Show Command Center",
      subtitle: "Adjust workspace panels",
      keywords: "terminal codex antigravity command center",
      run: () => setRightPanelOpen((open) => !open),
    },
    {
      id: "rescan-workspace",
      title: "Rescan workspace",
      subtitle: "Refresh local files and search index",
      keywords: "reload refresh files jobs context",
      run: () => void refresh(),
    },
    {
      id: "open-settings",
      shortcut: IS_MAC ? "⌘," : "Ctrl ,",
      title: FEATURES.candidates ? "Settings" : "Settings",
      subtitle: FEATURES.candidates ? "Candidate details, resume tailoring, what Agy sees, privacy" : "Writing, private names, interview prep, resume, identity, privacy",
      keywords: "settings preferences tone voice bullets summary",
      run: () => openSettings(),
    },
  ];
  // Sidebar: the jobs the user starred in Jobs (#13), newest first; recent jobs still feed the status bar and search.
  // Sidebar job views (U79): Active and All always; the others when they have jobs or are open.
  // Plain labels, no counts (#227): only the Jobs row keeps a number. Empty views stay hidden.
  const sideJobViews = jobsTabsWithCounts(jobs).filter((view) => view.id === "active" || view.id === "all" || view.count > 0 || view.id === jobsStatusGroup);
  const favoriteJobs = jobs.filter((job) => favoriteIds.has(job.id)).sort((a, b) => Date.parse(b.modifiedAt) - Date.parse(a.modifiedAt)).slice(0, 8);
  const recentJobs = recentJobIds.map((id) => jobs.find((job) => job.id === id)).filter((job): job is JobFolderSummary => Boolean(job)).slice(0, 6);
  const activeInterviewCount = activeInterviews(jobs).length;
  const activePage = currentLocation.kind === "document" ? currentLocation.returnTo.kind : currentLocation.kind;
  const shellStyle = {
    "--right-panel-width": setupView.signIn ? "min(520px, 44vw)" : `${layout.agy}px`,
    "--right-resizer-width": layout.agy && !setupView.signIn ? `${GRIP}px` : "0px",
    // The sidebar's width, dragged by its edge and remembered (#12); closing it or a narrow window still wins in CSS.
    "--sidebar-user-w": `${leftPanelWidth}px`,
  } as CSSProperties;
  const contextSourcesBlock = <section className="panel"><h2>{FEATURES.candidates ? "Candidate files" : "Career sources"}</h2><p>{FEATURES.candidates ? "Checked files are what Agy may use for this candidate." : "Checked files are what Agy reads as facts about you. Structured files are the strongest evidence."}</p><ContextAdder onAdd={(kind, paths) => void addContextFiles(kind, paths)} onReveal={() => undefined} /><div className="context-tree">{tree.length ? tree.map((node) => <TreeNode key={node.relativePath} node={node} selectedPath={selectedPath} baseResume={baseResume} onSelect={selectFile} selectedPaths={selectedCareerPaths} onTogglePath={togglePath} onDelete={deletePath} revealPath={treeRevealPath} />) : <p className="empty-small">No career context folders found.</p>}</div></section>;
  const contextResumesBlock = <section className="panel"><h2>Resumes</h2><ResumeSources settings={resumeSettings} selectedPath={selectedPath} onSelect={selectFile} onChoose={chooseResume} onRemoveSecondary={removeSecondary} /></section>;
  const recruiterNotesBlock = FEATURES.candidates ? <RecruiterNotes name={candidateProfile?.identity.fullName ?? null} onSaved={(path) => void checkContextPath(path)} /> : null;
  // Setup is the Profile page's first tab (U78); the Recruiter Edition shows it in its own candidate profile.
  const setupHomeBlock = <SetupHome embedded onToast={showToast} readiness={readiness} profile={candidateProfile} onProfileSaved={(next) => { if (next) setCandidateProfile(next); }} onRefresh={() => void loadReadiness()} onAction={runSetupAction} onReveal={(path) => void selectFile(path)} onAddLinkedin={() => void chooseResume("linkedin").then(() => loadReadiness())} />;
  return <main className={`shell${layout.docked ? "" : " is-sidebar-closed"}${sidebarFloats ? " is-sidebar-floating" : ""}${agyCovers ? " is-agy-cover" : ""}${layout.agy && layout.agy < AGY_SLIM ? " is-agy-slim" : ""}`} style={shellStyle}>
    <button type="button" className="btn-quiet skip-link" onClick={() => viewerRef.current?.focus()}>Skip to the page</button>
    {layout.docked && <div className="panel-resizer sidebar-resizer" role="separator" aria-label="Resize sidebar" aria-orientation="vertical" aria-valuemin={LEFT_PANEL_MIN} aria-valuemax={panelMaximum("left")} aria-valuenow={leftPanelWidth} tabIndex={0} onPointerDown={(event) => beginPanelResize("left", event)} onKeyDown={(event) => resizePanelWithKeyboard("left", event)} onDoubleClick={() => setLeftPanelWidth(236)} title="Drag to resize; double-click to reset" />}
    <nav ref={sidebarRef} className="app-sidebar" aria-label="Main" aria-hidden={!sidebarShown} onClick={(event) => { if (sidebarFloats && (event.target as Element).closest("button:not([aria-expanded])")) setSidebarFloat(false); }}
      onBlur={(event) => { const to = event.relatedTarget; if (sidebarFloats && to && !event.currentTarget.contains(to) && !sidebarButton.current?.contains(to)) setSidebarFloat(false); }}>
      <button className="wordmark" aria-label={`${EDITION.productName}: all jobs`} onClick={showJobsHome}><span className="wordmark-mark" aria-hidden="true">S</span><span className="wordmark-name">Sensei{EDITION.subtitle && <small className="wordmark-edition">{EDITION.subtitle}</small>}</span></button>
      {/* The lists scroll; Docs and Settings stay in sight below them (#817). */}
      <div className="side-scroll">
      {FEATURES.candidates && candidates && <>
        {/* Recruiter Edition (plan Q1): the recruiter's own pages, then the open candidate's workspace. */}
        <h2 className="side-group-title">Recruiter</h2>
        <ul className="side-nav">
          <li><button onClick={() => void showAllCandidates().catch((caught) => setError(messageOf(caught, "Couldn't close this candidate.")))}><NavIcon name="people" /><span className="side-label">Candidates</span><span className="side-count">{candidates.candidates.filter((candidate) => candidate.status !== "archived").length}</span></button></li>
          <li><button aria-current={activePage === "pipeline-home" ? "page" : undefined} onClick={() => showPage("pipeline-home")}><NavIcon name="pipeline" /><span className="side-label">Pipeline</span></button></li>
          <li><button aria-current={activePage === "postings-home" ? "page" : undefined} onClick={() => showPage("postings-home")}><NavIcon name="jobs" /><span className="side-label">Postings</span></button></li>
          <li><button aria-current={activePage === "reports-home" ? "page" : undefined} onClick={() => showPage("reports-home")}><NavIcon name="reports" /><span className="side-label">Reports</span></button></li>
        </ul>
        <CandidateSwitcher state={candidates} />
      </>}
      <ul className="side-nav">
        {FEATURES.overview && <li><button aria-current={activePage === "overview-home" ? "page" : undefined} onClick={() => showPage("overview-home")}><NavIcon name="reports" /><span className="side-label">Dashboard</span></button></li>}
        <SideGroup id="jobs" name="job views" current={activePage === "jobs-home"} onOpen={() => void showPage("jobs-home")}
          parts={sideJobViews.map((view) => ({ id: view.id, label: view.label, current: activePage === "jobs-home" && (jobsStatusGroup ?? "active") === view.id, onOpen: () => { setJobsStatusGroup(view.id); void showPage("jobs-home"); } }))}>
          <NavIcon name="jobs" /><span className="side-label">Jobs</span>{/* Hidden at 0, so "Jobs 0" never sits above "Active 1" (#224). */}{liveApplicationCount(jobs) > 0 && <span className="side-count" title={`${liveApplicationCount(jobs)} live applications: applied, interviewing, or offer`} aria-label={`${liveApplicationCount(jobs)} live applications`}>{liveApplicationCount(jobs)}</span>}</SideGroup>
        {FEATURES.jobSearch && <SideGroup id="search" name="job search views" current={activePage === "search-home"} onOpen={() => void showPage("search-home")}
          parts={SEARCH_PARTS.map((part) => ({ id: part.id, label: part.label, current: activePage === "search-home" && searchPart === part.id, onOpen: () => void openPart({ kind: "search-home" }, () => openSearchPart(part.id)) }))}>
          <NavIcon name="search" /><span className="side-label">Job Search</span>{searchStatus.running ? <span className="side-due" title={searchProgressText(searchStatus)}>Searching…</span> : searchNew > 0 && <span className="side-count" title={`${searchNew} new match${searchNew === 1 ? "" : "es"}`}>{searchNew}</span>}</SideGroup>}
        {FEATURES.interviews && <SideGroup id="interviews" name="interview views" current={activePage === "interviews-home"} onOpen={() => void showPage("interviews-home")}
          parts={[...INTERVIEW_PARTS.map((part) => ({ id: part.id, label: part.label, current: activePage === "interviews-home" && interviewsPart === part.id, onOpen: () => void openPart({ kind: "interviews-home" }, () => openInterviewsPart(part.id)) })),
            ...(FEATURES.mockInterview ? [{ id: "mock", label: "Mock Interview", current: activePage === "mock-home", onOpen: openMockInterview }] : [])]}>
          <NavIcon name="interviews" /><span className="side-label">Interviews</span>{activeInterviewCount > 0 && <span className="side-count" title={`${activeInterviewCount} active interview process${activeInterviewCount === 1 ? "" : "es"}`}>{activeInterviewCount}</span>}</SideGroup>}
        {/* One Profile item: Setup and Career context are one page with tabs (U78). The Recruiter Edition's candidate page has its own. */}
        <SideGroup id="profile" name="profile views" current={activePage === "setup-home" || (!FEATURES.candidates && activePage === "context-home")} onOpen={() => void showPage("setup-home")}
          parts={FEATURES.candidates ? [] : sideParts(PROFILE_PARTS, profilePart).map((part) => ({ id: part.id, label: part.label, current: (activePage === "setup-home" || activePage === "context-home") && part.current, onOpen: () => void openPart(currentLocation.kind === "context-home" ? currentLocation : { kind: "setup-home", view: part.id }, () => openProfilePart(part.id)) }))}>
          <NavIcon name="setup" />{FEATURES.candidates ? "Profile" : <span className="side-label">Profile</span>}{!FEATURES.candidates && FEATURES.newFilesNotice && newContextFiles.length > 0 && <span className="side-due" title={`${newContextFiles.length} new career file${newContextFiles.length === 1 ? "" : "s"} to review`}>{newContextFiles.length} new</span>}{readiness && (FEATURES.candidates ? <span className={readiness.ready && agySignedIn(readiness) ? "side-count" : "side-due"}>{readiness.ready && agySignedIn(readiness) ? "Ready" : readiness.ready || needsOnlyAgy(readiness) ? "Needs Agy" : "Needs a resume"}</span> : <span className={readiness.ready ? "side-count" : "side-due"} title={readiness.ready ? "Everything required is done" : "A required step is missing"}>{readiness.done} of {readiness.total}</span>)}</SideGroup>
      </ul>
      {/* Favorites shows once something is starred (U82); the star itself says what it does. */}
      {!FEATURES.candidates && favoriteJobs.length > 0 && (() => { const favoritesOpen = favoritesOpenPick ?? favoriteJobs.length <= 3; return <section className="side-recent" aria-labelledby="side-recent-title">
        <h2 id="side-recent-title"><button className="side-recent-toggle" aria-expanded={favoritesOpen} aria-controls="side-favorites" onClick={() => { const next = !favoritesOpen; setFavoritesOpenPick(next); writeSaved("sensei-side-favorites", next ? "open" : "closed"); }}>Favorites <span className="side-count">{favoriteJobs.length}</span><span aria-hidden="true">{favoritesOpen ? "▾" : "▸"}</span></button></h2>
        {favoritesOpen && <ul id="side-favorites">{favoriteJobs.map((job) => <li key={job.id}><button aria-current={activePage === "job" && viewedJobId === job.id ? "page" : undefined} title={`${jobCompany(job)}, ${job.title ?? "Role not recorded"}`} onClick={() => openJob(job.id)}><strong>{jobCompany(job)}</strong> <small>{job.title ?? "Role not recorded"}</small></button></li>)}</ul>}
      </section>; })()}
      </div>
      <div className="side-foot">
        {FEATURES.agyPage && <ul className="side-nav">
          <SideGroup id="agy" name="Agy views" current={activePage === "agy-home"} onOpen={() => void showPage("agy-home")}
            parts={AGY_PARTS.map((part) => ({ id: part.id, label: part.label, current: activePage === "agy-home" && agyPart === part.id, onOpen: () => void openPart({ kind: "agy-home" }, () => openAgyPart(part.id)) }))}>
            <NavIcon name="agy" /><span className="side-label">Agy</span></SideGroup>
        </ul>}
        <button aria-current={activePage === "docs-home" ? "page" : undefined} onClick={() => showPage("docs-home")}><NavIcon name="docs" /><span className="side-label">Docs</span></button>
        <button aria-current={activePage === "settings-home" ? "page" : undefined} onClick={openSettings} disabled={!configured}><NavIcon name="settings" /><span className="side-label">Settings</span></button>
      </div>
    </nav>
    <div className="shell-main">
      <header className="topbar">
        {/* First setup (U210): only the name and quick settings; the sidebar, history, search and Agy lead nowhere yet. */}
        {setupView.firstRun ? <><span className="wordmark"><span className="wordmark-mark" aria-hidden="true">S</span><span className="wordmark-name">Sensei</span></span><span className="topbar-spacer" /></> : <>
        {!layout.docked && <button className="topbar-home" aria-label={`${EDITION.productName}: all jobs`} title="All jobs" onClick={showJobsHome}><span className="wordmark-mark" aria-hidden="true">S</span>{EDITION.badge && <span className="edition-badge" title={EDITION.productName}>{EDITION.badge}</span>}</button>}
        <button ref={sidebarButton} className="topbar-icon" aria-label={sidebarShown ? "Hide sidebar" : "Show sidebar"} aria-pressed={sidebarShown} title={sidebarShown ? "Hide sidebar" : "Show sidebar"} onClick={toggleSidebar}><NavIcon name="sidebar" /></button>
        <nav className="history-controls" aria-label="History">
          <button aria-label="Go back" title="Back" disabled={navigationIndex === 0} onClick={() => navigateHistory(-1)}><span aria-hidden="true">‹</span></button>
          <button aria-label="Go forward" title="Forward" disabled={navigationIndex >= navigationHistory.length - 1} onClick={() => navigateHistory(1)}><span aria-hidden="true">›</span></button>
        </nav>
        {configured && <button className="search-trigger" onClick={() => setSearchOpen(true)}><span>Search jobs, files, and actions</span><kbd>{IS_MAC ? "⌘K" : "Ctrl K"}</kbd></button>}
        <span className="topbar-spacer" />
        {update && <button className="update-pill" onClick={() => void window.sensei.app.openRelease(update.url)} title="Open the release page to download it">Version {update.version} is available</button>}
        <button className="topbar-toggle" aria-pressed={rightPanelOpen} title={`Agy terminal. Context: ${activeContextDetail}`} onClick={() => setRightPanelOpen((open) => !open)}><span className={`status-dot ${agySignedIn(readiness) ? "is-ready" : ""}`} aria-hidden="true" />Agy</button>
        </>}
        <TopbarMenu
          theme={theme}
          onToggleTheme={() => setTheme(theme === "dark" ? "light" : "dark")}
          onRescan={configured ? () => void refresh() : null}
          notificationsOn={notificationsOn}
          onToggleNotifications={() => setNotificationsOn((on) => { if (!on) void Notification.requestPermission?.(); return !on; })}
          onShowShortcuts={() => setShortcutsOpen(true)}
        />
      </header>
      <SearchPalette open={searchOpen && !setupView.firstRun} actions={paletteActions} onClose={() => setSearchOpen(false)} onOpenResult={openSearchResult} />
      {FEATURES.candidates && settingsModalOpen && <RecruiterSettingsDialog onClose={() => setSettingsModalOpen(false)} />}
      <section className="viewer-panel" ref={viewerRef} tabIndex={-1}>
        {setupView.page ? FEATURES.candidates ? <CandidateResumeCard name={candidateProfile?.identity.fullName ?? null} problem={readiness?.items.find((item) => item.id === "resume")?.state === "problem" ? readiness.items.find((item) => item.id === "resume")!.detail : null} onChoose={async () => { await chooseResume("base"); await loadReadiness(); }} /> : <FirstSetup profile={candidateProfile} readiness={readiness} hasJobs={workspace.jobCount > 0} signingIn={agySigningIn > 0} onSigningIn={(open) => setAgySigningIn((starts) => open ? starts + 1 : 0)}
          onChooseResume={async (path) => { if (path) await applyResumeSettings(await window.sensei.firstSetup.useResumeFile(path)); else await chooseResume("base"); await loadReadiness(); }}
          onProfile={async (profile) => { setCandidateProfile(profile); await refresh(); await loadReadiness(); }}
          onRefresh={loadReadiness} onAddJob={() => openAddJob(null)} /> : preview ? <>
          <div className="viewer-header"><div><h1>{preview.name}</h1>{preview.jobCompany && <p className="viewer-subtitle">{[preview.jobCompany, preview.jobTitle].filter(Boolean).join(", ")}</p>}</div><div className="viewer-header-actions"><span className={`label ${preview.canPreview ? "source" : "muted"}`}>{preview.fileType.toUpperCase()}</span><button className="btn-quiet" onClick={closeDocument}>Close</button></div></div>
          <DocumentView key={`${preview.relativePath}:${currentLocation.kind === "document" ? currentLocation.anchor ?? "" : ""}`} preview={preview} isBaseResume={preview.relativePath === baseResume} focusAnchor={currentLocation.kind === "document" ? currentLocation.anchor : undefined} onExported={() => void refresh()} onSaved={markdownSaved} />
        </> : currentLocation.kind === "job" && viewedJob ? <JobWorkspaceDashboard {...(needsSignIn ? { onSignIn: () => runSetupAction("agy") } : {})} {...(FEATURES.agyPage ? { findConversation: () => conversationAbout(viewedJob.id), onOpenConversation: (id: string) => void openConversation(id) } : {})} draftProblem={draftProblem?.jobId === viewedJob.id ? draftProblem.message : null} onAskAgy={() => setRightPanelOpen(true)} evaluationRequest={evaluationRequest} onOpenJobs={() => void showPage("jobs-home")} job={viewedJob} status={applicationStatus} applicationLoading={applicationLoading} overview={interviewOverview} interviewLoading={interviewLoading} jobTree={jobTree} jobActions={jobActions} queuePlace={queuePlace(jobQueue, viewedJob.id, needsSignIn)} onDraftNow={canGoFirst(jobQueue, viewedJob.id) ? () => void draftSavedJob(viewedJob.id) : null} onStatus={setApplicationStatus} onSelect={selectFile} activeTab={currentLocation.tab} activeRoundId={currentLocation.roundId} onNavigate={openJobView} onInsertPrompt={insertJobPrompt} onUpdateTracker={async (update) => { await updateTracker(viewedJob.id, update); }} onJobChanged={(next) => { setJobs((current) => current.map((job) => job.id === next.id ? next : job)); showToast(`${jobCompany(next)}: details saved`); }} onNextStep={setNextStep} onJobRenamed={(oldId, next) => { setJobs((current) => current.map((job) => job.id === oldId ? next : job)); openJobView(next.id, currentLocation.tab); showToast(next.id === oldId ? "The folder already matches" : `Renamed to ${next.id}`); }} />
          // Until the first read is done these pages would say "Nothing here"; the line below says it is reading.
          : loading && !jobs.length && ["overview-home", "jobs-home", "interviews-home", "mock-home"].includes(currentLocation.kind) ? null
          : FEATURES.jobSearch && currentLocation.kind === "search-home" ? <JobSearchView key={currentLocation.focus ?? ""} ranking={effectiveBehavior(candidateProfile?.preferences.agy).search} status={searchStatus} focusId={currentLocation.focus} onQueueFound={(id, auto) => queueJob({ kind: "found", id, auto }, !auto)} onQueueSaved={(jobId) => queueJob({ kind: "saved", jobId }, true)} onOpenJob={openJob} onToast={showToast} />
          : FEATURES.mockInterview && currentLocation.kind === "mock-home" ? <MockInterviewView jobs={jobs.filter((job) => effectiveStatus(job) === "interviewing" && !isArchived(job)).sort((a, b) => Date.parse(b.modifiedAt) - Date.parse(a.modifiedAt))} onToast={showToast} onOpenFile={(path) => void selectFile(path)} />
          : FEATURES.interviews && currentLocation.kind === "interviews-home" ? <InterviewsHome onSignIn={() => runSetupAction("agy")} allJobs={jobs} onSendPrompt={insertJobPrompt} onOpenFile={(path) => void selectFile(path)} onOpen={(jobId, roundId) => openJobView(jobId, "interview", roundId)} onOpenMock={FEATURES.mockInterview ? openMockInterview : undefined} />
          : FEATURES.candidates && currentLocation.kind === "postings-home" ? <PostingsView activeId={candidates?.activeId ?? null} onToast={showToast} onActive={async ({ pasteId, label, jobId }, url) => {
            const item = newQueueItem({ kind: "paste", label }, new Date(), false);
            item.id = pasteId;
            item.url = url;
            if (jobId) { item.jobId = jobId; void refresh(true); }
            await addToQueue(item);
          }} />
          : FEATURES.candidates && currentLocation.kind === "reports-home" ? <ReportsView />
          : FEATURES.candidates && currentLocation.kind === "pipeline-home" ? <PipelineView activeId={candidates?.activeId ?? null} onToast={showToast} onOpenJob={(candidateId, jobId) => {
            if (candidateId === candidates?.activeId) { openJob(jobId); return; }
            // Another candidate's job: open that candidate (the window reloads), then the job.
            leaveRequest(OPEN_JOB_REQUEST, jobId);
            void openCandidate(candidateId).catch((caught) => setError(messageOf(caught, "Couldn't open that candidate.")));
          }} onOpenCandidate={(candidateId) => {
            if (candidateId === candidates?.activeId) { showPage("jobs-home"); return; }
            void openCandidate(candidateId).catch((caught) => setError(messageOf(caught, "Couldn't open that candidate.")));
          }} />
          : FEATURES.overview && currentLocation.kind === "overview-home" ? <OverviewView jobs={jobs} onArchiveQuiet={archiveDays === null ? () => void startAutoArchive() : null} deleted={deletedJobs} onForget={(application) => void forgetApplication(application)} onOpenJobs={showJobsHome} onOpenList={showJobsList} onOpenInterviews={() => showPage("interviews-home")} />
          : currentLocation.kind === "docs-home" ? <DocsView />
          : !FEATURES.candidates && currentLocation.kind === "settings-home" ? <SettingsView archiveDays={archiveDays ?? null} onArchiveDays={async (days) => { setArchiveDays(await window.sensei.jobs.setAutoArchiveDays(days)); if (days !== null) void sweepQuiet(); }} profile={candidateProfile} settings={resumeSettings}
            onProfileUpdated={(updated) => setCandidateProfile(updated)} onSettingsUpdated={(updated) => setResumeSettings(updated)}
            onOpenFile={(path) => void selectFile(path)} />
          : FEATURES.agyPage && currentLocation.kind === "agy-home" ? <AgyView queue={jobQueue} jobs={jobs} onOpenJobs={() => void showPage("jobs-home")} busyLabel={busyJobLabel} onRun={runAgyAction} onOpenActivity={(open) => { if (open.jobId) openJobView(open.jobId, open.tab ?? "overview", open.roundId); else if (open.page) void showPage(open.page); }} onShowAgy={() => setRightPanelOpen(true)} saved={agyBehaviorSchema.parse(candidateProfile?.preferences.agy ?? {})} onSaveBehavior={async (agy) => {
            if (!candidateProfile) throw new Error("No profile yet.");
            setCandidateProfile(await window.sensei.profile.updatePreferences({ ...candidateProfile.preferences, agy }));
          }} context={{
            features: { interviews: FEATURES.interviews, contentRefresh: FEATURES.contentRefresh, jobSearch: FEATURES.jobSearch },
            searchRunning: searchStatus.running, agyBusy: Boolean(busyJobLabel),
          }} />
          : FEATURES.candidates && (currentLocation.kind === "setup-home" || currentLocation.kind === "context-home") ? <ProfilePage key={currentLocation.kind}
            name={candidateProfile?.identity.fullName ?? candidates?.candidates.find((candidate) => candidate.id === candidates.activeId)?.displayName ?? "Candidate"}
            initial={currentLocation.kind === "context-home" ? "files" : "overview"}
            overview={<SetupHome onToast={showToast} readiness={readiness} profile={candidateProfile} onProfileSaved={(next) => { if (next) setCandidateProfile(next); }} onRefresh={() => void loadReadiness()} onAction={runSetupAction} onReveal={(path) => void selectFile(path)} onAddLinkedin={() => void chooseResume("linkedin").then(() => loadReadiness())} />}
            resume={<BaseResumeTab path={baseResume} read={readiness?.items.find((item) => item.id === "resume")?.lines ?? []} viewer={<DocInline path={baseResume} label="base resume" />} onReplace={() => void chooseResume("base").then(() => loadReadiness())} />}
            files={contextSourcesBlock}
            resumes={contextResumesBlock}
            notes={recruiterNotesBlock}
            settings={<CandidateSettingsTab key={candidateProfile ? "read" : "reading"} profile={candidateProfile} onSaved={(next) => { setCandidateProfile(next); void loadReadiness(); }} />}
          />
          : currentLocation.kind === "context-home" || currentLocation.kind === "setup-home" ? <ContextHome key={`${currentLocation.kind}:${profileVisit}`}
            overview={FEATURES.tailor ? <ProfileOverview profile={candidateProfile} resumePath={baseResume} onReplaceResume={() => void chooseResume("base").then(() => loadReadiness())} onOpen={(path) => void selectFile(path)} /> : undefined}
            tailor={FEATURES.tailor ? <Tailor hasResume={Boolean(baseResume)} onOpen={(path) => void selectFile(path)} onAddResume={() => void chooseResume("base").then(() => loadReadiness())} /> : undefined}
            setup={setupHomeBlock}
            startView={currentLocation.kind === "setup-home" ? currentLocation.view ?? (FEATURES.tailor && !needsSetup ? "overview" : "setup") : "sources"}
            onOpen={(path) => void selectFile(path)}
            notes={recruiterNotesBlock}
            notice={(show) => <>{FEATURES.profileQuestions && <ProfileQuestions onToast={showToast} logisticsAbove={readiness?.items.some((item) => item.id === "logistics" && item.state !== "done")} />}<section className="panel list-lines" aria-label="Your lists">{FEATURES.contentRefresh && <ContentNotice onOpenFindings={FEATURES.mockInterview ? openMockInterview : undefined} onSignIn={() => runSetupAction("agy")} />}{FEATURES.dataAnalysis && <DataAnalysisLine onOpen={() => show("findings")} />}{FEATURES.applicationQuestions && <SavedAnswersLine onOpen={() => show("answers")} />}</section>{FEATURES.newFilesNotice && newContextFiles.length > 0 && <section className="panel new-files" aria-labelledby="new-files-title">
              <h2 id="new-files-title">New since you last looked</h2>
              <ul>{newContextFiles.map((path) => <li key={path}><button className="btn-link" onClick={() => void selectFile(path)}>{path.replace(/^context\//, "")}</button>{selectedCareerPaths.includes(path) ? <span className="doc-state is-ready">Used by Agy</span> : <span className="doc-state">Not used yet</span>}</li>)}</ul>
              <button className="btn-quiet" onClick={markContextReviewed}>Mark as reviewed</button>
            </section>}</>}
            resumes={contextResumesBlock}
            sources={contextSourcesBlock}
            findings={FEATURES.dataAnalysis ? <DataAnalysis onToast={showToast} onSignIn={() => runSetupAction("agy")} /> : undefined}
            savedAnswers={FEATURES.applicationQuestions ? <SavedAnswers onToast={showToast} /> : undefined}
            bullets={FEATURES.candidates ? undefined : <BulletBankPanel onToast={showToast} />}
            jobFiles={<section className="panel"><h2>Job files in context</h2><button className="btn-link" onClick={() => { setSelectedJobFiles([]); void updateContext(selectedCareerPaths, []); }} disabled={!selectedJobFiles.length}>Clear job files ({selectedJobFiles.length})</button><div className="context-tree">{jobTree.length ? jobTree.map((node) => <TreeNode key={node.relativePath} node={node} selectedPath={selectedPath} baseResume={baseResume} onSelect={selectFile} selectedPaths={selectedJobFiles} onTogglePath={togglePath} onDelete={deletePath} revealPath={treeRevealPath} />) : <p className="empty-small">No job folders yet.</p>}</div></section>}
          />
          : <JobsHome jobs={jobs} onArchiveQuiet={FEATURES.overview ? archiveDays === null ? () => void startAutoArchive() : null : undefined} onOrderChange={(ids) => { jobOrder.current = ids; }} onOpenJob={openJob} onOpenJobView={openJobView} onOpenEvaluation={(jobId) => { setEvaluationRequest({ jobId, at: Date.now() }); openJobView(jobId, "application"); }} onMoveToTrash={(jobId) => deletePath(`jobs/${jobId}`)} onUpdateTracker={updateTracker} onToast={showToast} statusGroup={jobsStatusGroup} onStatusGroup={setJobsStatusGroup} queue={jobQueue} agyReady={agyReady} onOpenAgy={() => setRightPanelOpen(true)} onSaveQueue={(next) => void saveQueue(next)} onQueueJob={queueJob} onAddJob={() => openAddJob(null)} setup={<SetupLine readiness={readiness} onOpen={() => showPage("setup-home")} agyOpen={rightPanelOpen} onAgy={() => runSetupAction("agy")} />} />}
        {loading && <div className="viewer-state">Reading local workspace…</div>}
        {error && <p className="error-copy viewer-error">{error}</p>}
      </section>
    </div>
    <div className={`panel-resizer is-right ${layout.agy && !setupView.signIn ? "" : "is-collapsed"}`} role="separator" aria-label="Resize terminal panel" aria-orientation="vertical" aria-valuemin={RIGHT_PANEL_MIN} aria-valuemax={panelMaximum("right")} aria-valuenow={layout.agy} tabIndex={rightPanelOpen ? 0 : -1} onPointerDown={(event) => beginPanelResize("right", event)} onKeyDown={(event) => resizePanelWithKeyboard("right", event)} />
    <ConfirmHost />
    {dropping && workspace.status === "ready" && <div className="drop-anywhere" aria-hidden="true"><span>Drop to add: job postings, career files, recordings</span></div>}
    {addJob && <AddJobPanel key={addJob.key} jobs={jobs} deletedJobs={deletedJobs} queue={jobQueue} prefill={addJob.prefill} onClose={() => setAddJob(null)} onQueueJob={queueJob} onConfirmNotApplied={confirmNotApplied}
      onAdded={(count, ahead, how, existing) => { setAddJob(null); if (setupView.firstRun) finishOnboarding(); void refresh(true); showToast(addedToast(count, ahead, how, jobQueue.autoRun, existing, needsSignIn, quotaWaitText(jobQueue)), undefined, existing.length === 1 ? () => void openJob(existing[0]!.jobId) : undefined); }} />}
    <ToastRegion toasts={toasts} onDismiss={(id) => setToasts((current) => current.filter((toast) => toast.id !== id))} />
    {shortcutsOpen && <ShortcutsPanel onClose={() => setShortcutsOpen(false)} />}
    {companyAsk && <CompanyDialog title={companyAsk.title} via={companyAsk.via} onDone={(company) => { companyAsk.resolve(company); setCompanyAsk(null); }} />}
    <TerminalPanel jobOnScreen={viewedJob?.id ?? null} latestRun={latestRun} onQueueJob={queueJob} onAddJob={FEATURES.candidates ? null : openAddJob} busyLabel={busyJobLabel} cwd={workspace.repositoryRoot || workspace.path} historyKey={workspace.path} selectedJobFiles={selectedJobFiles} selectedCareerPaths={selectedCareerPaths} theme={theme} nextStep={nextStep} visible={setupView.panel} signIn={setupView.signIn} signInStarts={agySigningIn} agyMissing={readiness?.agyInstalled === false} agyInstalling={readiness?.agyInstalling === true} onClose={() => setRightPanelOpen(false)} jobActions={jobActions} promptRequest={promptRequest} onPromptHandled={(id) => setPromptRequest((request) => request?.id === id ? null : request)} onInsertPrompt={insertJobPrompt} onShowLine={openLine} onOpenRun={(run) => { if (run.jobId && jobs.some((job) => job.id === run.jobId)) openJobView(run.jobId, run.kind === "interview" ? "interview" : "application", run.roundId ?? undefined); }} />
  </main>;
}

function NavIcon({ name }: { name: "reports" | "jobs" | "search" | "interviews" | "context" | "settings" | "sidebar" | "setup" | "pipeline" | "docs" | "people" | "agy" }) {
  const paths: Record<typeof name, string> = {
    people: "M9 11a3 3 0 1 0 0-6a3 3 0 1 0 0 6z M3 19c0-3 2.7-5 6-5s6 2 6 5 M16 11a2.5 2.5 0 1 0 0-5 M17 14c2.2.4 4 2.2 4 5",
    reports: "M5 6h14v14H5z M5 10h14 M9 4v4 M15 4v4 M9 14h2 M13 14h2 M9 17h2",
    jobs: "M4 8h16v11H4zM9 8V5h6v3M4 13h16",
    search: "M10.5 4a6.5 6.5 0 1 0 0 13a6.5 6.5 0 1 0 0-13z M15.5 15.5L20 20",
    interviews: "M5 5h14v10H9l-4 4z M8.5 9.5h7 M8.5 12h4",
    context: "M5 4h10l4 4v12H5z M15 4v4h4 M8 12h8 M8 16h6",
    docs: "M6 3h9l3 3v15H6z M15 3v3h3 M9 11h6 M9 15h6",
    agy: "M4 5h16v14H4z M8 10l3 2.5L8 15 M13 15h4",
    settings: "M12 9a3 3 0 1 0 0 6a3 3 0 1 0 0-6z M12 3v3 M12 18v3 M3 12h3 M18 12h3 M5.6 5.6l2.1 2.1 M16.3 16.3l2.1 2.1 M5.6 18.4l2.1-2.1 M16.3 7.7l2.1-2.1",
    sidebar: "M4 5h16v14H4z M9 5v14",
    setup: "M5 6h14 M5 12h14 M5 18h14 M8 4v4 M15 10v4 M10 16v4",
    pipeline: "M4 6h16 M4 12h16 M4 18h16 M7 6v12",
  };
  return <svg className="nav-icon" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false"><path d={paths[name]} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>;
}

type Toast = { id: number; message: string; undo?: () => void; /** Opens the one job the message names. */ open?: () => void; /** The open button's words when it isn't one job. */ openLabel?: string; /** Stays until the user closes it. */ keep?: boolean; /** The job whose status this toast's Undo takes back. */ movedJobId?: string };

/** Short confirmations with Undo, announced to screen readers. */
function ToastRegion({ toasts, onDismiss }: { toasts: Toast[]; onDismiss: (id: number) => void }) {
  return <div className="toast-region" role="status" aria-live="polite">
    {toasts.map((toast) => <ToastLine key={toast.id} toast={toast} onDismiss={() => onDismiss(toast.id)} />)}
  </div>;
}

/** One message. It leaves by itself, but never while the pointer or the focus is on it. */
function ToastLine({ toast, onDismiss }: { toast: Toast; onDismiss: () => void }) {
  const [pointed, setPointed] = useState(false);
  const [focused, setFocused] = useState(false);
  const dismiss = useRef(onDismiss);
  dismiss.current = onDismiss;
  const waits = toast.keep || pointed || focused;
  useEffect(() => {
    if (waits) return;
    const timer = window.setTimeout(() => dismiss.current(), toast.undo || toast.open ? 8000 : 5000);
    return () => window.clearTimeout(timer);
  }, [waits]);
  return <div className="toast" onPointerEnter={() => setPointed(true)} onPointerLeave={() => setPointed(false)} onFocus={() => setFocused(true)} onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false); }}>
    <span>{toast.message}</span>
    {toast.undo && <button className="btn-link" onClick={() => { toast.undo!(); onDismiss(); }}>Undo</button>}
    {toast.open && <button className="btn-link" onClick={() => { toast.open!(); if (!toast.keep) onDismiss(); }}>{toast.openLabel ?? "Open job"}</button>}
    <button className="toast-close" aria-label="Dismiss" onClick={onDismiss}>×</button>
  </div>;
}

const SHORTCUTS: Array<[string, string]> = [
  ["⌘K or Ctrl K", "Search jobs, files, and actions"],
  ["g then j / s / i / c / a / d", "Go to Jobs, Job Search, Interviews, Profile (career sources), Agy, or Docs"],
  ["[ and ]", "Previous or next job in the Jobs list you came from (on a job page)"],
  ["1 – 4", "Set the open job to Saved, Applied, Interviewing, or Offer"],
  ["5 5 / 6 6", "Mark the open job Rejected or Withdrawn (press twice; Undo in the toast)"],
  ["⌘J or Ctrl J", "Show or hide Agy"],
  ["⌥⇧⌘J or Ctrl Alt Shift J", "From any app: add the copied job link to the queue (turn it off from ⌘K)"],
  ["⌘, or Ctrl ,", "Settings"],
  ["Alt ← / Alt →", "Back or forward"],
  ["/ and L", "Interview tab: search the round, start live mode"],
  ["?", "This list"],
];

function ShortcutsPanel({ onClose }: { onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [single, setSingle] = useState(singleKeysOn);
  useEffect(() => { const opener = document.activeElement as HTMLElement | null; ref.current?.focus(); return () => opener?.focus?.(); }, []);
  return <div className="search-overlay" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <div className="shortcuts-panel" role="dialog" aria-modal="true" aria-labelledby="shortcuts-title" tabIndex={-1} ref={ref} onKeyDown={(event) => { if (event.key === "Escape") { event.stopPropagation(); onClose(); } }}>
      <header><h2 id="shortcuts-title">Keyboard shortcuts</h2><button className="btn-quiet" onClick={onClose}>Close</button></header>
      <dl>{SHORTCUTS.map(([keys, action]) => <div key={keys}><dt><kbd>{keys}</kbd></dt><dd>{action}</dd></div>)}</dl>
      <label className="shortcuts-single"><input type="checkbox" checked={single} onChange={(event) => { setSingle(event.target.checked); setSingleKeys(event.target.checked); }} /> Use the keys without ⌘, Ctrl or Alt</label>
    </div>
  </div>;
}

/** Quick settings in the top bar: theme, notifications, shortcuts, rescan (#242). Keyboard: arrows move, Escape closes. */
function TopbarMenu({ theme, onToggleTheme, onRescan, notificationsOn, onToggleNotifications, onShowShortcuts }: { theme: "dark" | "light"; onToggleTheme: () => void; onRescan: (() => void) | null; notificationsOn: boolean; onToggleNotifications: () => void; onShowShortcuts: () => void }) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const items = [
    { label: theme === "dark" ? "Use light theme" : "Use dark theme", run: onToggleTheme },
    { label: notificationsOn ? "Turn notifications off" : "Turn notifications on", run: onToggleNotifications },
    { label: "Keyboard shortcuts  ?", run: onShowShortcuts },
    ...(onRescan ? [{ label: "Rescan workspace", run: onRescan }] : []),
    // Settings and the sidebar toggle are one click away already (sidebar, top-left button): said once (#242).
  ];
  useEffect(() => { if (open) rootRef.current?.querySelector<HTMLButtonElement>("[role=menuitem]")?.focus(); }, [open]);
  useDismiss(rootRef, open, () => setOpen(false));
  function onKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    if (event.key === "Escape") { event.preventDefault(); setOpen(false); triggerRef.current?.focus(); return; }
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    event.preventDefault();
    const buttons = [...(rootRef.current?.querySelectorAll<HTMLButtonElement>("[role=menuitem]") ?? [])];
    const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
    buttons[(index + (event.key === "ArrowDown" ? 1 : buttons.length - 1)) % buttons.length]?.focus();
  }
  return <div className="topbar-menu" ref={rootRef} onKeyDown={onKeyDown}>
    <button ref={triggerRef} className="topbar-menu-trigger" aria-haspopup="menu" aria-expanded={open} aria-label="Quick settings" title="Quick settings" onClick={() => setOpen((value) => !value)}><span aria-hidden="true">⚙</span></button>
    {open && <div className="topbar-menu-list menu" role="menu" aria-label="Quick settings">
      {items.map((item) => <button key={item.label} role="menuitem" className="menu-item" onClick={() => { setOpen(false); triggerRef.current?.focus(); item.run(); }}>{item.label}</button>)}
    </div>}
  </div>;
}

/** Asks which company a pasted posting is for, when the paste never names it. */
function CompanyDialog({ title, via, onDone }: { title: string | null; via: string | null; onDone: (company: string | null) => void }) {
  const [value, setValue] = useState("");
  return <div className="search-overlay" role="presentation" onKeyDown={(event) => { if (event.key === "Escape") onDone(null); }}>
    <form className="company-dialog" role="dialog" aria-modal="true" aria-labelledby="company-dialog-title" onSubmit={(event) => { event.preventDefault(); onDone(value.trim() || null); }}>
      <h2 id="company-dialog-title">Which company is this?</h2>
      <p>The posting{title ? <> for <strong>{title}</strong></> : null} doesn't name the employer.{via ? <> {via} is a recruiting agency hiring for a client, so it isn't the company.</> : " A team, business unit, or job site isn't the company."}</p>
      <input autoFocus value={value} placeholder="Company name" aria-label="Company name" onChange={(event) => setValue(event.target.value)} />
      <div className="company-dialog-actions">
        <button type="button" className="btn-quiet" onClick={() => onDone(null)}>Skip</button>
        {/* Agy drafts without naming the agency or guessing the employer (#415). */}
        <button type="button" className="btn-quiet" onClick={() => onDone(UNNAMED_CLIENT)}>Don't know: unnamed client</button>
        <button className="btn-primary" disabled={!value.trim()}>Add job</button>
      </div>
    </form>
  </div>;
}


function InterviewWorkspaceStandalone({ jobId, roundId }: { jobId: string; roundId: string }) {
  const [overview, setOverview] = useState<InterviewOverview | null>(null);
  const [job, setJob] = useState<JobFolderSummary | null>(null);
  const [preview, setPreview] = useState<FilePreview | null>(null);
  const [activeRoundId, setActiveRoundId] = useState(roundId);
  const [error, setError] = useState("");
  const [theme, setTheme] = useState<"dark" | "light">(() => readSaved("sensei-theme-v2") === "dark" ? "dark" : "light");

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    writeSaved("sensei-theme-v2", theme);
  }, [theme]);

  useEffect(() => {
    if (!jobId || !roundId) { setError("A job and interview round are required."); return; }
    let latest = 0;
    const load = (first: boolean) => {
      const request = ++latest;
      void Promise.all([window.sensei.interviews.getOverview(jobId), window.sensei.jobs.list()])
        .then(([nextOverview, jobs]) => {
          if (request !== latest) return;
          setOverview(nextOverview);
          setJob(jobs.find((candidate) => candidate.id === jobId) ?? null);
          if (first && !nextOverview?.rounds.some((round) => round.id === roundId)) setError("The selected interview round could not be found.");
        })
        // A later read that fails leaves the round on screen: this window is the one used during the call.
        .catch((caught) => { if (first) setError(messageOf(caught, "Unable to load the interview workspace.")); });
    };
    load(true);
    // A date changed in the main window, or prep Agy writes meanwhile, shows here too (#587).
    const off = window.sensei.workspace.onChanged((paths) => { if (!paths.length || paths.some((path) => path.startsWith(`jobs/${jobId}/`))) load(false); });
    return () => { latest = -1; off(); };
  }, [jobId, roundId]);

  const activeRound = overview?.rounds.find((round) => round.id === activeRoundId) ?? overview?.rounds[0] ?? null;
  async function selectDocument(path: string) {
    try { setError(""); setPreview(await window.sensei.files.preview(path)); }
    catch (caught) { setError(messageOf(caught, "Unable to open that interview document.")); }
  }

  return <main className="standalone-shell">
    <ConfirmHost />
    <header className="topbar standalone-topbar"><div className="wordmark"><span className="wordmark-mark">S</span><span>Sensei</span></div><nav className="focus-navigation" aria-label="Interview window"><button className="btn-quiet" onClick={() => whenSaved(() => setPreview(null))} disabled={!preview}>Back to questions</button></nav><div className="standalone-title"><strong>{job ? jobCompany(job) : overview?.company ?? displayJobName(jobId)}</strong><small>{activeRound?.label ?? job?.title ?? "Interview preparation"}</small></div><button className="theme-toggle" onClick={() => setTheme(theme === "dark" ? "light" : "dark")}>{theme === "dark" ? "Day" : "Night"}</button></header>
    <section className="standalone-workspace">{error && <p className="inline-error">{error}</p>}{job && overview && activeRound ? preview ? <section className="viewer-panel standalone-document"><div className="viewer-header"><div><h1>{preview.name}</h1></div><div className="viewer-header-actions"><span className="label source">{preview.fileType.toUpperCase()}</span><button className="viewer-close" onClick={() => whenSaved(() => setPreview(null))} aria-label="Return to interview dashboard">×</button></div></div><DocumentView preview={preview} isBaseResume={false} onExported={() => undefined} onSaved={async (saved) => setPreview(saved)} /></section> : <InterviewView job={job} overview={overview} loading={false} initialRoundId={activeRound.id} standalone onRoundChange={setActiveRoundId} onOpenFile={(path) => void selectDocument(path)} /> : !error && <p className="dashboard-loading">Loading interview workspace…</p>}</section>
  </main>;
}




function ResumeSources({ settings, selectedPath, onSelect, onChoose, onRemoveSecondary }: { settings: Settings; selectedPath: string | null; onSelect: (path: string) => void; onChoose: (role: "base" | "secondary") => void; onRemoveSecondary: (path: string) => void }) {
  const secondary = settings.secondaryResumePaths;
  return <section className="resume-sources"><div className="resume-heading"><span>Resume sources</span><span className="count">{(settings.baseResumePath ? 1 : 0) + secondary.length}</span></div><div className="resume-row-label"><span>Base resume</span><button className="btn-quiet btn-small" onClick={() => onChoose("base")}>Change</button></div>{settings.baseResumePath ? <button className={`resume-file ${selectedPath === settings.baseResumePath ? "is-selected" : ""}`} onClick={() => onSelect(settings.baseResumePath!)}><span className="file-icon">{settings.baseResumePath.endsWith("docx") ? "DOC" : "PDF"}</span><span className="tree-name">{settings.baseResumePath.split("/").pop()}</span><span className="base-mark">Base</span></button> : <p className="empty-small">No base resume selected.</p>}<div className="resume-row-label"><span>Secondary resumes</span><button className="btn-quiet btn-small" onClick={() => onChoose("secondary")}>Add</button></div>{secondary.length ? secondary.map((path) => <div className="resume-file-row" key={path}><button className={`resume-file ${selectedPath === path ? "is-selected" : ""}`} onClick={() => onSelect(path)}><span className="file-icon">{path.endsWith("docx") ? "DOC" : "PDF"}</span><span className="tree-name">{path.split("/").pop()}</span></button><button className="remove-button" aria-label={`Remove ${path.split("/").pop()}`} title="Remove secondary resume" onClick={() => onRemoveSecondary(path)}>×</button></div>) : <p className="empty-small">Older resumes add historical support.</p>}<div className="resume-row-label education-label"><span>LinkedIn profile</span></div><p className="resume-note">Education and additional career context</p></section>;
}

function TreeNode({ node, selectedPath, baseResume, onSelect, depth = 0, selectedPaths, onTogglePath, onDelete, revealPath: highlightedPath }: { node: FileTreeNode; selectedPath: string | null; baseResume: string | null; onSelect: (path: string) => void; depth?: number; selectedPaths: string[]; onTogglePath: (path: string, checked: boolean) => void; onDelete: (path: string) => void; revealPath: string | null }) {
  const [open, setOpen] = useState(false);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const isPolicy = node.relativePath === "context/denylist.md";
  const descendants = filePaths([node]).filter((path) => path !== "context/denylist.md");
  const selectedCount = descendants.filter((path) => selectedPaths.includes(path)).length;
  const checked = isPolicy || (descendants.length > 0 && selectedCount === descendants.length);
  useEffect(() => { if (inputRef.current) inputRef.current.indeterminate = selectedCount > 0 && !checked; }, [selectedCount, checked]);
  useEffect(() => {
    if (node.kind === "directory" && highlightedPath && (highlightedPath === node.relativePath || highlightedPath.startsWith(`${node.relativePath}/`))) setOpen(true);
  }, [node.kind, node.relativePath, highlightedPath]);
  const canDelete = node.relativePath.includes("/");
  useEffect(() => { if (!menu) return; const close = () => setMenu(null); window.addEventListener("click", close); window.addEventListener("blur", close); return () => { window.removeEventListener("click", close); window.removeEventListener("blur", close); }; }, [menu]);
  const openMenu = (event: MouseEvent) => { event.preventDefault(); event.stopPropagation(); setMenu({ x: Math.max(8, Math.min(event.clientX, window.innerWidth - 240)), y: Math.max(8, Math.min(event.clientY, window.innerHeight - 260)) }); };
  const closeMenu = () => setMenu(null);
  const copyPath = () => { void window.sensei.app.copyText(node.relativePath).catch(() => undefined); closeMenu(); };
  const revealPath = () => { void window.sensei.files.reveal(node.relativePath).catch(() => undefined); closeMenu(); };
  const toggleContext = () => { void onTogglePath(node.relativePath, !checked); closeMenu(); };
  const menuView = menu && createPortal(<div className="tree-context-menu menu" role="menu" style={{ left: menu.x, top: menu.y }} onClick={(event) => event.stopPropagation()}>
    {node.kind === "directory" ? <button role="menuitem" className="menu-item" onClick={() => { setOpen((current) => !current); closeMenu(); }}>{open ? "Collapse folder" : "Expand folder"}</button> : <button role="menuitem" className="menu-item" onClick={() => { onSelect(node.relativePath); closeMenu(); }}>Open / Preview</button>}
    <button role="menuitem" className="menu-item" onClick={copyPath}>Copy relative path</button>
    <button role="menuitem" className="menu-item" onClick={revealPath}>Show in file manager</button>
    {!isPolicy && <button role="menuitem" className="menu-item" onClick={toggleContext}>{checked ? "Remove from terminal context" : "Add to terminal context"}</button>}
    {canDelete && <><hr /><button role="menuitem" className="menu-item is-danger" onClick={() => { closeMenu(); onDelete(node.relativePath); }}>Move {node.kind === "directory" ? "folder" : "file"} to Trash</button></>}
  </div>, document.body);
  if (node.kind === "directory") return <div className="tree-group" onContextMenu={openMenu}><div className="tree-directory-row"><input ref={inputRef} className="context-check" type="checkbox" aria-label={`Include ${node.displayName ?? node.name} in terminal context`} checked={checked} onChange={(event) => onTogglePath(node.relativePath, event.target.checked)} /><button className="tree-directory" style={{ paddingLeft: `${12 + depth * 13}px` }} onClick={() => setOpen(!open)}><span className="tree-chevron">{open ? "▾" : "▸"}</span><span className="tree-directory-copy"><b>{node.displayName ?? node.name}</b>{node.subtitle && <em>{node.subtitle}</em>}</span>{node.rating !== undefined && <span className="tree-rating">{node.rating === null ? "—" : `${node.rating.toFixed(1)}/5`}</span>}<small>{node.children?.length ?? 0}</small></button></div>{open && node.children?.map((child) => <TreeNode key={child.relativePath} node={child} selectedPath={selectedPath} baseResume={baseResume} onSelect={onSelect} depth={depth + 1} selectedPaths={selectedPaths} onTogglePath={onTogglePath} onDelete={onDelete} revealPath={highlightedPath} />)}{menuView}</div>;
  return <div className="tree-file-row" onContextMenu={openMenu}><button className={`tree-file ${selectedPath === node.relativePath ? "is-selected" : ""}`} style={{ paddingLeft: `${26 + depth * 13}px` }} onClick={() => onSelect(node.relativePath)}><input ref={inputRef} className="context-check" type="checkbox" aria-label={isPolicy ? `${node.name} is always enforced` : `Include ${node.name} in terminal context`} checked={checked} disabled={isPolicy} onClick={(event) => event.stopPropagation()} onChange={(event) => onTogglePath(node.relativePath, event.target.checked)} /><span className="file-icon">{node.fileType === "pdf" ? "PDF" : node.fileType === "docx" ? "DOC" : node.fileType === "text" || node.fileType === "json" || node.fileType === "rtf" ? "TXT" : "FILE"}</span><span className="tree-name" title={node.name}>{node.name}</span>{isPolicy && <span className="base-mark" title="Always-enforced career claim policy">Policy</span>}{node.relativePath === baseResume && <span className="base-mark" title="Configured base resume">Base</span>}</button>{menuView}</div>;
}
