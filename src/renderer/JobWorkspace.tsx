// The page of one job (U229): what they ask at the left, the resume or letter at the right, one next step above them.
// Looking things up (checks and fit, files, details) and everything rare is in the ⋯ menu beside the status.
import { useEffect, useMemo, useRef, useState } from "react";
import { resumeFile } from "../shared/call-sheet";
import { localDay } from "../shared/dates";
import { interviewSteps, interviewsOpen, openingStep, roundAction } from "../shared/interview-progress";
import { jobLabel } from "../shared/job-company";
import { documentText, linesOf, notOpened, toCheck, type JobDocument, type JobLine, type JobLines } from "../shared/job-lines";
import type { QueuePlace } from "../shared/job-queue";
import { findingDocument, lineText, type NoteDocument } from "../shared/line-notes";
import { normalPayText } from "../shared/pay";
import { locationLine } from "../shared/posting-fields";
import { DEFAULT_PDF_TEXT_SIZE, TRACKER_STATUSES, type ApplicationStatus, type FileTreeNode, type InterviewOverview, type JobFolderSummary, type JobTrackerUpdate, type PdfTextSize, type TrackerStatus } from "../shared/schemas";
import type { ResumeChanges } from "../shared/resume-changes";
import type { Submission } from "../shared/submission";
import { TRACKER_LABELS, draftedLabel, effectiveStatus, isArchived, notSentYet, readyToSend, statusLabel } from "../shared/tracker";
import { askAbout, askOf, followLine, isRunning, lineShown, useAgyLine, useDocumentOnScreen, useJobLines } from "./agy-line";
import { fileNodes, findNode, jobCompany, messageOf, toast, type JobWorkspaceTab } from "./app-shared";
import { DocInline } from "./DocInline";
import { FinishedPage, PdfChip, PdfFileItems, PdfTextSizeSelect, documentsChanged, pdfsCreated, usePdfFreshness } from "./Documents";
import { InterviewView, RoundLine, openRoundView, roundStep, startRound, useToday } from "./InterviewView";
import { DRAFT_ACTION_ID, type JobAction } from "./job-actions";
import { makePdfsLabel } from "./next-step";
import { OPEN_POSTING, jobStep, type PdfState } from "./job-step";
import { JobChecks, staleCopy } from "./JobChecks";
import { DebriefPanel } from "./JobDebrief";
import { EditJobDetails, JobDetails, JobFiles, SentFiles } from "./JobDetails";
import { ChangesView, JobDocumentView, lineWordsOf, rehome } from "./JobDocument";
import { FullPosting, PastePosting } from "./JobPosting";
import { FormAnswers, QuestionsPanel, useQuestionsWaiting } from "./JobQuestions";
import type { LineChoice } from "./line-card";
import { MenuButton } from "./Menu";
import { NextStep } from "./NextStep";
import { mayMakePdfs } from "./pdf-question";
import { usePostingReading } from "./PostingReading";
import { EmptyLine, Loading, Problem } from "./States";
import { SubTabPanel, SubTabs } from "./SubTabs";
import { pairOf, type Picked, type Request } from "./two-texts";
import { ToolNotes, useToolNotes } from "./ToolNotes";
import { RequestList, TwoTexts, useOutsideChanges } from "./TwoTexts";
import { readSession, useUiState, writeSession } from "./ui-state";
import { leaveEdits, whenSaved } from "./unsaved";
import { theirWords } from "../shared/whose";

type View = NoteDocument | "questions" | "checks" | "files" | "details";
const NO_LINES: JobLine[] = [];
const LOOK_UP: Partial<Record<View | "interview", string>> = { checks: "Checks and fit", files: "Files", details: "Details and notes" };

export function JobWorkspaceDashboard({ evaluationRequest, onOpenJobs, job, status, applicationLoading, overview: loadedOverview, interviewLoading: overviewLoading, jobTree, jobActions, queuePlace = null, baseResume, onAddResume, onAskAgy, onStatus, onSelect, activeTab, activeRoundId, onNavigate, onInsertPrompt, draftProblem, onUpdateTracker, onJobChanged, onJobRenamed }: {
  evaluationRequest?: { jobId: string; at: number } | null;
  onOpenJobs: () => void;
  job: JobFolderSummary;
  status: ApplicationStatus | null;
  applicationLoading: boolean;
  overview: InterviewOverview | null;
  interviewLoading: boolean;
  jobTree: FileTreeNode[];
  jobActions: JobAction[];
  /** Where the job is in Agy's line, if it is in it (#595). */
  queuePlace?: QueuePlace | null;
  baseResume: string | null;
  /** Opens the place where the base resume is added. */
  onAddResume: () => void;
  /** Opens the Agy panel. */
  onAskAgy: () => void;
  onStatus: (status: ApplicationStatus) => void;
  onSelect: (path: string, anchor?: string) => void;
  activeTab: JobWorkspaceTab;
  activeRoundId?: string;
  onNavigate: (jobId: string, tab: JobWorkspaceTab, roundId?: string) => void;
  onInsertPrompt: (action: Pick<JobAction, "prompt" | "label">) => void;
  /** Why the draft asked for here didn't start. */
  draftProblem: string | null;
  /** Saves the change; gives back what Undo does, when there is something to undo. */
  onUpdateTracker: (update: JobTrackerUpdate) => Promise<(() => Promise<void>) | undefined>;
  onJobChanged: (job: JobFolderSummary) => void;
  onJobRenamed?: (oldId: string, job: JobFolderSummary) => void;
}) {
  const drafted = job.hasApplicationMaterials;
  const tracked = effectiveStatus(job);
  const ready = readyToSend(job);
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => { setProblem(null); }, [job.id]);

  // ---- The job's files
  const files = useMemo(() => {
    const root = findNode(jobTree, `jobs/${job.id}`);
    return root ? fileNodes([root]).filter((node) => !node.relativePath.includes("/.sensei/")) : [];
  }, [jobTree, job.id]);
  const named = (name: string) => files.find((file) => file.name.toLowerCase() === name)?.relativePath ?? null;
  const resumePath = resumeFile(files)?.relativePath ?? null;
  const letterPath = FEATURES.coverLetters ? named("cover_letter.md") : null;
  const [postingVersion, setPostingVersion] = useState(0);
  const postingFile = files.find((file) => /^original_jd\./i.test(file.name))?.relativePath ?? null;
  const postingPath = postingFile ?? (postingVersion ? `jobs/${job.id}/original_jd.md` : null);
  const posting = usePostingReading(postingPath, postingVersion);
  // Before a draft only: the draft itself says what each request goes with.
  const tools = useToolNotes(FEATURES.profileQuestions && !drafted && postingPath && !isArchived(job) ? job.id : null, posting);

  // ---- The two texts
  const { lines, problem: unreadable, put } = useJobLines(drafted ? job.id : null, status);
  const letterSkipped = status?.validation?.coverLetterSkipped ?? null;

  // ---- Which view is open: the address says interview or files; the rest is kept per job for the session (#452)
  const [chosen, setChosen] = useUiState<View>(`job:${job.id}:view`, "resume");
  const view: View | "interview" = activeTab === "interview" ? "interview" : activeTab === "files" ? "files" : chosen;
  const lookUp = LOOK_UP[view];
  const document: NoteDocument | null = view === "resume" || view === "letter" ? view : null;
  const [editing, setEditing] = useState<NoteDocument | null>(null);
  const [comparing, setComparing] = useState<NoteDocument | null>(null);
  /** The document as its PDF will look, in place of its lines (#799). It stays on from the resume to the letter. */
  const [asPage, setAsPage] = useState(false);
  useEffect(() => { setEditing(null); setComparing(null); }, [job.id]);
  function go(next: View | "interview") {
    whenSaved(() => {
      setEditing(null); setComparing(null);
      if (next === "interview") { onNavigate(job.id, "interview", activeRoundId); return; }
      if (next !== "files") setChosen(next);
      onNavigate(job.id, next === "files" ? "files" : "application");
    });
  }
  // "Open the evaluation" from elsewhere is acted on once, not again on every return to the page (#329).
  useEffect(() => {
    if (evaluationRequest?.jobId !== job.id || readSession(`job:${job.id}:evaluation-request`) === evaluationRequest.at) return;
    writeSession(`job:${job.id}:evaluation-request`, evaluationRequest.at);
    setChosen("checks");
  }, [evaluationRequest?.at, job.id]);

  // ---- Lines: what is chosen, what Agy or another program changed, and the choices
  const page = useRef<HTMLElement>(null);
  const sheet = useRef<HTMLDivElement>(null);
  const [picked, setPicked] = useUiState<Picked>(`job:${job.id}:picked`, null);
  const shown: JobDocument | null = document ? lines?.[document] ?? null : null;
  // Once the application is sent nothing waits for a look; a line Agy changed since still does.
  const shownDocument = useMemo(() => shown && lines?.sent ? { ...shown, notes: [], blocks: shown.blocks.map((block) => block.kind === "line" ? { ...block, line: { ...block.line, check: block.line.beforeAgy ? block.line.check : null } } : block) } : shown, [shown, lines?.sent]);
  const shownLines = useMemo(() => shownDocument ? linesOf(shownDocument) : NO_LINES, [shownDocument]);
  const { changed, own } = useOutsideChanges(sheet, shownDocument?.path ?? "", shownLines);
  useDocumentOnScreen(job.id, editing || comparing ? null : document);
  const [epoch, setEpoch] = useState(0);
  const linesBefore = useRef<{ path: string; lines: JobLine[] } | null>(null);
  useEffect(() => {
    if (!shownDocument) return;
    const last = linesBefore.current;
    linesBefore.current = { path: shownDocument.path, lines: shownLines };
    if (last?.path === shownDocument.path && rehome(job.id, last.lines, shownLines)) setEpoch((now) => now + 1);
  }, [shownDocument, shownLines]);
  const requests: Request[] = useMemo(() => {
    if (lines?.requests.length) return lines.requests.map((request) => ({ id: request.id, text: request.text, kind: request.kind, state: request.state, lines: document ? request.lines[document] : [] }));
    return (posting?.requirements ?? []).map((item) => ({ id: item.id, text: item.text, kind: item.kind, state: null, lines: [] }));
  }, [lines, posting, document]);
  const marked = pairOf(picked, requests).lines;

  function pickLine(id: string | null) {
    setPicked(id ? { side: "line", id } : null);
    const line = shownLines.find((candidate) => candidate.id === id);
    if (!line || !document) return;
    followLine({ jobId: job.id, document, line: line.text });
    looked([line]);
  }
  /** Remembers that these changed lines were opened; the count goes down at once. */
  function looked(opened: JobLine[]) {
    const fresh = opened.filter((line) => line.kind !== "same" && !line.opened);
    if (!fresh.length || !lines || !document) return;
    const ids = new Set(fresh.map((line) => line.id));
    put({ ...lines, [document]: { ...lines[document]!, blocks: lines[document]!.blocks.map((block) => block.kind === "line" && ids.has(block.line.id) ? { ...block, line: { ...block.line, opened: true } } : block) } } as JobLines);
    void window.sensei.jobs.linesOpened(job.id, fresh.map((line) => line.text)).catch(() => undefined);
  }
  function pickRequest(id: string | null) {
    setPicked(id ? { side: "request", id } : null);
    setAsPage(false);
    const goesWith = requests.find((request) => request.id === id)?.lines ?? [];
    looked(shownLines.filter((line) => goesWith.includes(line.id)));
  }
  async function choose(line: JobLine, choice: LineChoice, text?: string) {
    if (!document) return;
    const target = document;
    // The words the page writes itself are not news.
    const words = choice === "reword" ? text : choice === "undoAgy" ? line.beforeAgy : choice === "back" ? line.before : choice === "useAgy" ? line.agysLine : null;
    if (words) own(words);
    let next: JobLines;
    try { next = await window.sensei.jobs.lineChoice(job.id, { document: target, id: line.id, line: line.text, choice, text }); }
    catch (caught) { throw new Error(messageOf(caught, "That could not be saved.")); }
    put(next);
    const now = words ? linesOf(next[target]).find((candidate) => candidate.id === line.id) ?? null : null;
    if (now) followLine({ jobId: job.id, document: target, line: now.text });
    const undo = (undone: "putIn" | "oldWords", shownAs: string) => () => {
      sheet.current?.focus({ preventScroll: true });
      own(line.text);
      void window.sensei.jobs.lineChoice(job.id, { document: target, id: null, line: shownAs, choice: undone })
        .then(documentsChanged, (caught: unknown) => toast(messageOf(caught, "The line could not be put back.")));
    };
    if (choice === "takeOut") {
      setPicked(null);
      sheet.current?.focus({ preventScroll: true });
      toast("Line taken out.", undo("putIn", line.text));
    }
    if (choice === "useAgy") toast("Agy's line is back.");
    else if (choice !== "keep" && now && now.text !== line.text) toast(choice === "reword" ? "Words saved." : "The earlier line is back.", undo("oldWords", now.text));
    if (choice !== "keep") documentsChanged();
    void window.sensei.jobs.getApplicationStatus(job.id).then(onStatus).catch(() => undefined);
  }
  function keepPart(part: string) {
    if (!document) return;
    sheet.current?.focus({ preventScroll: true });
    void window.sensei.jobs.keepPart(job.id, document, part).then((next) => { put(next); return window.sensei.jobs.getApplicationStatus(job.id).then(onStatus); }).catch((caught: unknown) => setProblem(messageOf(caught, "That could not be saved.")));
  }
  function askAgy(line: JobLine, typed: string) {
    if (!document) return;
    askAbout({ jobId: job.id, document, line: line.text }, typed);
    onAskAgy();
  }
  const workingOn = (line: JobLine) => {
    const ask = document ? askOf(lines, { document, line: line.text }) : null;
    return ask && isRunning(ask) ? { id: ask.id, says: ask.state === "working" ? "Agy is working on this line" : "This line waits for Agy" } : null;
  };
  // The Agy panel, or a message, asks for a line: its document opens, then the line comes into view.
  const { show } = useAgyLine();
  useEffect(() => {
    if (!show || show.jobId !== job.id || !lines) return;
    setAsPage(false);
    if (view !== show.document || editing || comparing) { go(show.document); return; }
    const line = linesOf(lines[show.document]).find((candidate) => lineText(candidate.text) === lineText(show.line));
    lineShown();
    if (line) setPicked({ side: "line", id: line.id });
  }, [show, lines, view, editing, comparing]);
  /** The first line to check, or with `unopened` the first changed line nobody opened yet. */
  function showFirst(unopened = false) {
    const first = (["resume", "letter"] as const).find((name) => (unopened ? notOpened : toCheck)(lines?.[name] ?? null) > 0);
    if (!first) return;
    setAsPage(false);
    whenSaved(() => {
      setEditing(null); setComparing(null);
      if (view !== first) { setChosen(first); onNavigate(job.id, "application"); }
      const line = linesOf(lines![first]).find((candidate) => unopened ? candidate.kind !== "same" && !candidate.opened : candidate.check || candidate.beforeAgy);
      // What is about the whole document stands above its lines.
      if ((!unopened && lines![first]!.notes.length) || !line) { setPicked(null); requestAnimationFrame(() => { sheet.current?.scrollIntoView({ block: "nearest" }); sheet.current?.focus({ preventScroll: true }); }); return; }
      setPicked({ side: "line", id: line.id });
      if (view === first) looked([line]);
      else if (line.kind !== "same" && !line.opened) void window.sensei.jobs.linesOpened(job.id, [line.text]).catch(() => undefined);
    });
  }

  // ---- The PDFs and sending
  const sources = [resumePath, letterPath].filter((path): path is string => path !== null);
  const freshness = usePdfFreshness(job.id).filter((item) => sources.includes(item.source));
  const pdf: PdfState | null = freshness.length === 0 ? null : freshness.some((item) => item.state === "none") ? "none" : freshness.some((item) => item.state === "stale") ? "stale" : "current";
  const [busy, setBusy] = useState(false);
  const [textSize, setTextSize] = useUiState<PdfTextSize>(`job:${job.id}:pdf-size`, DEFAULT_PDF_TEXT_SIZE);
  // Recruiter Edition: start from the recruiter's default PDF text size (Settings → Defaults for every candidate).
  useEffect(() => { if (FEATURES.candidates) void window.sensei.candidates.recruiterSettings().then((settings) => setTextSize(settings.defaults.pdfTextSize), () => undefined); }, []);
  const [submission, setSubmission] = useState<Submission | null>(null);
  const readSubmission = () => { if (FEATURES.candidates) void window.sensei.candidates.submission(job.id).then(setSubmission, () => setSubmission(null)); };
  useEffect(readSubmission, [job.id, job.tracker?.status]);
  async function makePdfs() {
    if (!resumePath || busy) return;
    setBusy(true); setProblem(null);
    try {
      if (!await leaveEdits() || !await mayMakePdfs(sources, go)) return;
      await window.sensei.files.exportJobPdfs(sources, textSize);
      // A drafted job's toast says it was marked applied, with Undo; one toast is enough.
      if (!(FEATURES.pdfsMarkApplied && ready)) toast(letterPath ? "PDFs saved." : "Resume PDF saved.");
      pdfsCreated(resumePath);
      documentsChanged();
    } catch (caught) { setProblem(`The PDFs could not be made: ${messageOf(caught, "unknown error")}`); }
    finally { setBusy(false); }
  }
  async function markApplied() {
    if (busy) return;
    setBusy(true); setProblem(null);
    try {
      if (sources.length && !await mayMakePdfs(sources, go, "applied")) return;
      if (FEATURES.candidates && resumePath) { await window.sensei.candidates.markApplied(job.id); readSubmission(); }
      else await onUpdateTracker({ status: "applied", appliedAt: localDay() });
    } catch (caught) { setProblem(messageOf(caught, "The job could not be marked applied.")); }
    finally { setBusy(false); }
  }
  function setStatus(next: TrackerStatus) {
    if (next === tracked) return;
    if (next === "applied" && ready) void markApplied();
    else void onUpdateTracker({ status: next });
  }

  // ---- Interviews. The rounds stay on screen while they are read again, so the page doesn't blink or lose the focus.
  const [kept, setKept] = useState<{ jobId: string; overview: InterviewOverview | null } | null>(null);
  const read = loadedOverview?.jobId === job.id ? loadedOverview : null;
  useEffect(() => { if (!overviewLoading) setKept({ jobId: job.id, overview: read }); }, [overviewLoading, read, job.id]);
  const overview = kept?.jobId === job.id ? kept.overview : read;
  const interviewLoading = overviewLoading && !overview;
  const steps = useMemo(() => interviewSteps(overview, job.tracker?.interviews ?? [], interviewsOpen(job), isArchived(job)), [overview, job]);
  const openStep = view === "interview" ? openingStep(steps, activeRoundId, overview?.currentRoundId) : null;
  /** The round's page puts its one main button where the next step stands. */
  const [actionSlot, setActionSlot] = useState<HTMLElement | null>(null);
  function goRound(roundId: string) {
    void window.sensei.interviews.setCurrentRound(job.id, roundId).catch(() => undefined);
    onNavigate(job.id, "interview", roundId);
  }
  const nowRound = steps.find((step) => step.state === "now");

  // ---- The next step
  const draftAction = jobActions.find((action) => action.id === DRAFT_ACTION_ID);
  const prepare = jobActions.find((action) => action.recommended && action.id !== DRAFT_ACTION_ID && action.id !== "start-current-mock");
  const issues = drafted ? status?.validation?.issues ?? [] : [];
  const today = useToday();
  const postingLink = /^https?:\/\//i.test(job.role?.source ?? "") ? job.role!.source : null;
  const roundNext = FEATURES.interviews && nowRound ? roundStep(nowRound, roundAction(nowRound, FEATURES.mockInterview, today), { today, cards: Boolean(nowRound.round?.artifactPaths.questionBank), view: null, canPrepare: true, mock: FEATURES.mockInterview }) : null;
  const step = jobStep({
    job, posting: postingPath !== null, baseResume: baseResume !== null, queue: queuePlace, letters: FEATURES.coverLetters,
    documents: lines ? { toCheck: toCheck(lines.resume) + toCheck(lines.letter), notOpened: notOpened(lines.resume) + notOpened(lines.letter), resume: lines.resume !== null } : null,
    otherErrors: issues.filter((issue) => issue.severity === "error" && findingDocument(issue) === null).length,
    pdf: resumePath ? pdf : null, link: postingLink !== null, onePdf: sources.length === 1,
    round: roundNext,
    prepare: FEATURES.interviews && prepare ? prepare.label : null,
  });
  // The button that was pressed may now mean something else, so the focus leaves it: Enter again decides nothing.
  const strip = useRef<HTMLDivElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const kind = step?.kind ?? null;
  const lastKind = useRef(kind);
  useEffect(() => {
    if (lastKind.current === kind) return;
    lastKind.current = kind;
    if (window.document.activeElement === window.document.body) (strip.current?.hasChildNodes() ? strip : title).current?.focus({ preventScroll: true });
  }, [kind]);
  // Opening a job, from a row that is gone now or from the job before it, puts the focus on its name.
  useEffect(() => { if (window.document.activeElement === window.document.body) title.current?.focus({ preventScroll: true }); }, [job.id]);
  const saveOutcome = (result: "accepted" | "declined") => {
    const before = job.tracker?.outcome;
    void onUpdateTracker({ outcome: { stageReached: "offer", reason: "", date: null, ...before, result } }).then(() => toast(result === "accepted" ? "Saved: you accepted the offer." : "Saved: you declined the offer."));
  };
  function act() {
    if (step?.action === OPEN_POSTING) window.open(postingLink!);
    else if (kind === "write" && draftAction) onInsertPrompt(draftAction);
    else if (kind === "resume") onAddResume();
    else if (kind === "check") showFirst();
    else if (kind === "found") go("checks");
    else if (kind === "pdfs") void makePdfs();
    else if (kind === "mark") void markApplied();
    else if (kind === "offer") saveOutcome("accepted");
    else if (kind === "round" && nowRound) {
      if (roundNext?.act === "prepare") return onInsertPrompt({ prompt: `Prepare ${jobLabel(job, " ")} ${nowRound.label} interview (job: ${job.id})`.replace(/\s+/g, " "), label: `Prepare ${nowRound.label.toLowerCase()}` });
      if (roundNext?.act === "debrief") openRoundView(job.id, "debrief");
      else if (roundNext) startRound(job.id, roundNext.act);
      goRound(nowRound.id);
    }
    else if (kind === "prepare" && prepare) onInsertPrompt(prepare);
  }
  function actQuietly() {
    if (kind === "mark") { void markApplied(); return; }
    const update = notSentYet(job);
    if (update) void onUpdateTracker(update);
  }
  /** The next step box holds the PDFs to drag; they stand nowhere else then. */
  const pdfsInStep = kind === "applied" || kind === "mark";
  const stale = ready && kind !== "write" && status?.state === "stale" && Boolean(status.changedSources?.length) && draftAction && !queuePlace;

  // ---- The page
  const waiting = useQuestionsWaiting(FEATURES.applicationQuestions && ready ? job.id : null);
  const hasInterview = FEATURES.interviews && (tracked !== "saved" || steps.length > 0 || view === "interview");
  const tabs = [
    { id: "resume" as const, label: "Resume", count: ready ? toCheck(lines?.resume ?? null) || null : null },
    ...(FEATURES.coverLetters && drafted && (letterPath || letterSkipped) ? [{ id: "letter" as const, label: "Letter", count: ready ? toCheck(lines?.letter ?? null) || null : null }] : []),
    ...(drafted && (FEATURES.applicationQuestions || FEATURES.candidates) ? [{ id: "questions" as const, label: "Questions", count: waiting || null }] : []),
    ...(hasInterview ? [{ id: "interview" as const, label: "Interview" }] : []),
  ];
  const openTab = tabs.some((tab) => tab.id === view) ? view as (typeof tabs)[number]["id"] : "resume";
  const has = (field: string) => postingPath !== null || job.editedFields.some((name) => name === field);
  const under = [jobCompany(job), has("location") || has("workMode") ? locationLine(job.location, job.role?.workMode ?? null) : null, has("pay") ? normalPayText(job.role?.pay) : null].filter(Boolean).join(", ");
  const [editingDetails, setEditingDetails] = useState(false);
  const documentPath = document === "resume" ? resumePath : document === "letter" ? letterPath : null;

  // The finished page is on screen: `TwoTexts` gives it more room (#805).
  const onPage = asPage && documentPath !== null && drafted && Boolean(shownDocument) && !unreadable && !editing && !comparing;

  const documentSide = <SubTabPanel idPrefix="job" value={openTab}>
    {document && documentPath && drafted && shownDocument && !unreadable && !editing && !comparing && <div className="segmented page-switch" role="group" aria-label={`How to show the ${document}`}>
      <button type="button" aria-pressed={!asPage} onClick={() => setAsPage(false)}>What changed</button>
      <button type="button" aria-pressed={asPage} onClick={() => setAsPage(true)}>Finished page</button>
    </div>}
    {view === "questions" ? <>{FEATURES.applicationQuestions && <QuestionsPanel jobId={job.id} />}{FEATURES.candidates && <FormAnswers />}</>
      : !document ? null
      : editing && documentPath ? <DocInline path={documentPath} label={document} onLeave={() => { setEditing(null); documentsChanged(); sheet.current?.focus({ preventScroll: true }); }} />
      : comparing ? <Compare jobId={job.id} document={comparing} onClose={() => setComparing(null)} />
      : document === "letter" && letterSkipped && !letterPath ? <EmptyLine>No letter: {letterSkipped}</EmptyLine>
      : !drafted ? <BaseResume path={baseResume} />
      : unreadable ? <><Problem>The {document} can't be shown line by line: {unreadable}</Problem>{documentPath && <DocInline path={documentPath} label={document} />}</>
      : !lines ? <Loading>Reading the {document}…</Loading>
      : !shownDocument ? <EmptyLine action={draftAction && document === "letter" ? <button className="btn-quiet" onClick={() => onInsertPrompt(draftAction)}>Write it</button> : undefined}>This job has no {document}.</EmptyLine>
      : asPage && documentPath ? <FinishedPage key={documentPath} path={documentPath} name={document} text={documentText(shownDocument)} textSize={textSize} />
      : <JobDocumentView jobId={job.id} name={document} document={shownDocument} epoch={epoch} marked={marked} changed={changed} workingOn={workingOn}
          onPick={pickLine} onChoose={choose} onKeepPart={keepPart} onAskAgy={askAgy} onEdit={() => setEditing(document)}
          onStop={(line, id) => void window.sensei.jobs.stopLine(job.id, id).then((words) => { if (words) askAbout({ jobId: job.id, document, line: line.text }, words); }).catch((caught: unknown) => setProblem(messageOf(caught, "That didn't work.")))} />}
  </SubTabPanel>;
  const tabRow = <SubTabs idPrefix="job" label="This application" tabs={tabs} value={openTab} onChange={go} actions={documentPath && drafted && !editing && !comparing ? <>
    {!pdfsInStep && <PdfChip source={documentPath} />}
    <MoreMenu label={`More for the ${document}`}>{(close) => <>
      <button className="menu-item" onClick={() => { close(); setEditing(document); }}>Edit the whole {document}</button>
      <button className="menu-item" onClick={() => { close(); setComparing(document); }}>{theirWords(`Compare with your base ${document}`)}</button>
      <PdfFileItems source={documentPath} />
    </>}</MoreMenu>
  </> : undefined} />;

  const list = <>
    {!postingPath ? <PastePosting jobId={job.id} onAdded={() => { setPostingVersion((now) => now + 1); }} />
      : requests.length ? <>
          {!drafted && !tools.notes.length && <p className="muted">{theirWords("Nothing here is compared with your files yet. That happens when the draft is written.")}</p>}
          <RequestList requests={requests} picked={picked} lineWords={lineWordsOf(shownDocument)} onPick={pickRequest} under={(id) => { const notes = tools.notes.filter((note) => note.requestId === id); return notes.length ? <ToolNotes jobId={job.id} notes={notes} onAnswered={tools.reload} /> : null; }} />
        </>
      : posting === undefined ? <Loading>Reading the posting…</Loading> : <EmptyLine>This posting lists no requirements.</EmptyLine>}
    {postingPath && <FullPosting jobId={job.id} path={postingPath} record={posting} folded={requests.length > 0} onChanged={() => setPostingVersion((now) => now + 1)} />}
  </>;

  return <section className="job-page" ref={page}>
    <header className="job-top">
      <div className="job-top-row">
        <button className="btn-link" onClick={onOpenJobs}>Back to all jobs</button>
        <div className="job-top-actions">
          <MenuButton className="job-status" listClassName="job-status-list" label="Status" choice buttonProps={{ className: "btn-quiet" }}
            choices={TRACKER_STATUSES.map((value) => ({ id: value, label: value === "saved" && drafted ? draftedLabel() : TRACKER_LABELS[value], current: value === tracked, run: () => setStatus(value) }))}>Status: {statusLabel(job)}{isArchived(job) && !/archived/i.test(statusLabel(job)) ? ", archived" : ""}</MenuButton>
          <MoreMenu label="More for this job">{(close) => {
            const item = (label: string, run: () => void, disabled = false) => <button className="menu-item" disabled={disabled} onClick={() => { close(); run(); }}>{label}</button>;
            return <>
              {(drafted || issues.length > 0 || job.rating !== null) && item("Checks and fit", () => go("checks"))}
              {item("Details and notes", () => go("details"))}
              {item("Files", () => go("files"))}
              {FEATURES.interviews && !hasInterview && item("Interview", () => go("interview"))}
              {resumePath && item(makePdfsLabel({ one: sources.length === 1, again: pdf === "current" || pdf === "stale", marks: ready }), () => void makePdfs(), busy)}
              {resumePath && <PdfTextSizeSelect value={textSize} onChange={setTextSize} disabled={busy} />}
              {drafted && draftAction && !queuePlace && item("Write it again with Agy", () => onInsertPrompt(draftAction))}
              {/* A new posting of a role you had before gets its own job; this opens the earlier one (#456). */}
              {job.earlierJobId && item("Open the earlier posting", () => onNavigate(job.earlierJobId!, "overview"))}
              {/* After a corrected company or title, the folder and resume file can follow it (#115). */}
              {onJobRenamed && job.editedFields.some((field) => field === "company" || field === "title") && item("Rename folder to match", () => void leaveEdits().then((leave) => leave ? window.sensei.jobs.renameFolder(job.id) : null).then((next) => { if (next) onJobRenamed(job.id, next); }).catch((caught: unknown) => setProblem(messageOf(caught, "The folder could not be renamed."))))}
              {item(job.tracker?.archivedAt ? "Unarchive" : "Archive", () => void onUpdateTracker({ archivedAt: job.tracker?.archivedAt ? null : localDay() }))}
            </>;
          }}</MoreMenu>
        </div>
      </div>
      <div className="job-title-row">
        <div className="job-title"><h1 ref={title} tabIndex={-1}>{job.title ?? "Role not recorded"}</h1>{under && <p className="muted">{under}</p>}</div>
        <div className="job-step" ref={strip} tabIndex={-1}>
          {openStep ? <span ref={setActionSlot} />
            : step?.kind === "queued" ? <p className="nothing-next" role="status">{step.sentence}{queuePlace!.state !== "running" && <> <button className="btn-link" onClick={onOpenJobs}>{queuePlace!.link}</button></>}</p>
            : step || (drafted && lines) ? <NextStep key={kind} sentence={step?.sentence ?? null} detail={stale ? <>{step?.detail} {staleCopy(status!.changedSources ?? [])}</> : kind === "pdfs" && step?.detail ? <>{step.detail} <button className="btn-link" onClick={() => showFirst(true)}>Show the next</button></> : step?.detail}
                files={pdfsInStep && sources.map((source) => <PdfChip key={source} source={source} brief />)}
                action={step?.action ? { label: busy && kind === "pdfs" ? `Making the PDF${sources.length > 1 ? "s" : ""}…` : step.action, onClick: act, disabled: kind === "write" && !draftAction } : undefined}>
                {step?.quiet && <button className="btn-link" disabled={busy} onClick={actQuietly}>{step.quiet}</button>}
                {kind === "offer" && <button className="btn-quiet" onClick={() => saveOutcome("declined")}>I declined it</button>}
                {(kind === "write" || kind === "resume") && !drafted && <button className="btn-quiet" onClick={() => void onUpdateTracker({ archivedAt: localDay() }).then((undo) => { if (undo) toast("Archived. It is under Archived in Jobs.", () => void undo()); })}>Not for me</button>}
                {stale && <button className="btn-quiet" onClick={() => onInsertPrompt(draftAction)}>Write it again</button>}
              </NextStep> : null}
          {draftProblem && <Problem>{draftProblem}</Problem>}
        </div>
      </div>
    </header>
    {problem && <Problem>{problem}</Problem>}
    {editingDetails && <EditJobDetails job={job} onClose={() => setEditingDetails(false)} onSaved={(next) => { onJobChanged(next); setEditingDetails(false); }} />}
    {lookUp ? <>
      <div className="job-look-up"><h2>{lookUp}</h2><button className="btn-link" onClick={() => go("resume")}>Back to the {drafted ? "resume" : "posting"}</button></div>
      {view === "checks" && <JobChecks job={job} status={status} loading={applicationLoading} evaluationPath={named("evaluation.md")} onStatus={onStatus} />}
      {view === "files" && <JobFiles jobId={job.id} files={files} onSelect={onSelect} />}
      {view === "details" && <JobDetails job={job} posting={postingPath !== null} onUpdate={onUpdateTracker} onEdit={() => setEditingDetails(true)}>{submission && <SentFiles jobId={job.id} submission={submission} onChanged={readSubmission} />}</JobDetails>}
    </> : view === "interview" ? <>
      {tabRow}
      <SubTabPanel idPrefix="job" value="interview">
        {interviewLoading ? <Loading>Reading rounds…</Loading> : steps.length > 0 && <RoundLine steps={steps} currentId={openStep?.id ?? null} onSelect={goRound} next={isArchived(job) || tracked === "offer" || steps.some((round) => round.round?.status === "planned" && !round.date) ? undefined : { jobId: job.id, onPrepare: (label) => onInsertPrompt({ prompt: `Prepare ${jobLabel(job, " ")} ${label ? `${label} interview` : "next interview round"} (job: ${job.id})`.replace(/\s+/g, " "), label: `Prepare ${label?.toLowerCase() ?? "next round"}` }), onSaved: (next, roundId) => { setKept({ jobId: job.id, overview: next }); goRound(roundId); } }} />}
        <InterviewView job={job} overview={overview} loading={interviewLoading} initialRoundId={activeRoundId} actionSlot={actionSlot} onOverview={(next) => setKept({ jobId: job.id, overview: next })} onRoundChange={goRound} onOpenFile={(path) => onSelect(path)} onInsertPrompt={(text, label) => onInsertPrompt({ prompt: text, label })} />
        {tracked !== "saved" && tracked !== "applied" && <DebriefPanel job={job} prepared={(overview?.rounds ?? []).filter((round) => round.status !== "planned").length} closed={tracked === "rejected" || tracked === "withdrawn"} onUpdateTracker={onUpdateTracker} onInsertPrompt={onInsertPrompt} />}
      </SubTabPanel>
    </> : <TwoTexts listTitle="What they ask for" list={list} picked={picked} requests={requests} page={onPage}>
      {tabRow}
      <div ref={sheet} tabIndex={-1} className="job-document">{documentSide}</div>
    </TwoTexts>}
  </section>;
}

/** The base resume beside a posting nothing is written for yet. */
function BaseResume({ path }: { path: string | null }) {
  if (!path) return <EmptyLine>{theirWords("Your resume isn't in the app yet.")}</EmptyLine>;
  return <><p className="muted">{theirWords("Your resume, not changed for this job yet.")}</p><DocInline path={path} label="resume" readOnly /></>;
}

/** Every change against the base document at once (U198). */
function Compare({ jobId, document, onClose }: { jobId: string; document: NoteDocument; onClose: () => void }) {
  const [changes, setChanges] = useState<ResumeChanges | null | undefined>(undefined);
  useEffect(() => {
    let cancelled = false;
    void (document === "resume" ? window.sensei.jobs.resumeChanges(jobId) : window.sensei.jobs.letterChanges(jobId)).then((next) => { if (!cancelled) setChanges(next); }, () => { if (!cancelled) setChanges(null); });
    return () => { cancelled = true; };
  }, [jobId, document]);
  return <><button className="btn-quiet" onClick={onClose}>Back to the lines</button>
    {changes === undefined ? <Loading>Comparing…</Loading> : changes ? <ChangesView changes={changes} base={document === "resume" ? "resume" : "cover letter"} /> : <EmptyLine>There is no base {document} to compare with.</EmptyLine>}</>;
}

/** A ⋯ menu whose rows are more than simple choices (menu-dismiss.ts closes it from outside and with Escape). */
function MoreMenu({ label, children }: { label: string; children: (close: () => void) => React.ReactNode }) {
  const menu = useRef<HTMLDetailsElement>(null);
  return <details className="jobs-more" ref={menu}><summary aria-label={label} title={label}>⋯</summary><div className="jobs-more-menu menu">{children(() => { menu.current?.removeAttribute("open"); menu.current?.querySelector("summary")?.focus(); })}</div></details>;
}
