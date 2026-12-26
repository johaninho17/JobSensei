// The Jobs page (U229): one sentence about what is next, then every job in groups, or the board. What a row says and
// where it stands is jobs-list.ts; an open row is JobRowDetail.tsx. New matches of the job search stand under New.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type MouseEvent } from "react";
import { activeInterviews, interviewSteps, interviewsOpen, type InterviewStep } from "../shared/interview-progress";
import { NO_FACETS, facetChips, facetsActive, matchesFacets, type JobFacets, type JobView } from "../shared/job-organize";
import { focusLocation } from "../shared/posting-fields";
import { DEFAULT_RANKING, areasFor, rankInbox, type JobSearchState, type RankingWeights } from "../shared/job-search";
import { jobsToCsv } from "../shared/jobs-csv";
import { localDay } from "../shared/dates";
import { TRACKER_STATUSES, type InterviewOverview, type JobFolderSummary, type JobQueue, type JobTrackerUpdate, type TrackerStatus } from "../shared/schemas";
import { STALE_DAYS, TRACKER_LABELS, effectiveStatus, isArchived, notSentYet, readyToSend, staleApplications, statusGroupOf } from "../shared/tracker";
import { jobCompany, plural, saveFavoriteJobIds, storedFavoriteJobIds, type JobWorkspaceTab, type QueueJob } from "./app-shared";
import { askConfirm } from "./confirm";
import { draftFound, foundError, saveFound } from "./found-actions";
import { GroupedList, type ListRow } from "./GroupedList";
import { useToday } from "./InterviewView";
import { JobMenu, JobMenuButton, type JobMenuHandlers } from "./JobMenu";
import { CompanyStrip, JobFilters, SavedViews, storeJobViews, storedJobViews } from "./JobOrganize";
import { JobQueueBox } from "./JobQueueBox";
import { JobDetail, MatchDetail, NewJobDetail, type AfterRow } from "./JobRowDetail";
import { JobsBoard } from "./JobsBoard";
import { DataHealthPanel } from "./JobsNotices";
import { GROUP_FIRST, GROUP_TITLES, RESULTS_FIRST, SORTS, entryCompany, entrySentence, groupForStatus, groupHead, headStep, inOnly, listGroups, matchAsk, needOf, nextWaiting, payWords, placeOfRow, placeWords, rowFact, searchEntries, stateWords, statusOfGroup, stillWaits, type Entry, type GroupHead, type GroupId, type HeldRow, type JobsSort, type NextRound, type Only } from "./jobs-list";
import { MenuButton, type MenuChoice } from "./Menu";
import { bulkMovedLine } from "./move-toasts";
import { NextStep } from "./NextStep";
import { EmptyLine, Problem } from "./States";
import { flag, oneOf, useUiState, writeSession } from "./ui-state";
import { useOpenLines } from "./use-open-lines";

/** CSV columns follow the edition: no interview column where interviews are left out. */
export const CSV_COLUMNS = { interviews: FEATURES.interviews };
const LIST_KEY = "jobs";
const SORT_LABELS: Record<JobsSort, string> = { added: "Newest first", fit: "Best fit first", company: "Company A to Z", role: "Role A to Z" };
const ONLY_LABELS: Record<Only, string> = { all: "All jobs", favorites: "Favorites", reached: "Went to an interview", quiet: `No news for ${STALE_DAYS}+ days` };

/** Opens Jobs fresh from another page, on one group and with only this filter on, so the list is the jobs a count named. */
export function askForJobs(status: string, only: Only = "all"): void {
  const group = groupForStatus(status);
  writeSession("jobs:query", "");
  writeSession("jobs:facets", NO_FACETS);
  writeSession("jobs:only", only);
  writeSession("jobs:held", null);
  writeSession("jobs:goto", group);
  writeSession(`list:${LIST_KEY}`, group ? { [group]: true } : {});
}
/** The place's own button opens the list from its top, with no row open. */
export function openJobsAtTop(): void { writeSession("jobs:held", null); }

export function JobsHome({ jobs, ranking = DEFAULT_RANKING, searching = null, onOpenSearch, onQueueFound, onDraftJob, onArchiveQuiet, onOrderChange, onOpenJob, onOpenJobView, onOpenEvaluation, onMoveToTrash, onUpdateTracker, onToast, queue, agyReady, onOpenAgy, onSaveQueue, onQueueJob, onAddJob, setup }: {
  jobs: JobFolderSummary[];
  /** How matches are ordered (Agy page, Behavior). */
  ranking?: RankingWeights;
  /** What a running job search is doing. */
  searching?: string | null;
  /** The searching itself: settings, runs, and the matches already dealt with. Not in the Recruiter Edition. */
  onOpenSearch?: () => void;
  /** Sends a match for drafts; returns how many jobs are ahead of it. */
  onQueueFound: (id: string) => Promise<number>;
  /** Sends a job of the person's own for drafts. */
  onDraftJob: (jobId: string) => Promise<void>;
  /** Archives applications with no reply, now and from then on (#650): null once that is on, missing in the Recruiter Edition. */
  onArchiveQuiet?: (() => void) | null;
  onOrderChange?: (ids: string[]) => void;
  onOpenJob: (jobId: string) => void;
  onOpenJobView: (jobId: string, tab: JobWorkspaceTab, roundId?: string) => void;
  onOpenEvaluation: (jobId: string) => void;
  onMoveToTrash: (jobId: string) => void;
  onUpdateTracker: (jobId: string, update: JobTrackerUpdate, options?: { quiet?: boolean; undoOf?: TrackerStatus }) => Promise<(() => Promise<void>) | undefined>;
  onToast: (message: string, undo?: () => void) => void;
  queue: JobQueue;
  agyReady: boolean;
  onOpenAgy: () => void;
  onSaveQueue: (queue: JobQueue) => void;
  onQueueJob: QueueJob;
  onAddJob: () => void;
  setup?: React.ReactNode;
}) {
  const [query, setQuery] = useUiState("jobs:query", "");
  const [facets, setFacets] = useUiState<JobFacets>("jobs:facets", NO_FACETS);
  const [only, setOnly] = useUiState<Only>("jobs:only", "all");
  const [sort, setSort] = useUiState<JobsSort>("sensei-jobs-sort", "added", { saved: oneOf(SORTS) });
  const [view, setView] = useUiState<"list" | "board">("sensei-jobs-view", "list", { saved: oneOf(["list", "board"] as const) });
  const [views, setViews] = useState<JobView[]>(storedJobViews);
  const [addOpen, setAddOpen] = useUiState("sensei-jobs-add-open", false, { saved: flag() });
  // The open row and where it was opened: it stays there, whatever is decided on it, until the person goes on.
  const [held, setHeld] = useUiState<HeldRow | null>("jobs:held", null);
  const [goto, setGoto] = useUiState<GroupId | null>("jobs:goto", null);
  const [, setWhole] = useUiState<Record<string, boolean>>(`list:${LIST_KEY}`, {});
  const [healthOpen, setHealthOpen] = useState(false);
  const [note, setNote] = useState("");
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const anchor = useRef<string | null>(null);
  const [menu, setMenu] = useState<{ job: JobFolderSummary; x: number; y: number } | null>(null);
  const [favorites, setFavorites] = useState<Set<string>>(storedFavoriteJobIds);
  useEffect(() => { saveFavoriteJobIds(favorites); }, [favorites]);
  const root = useRef<HTMLDivElement>(null);
  const today = useToday();
  const now = useMemo(() => new Date(), [today, jobs]);

  const [lines, setLines] = useOpenLines(jobs);
  const [found, setFound] = useUiState<JobSearchState | null>("search:state", null);
  const [searchedPlaces, setSearchedPlaces] = useUiState<string[]>("jobs:searched-places", []);
  useEffect(() => {
    if (!FEATURES.jobSearch) return;
    void window.sensei.jobSearch.get().then((result) => { setFound(result.state); setSearchedPlaces(result.settings.locations); }, () => undefined);
    return window.sensei.jobSearch.onUpdated(setFound);
  }, []);
  const rounds = useNextRounds(jobs);

  const filtered = facetsActive(facets) > 0 || only !== "all";
  const waiting = useMemo(() => new Set(queue.items.flatMap((item) => item.jobId && item.status !== "done" ? [item.jobId] : [])), [queue]);
  const kept = useMemo(() => filtered ? jobs.filter((job) => matchesFacets(job, facets) && inOnly(job, only, favorites)) : jobs, [jobs, facets, only, favorites, filtered]);
  // Filters are about jobs; a match has neither a status nor tags, so it steps aside while one is on.
  const allItems = useMemo(() => rankInbox((found?.items ?? []).filter((item) => item.status === "new" || item.id === held?.id), sort === "company" ? "company" : "fit", ranking)
    // A posting with many offices names the person's own area.
    .map((item) => ({ ...item, location: focusLocation(item.location, areasFor(searchedPlaces)) ?? item.location })), [found, searchedPlaces, sort, ranking, held?.id]);
  const items = useMemo(() => filtered ? [] : allItems, [allItems, filtered]);
  // What each group has without the filter, so one it empties says so and never looks as if nothing were there.
  const unfiltered = useMemo(() => filtered ? new Map(listGroups({ jobs, matches: allItems, lines, now }).map((group) => [group.id, group.entries.length])) : null, [filtered, jobs, allItems, lines, now]);
  const groups = useMemo(() => listGroups({ jobs: kept, matches: items, lines, rounds, sort, held, waiting: filtered ? undefined : waiting, now }), [kept, items, lines, rounds, sort, held, waiting, filtered, now]);
  const typed = query.trim();
  // Search looks at everything, a job in the queue and an archived one included.
  const all = useMemo(() => typed ? listGroups({ jobs: kept, matches: items, lines, now }).flatMap((group) => group.entries) : [], [typed !== "", kept, items, lines, now]);
  const results = useMemo(() => typed ? searchEntries(all, typed) : [], [all, typed]);
  const shownEntries = typed ? results : groups.flatMap((group) => group.entries);
  const onBoard = view === "board" && !typed;
  const boardJobs = useMemo(() => kept.filter((job) => !isArchived(job)).sort((a, b) => sort === "company" ? jobCompany(a).localeCompare(jobCompany(b)) : sort === "role" ? (a.title ?? "").localeCompare(b.title ?? "") : sort === "fit" ? (b.rating ?? -1) - (a.rating ?? -1) : Date.parse(b.createdAt) - Date.parse(a.createdAt)), [kept, sort]);
  const listedJobs = onBoard ? boardJobs : shownEntries.flatMap((entry) => entry.kind === "job" ? [entry.job] : []);
  const order = onBoard ? boardJobs.map((job) => job.id) : shownEntries.map((entry) => entry.id);
  const orderKey = order.join("|");
  // [ and ] on a job page follow this list's order.
  useEffect(() => { onOrderChange?.(listedJobs.map((job) => job.id)); }, [orderKey]);
  useEffect(() => { const ids = new Set(order); setSelected((current) => { const next = new Set([...current].filter((id) => ids.has(id))); return next.size === current.size ? current : next; }); }, [orderKey]);

  // ---- The open row ----
  const openId = held && shownEntries.some((entry) => entry.id === held.id) ? held.id : null;
  const landing = useRef<string | null>(null);
  function openRow(id: string | null) {
    if (id === null) { setHeld(null); return; }
    // Where it stands once the row before it has gone where it belongs.
    const place = placeOfRow(listGroups({ jobs: kept, matches: items, lines, rounds, sort, waiting: filtered ? undefined : waiting, now }), id);
    if (!place) return;
    landing.current = id;
    // A row further down a shortened group is brought into sight with its group.
    const first = GROUP_FIRST[place.group];
    if (!typed && !filtered && first !== undefined && place.at >= first) setWhole((current) => ({ ...current, [place.group]: true }));
    setHeld(place);
  }
  const rowElement = (id: string) => root.current?.querySelector<HTMLElement>(`[data-row="${CSS.escape(id)}"]`);
  // The focus goes to the first text of a row just opened, never to a button.
  useLayoutEffect(() => {
    const id = landing.current;
    const row = id && openId === id ? rowElement(id) : null;
    if (!row) return;
    landing.current = null;
    row.scrollIntoView({ block: "nearest" });
    row.querySelector<HTMLElement>(".row-lead")?.focus({ preventScroll: true });
  });
  // A decision takes its button away; the focus stays in the row, on its first text.
  const openEntry = openId ? shownEntries.find((entry) => entry.id === openId) : undefined;
  const openWaits = Boolean(openEntry && stillWaits(openEntry, lines, now) && !waiting.has(openEntry.id));
  useEffect(() => {
    if (openId && document.activeElement === document.body) rowElement(openId)?.querySelector<HTMLElement>(".row-lead")?.focus({ preventScroll: true });
  }, [openId, openWaits]);
  function foldRow() {
    const id = openId;
    openRow(null);
    if (id) requestAnimationFrame(() => rowElement(id)?.querySelector<HTMLElement>(".list-open")?.focus({ preventScroll: true }));
  }
  useLayoutEffect(() => {
    if (!goto || !root.current) return;
    root.current.querySelector(`section[aria-label="${GROUP_TITLES[goto]}"]`)?.scrollIntoView({ block: "start" });
    setGoto(null);
  }, [goto]);

  // ---- Deciding ----
  const update = (jobId: string, change: JobTrackerUpdate) => onUpdateTracker(jobId, change);
  async function archiveJob(job: JobFolderSummary, archive: boolean) {
    const day = localDay();
    const undo = await onUpdateTracker(job.id, { archivedAt: archive ? day : null }, { quiet: true });
    onToast(`${jobCompany(job)}: ${archive ? "archived" : "back in Jobs"}`, undo && (() => void undo()));
  }
  /** A job saved for later is the person's choice, so it stops being new. */
  async function keepForLater(job: JobFolderSummary) { await onUpdateTracker(job.id, { status: "saved" }, { quiet: true }); onToast(`${jobCompany(job)}: saved for later`); }
  const act = async (run: () => Promise<void>) => { setBusy(true); setProblem(""); try { await run(); } catch (caught) { setProblem(foundError(caught)); } finally { setBusy(false); } };
  const readFound = async () => setFound((await window.sensei.jobSearch.get()).state);
  const draftMatches = (ids: string[]) => act(async () => { const message = await draftFound(ids, onQueueFound); await readFound(); onToast(message); exitSelect(); });
  const saveMatches = (ids: string[]) => act(async () => {
    const message = await saveFound(ids);
    const state = (await window.sensei.jobSearch.get()).state;
    // Saved on purpose: it stands under Saved, not under New a second time.
    for (const item of state.items) if (ids.includes(item.id) && item.jobId) await window.sensei.jobs.updateTracker(item.jobId, { status: "saved" });
    setFound(state); onToast(message); exitSelect();
  });
  const dismissMatches = (ids: string[]) => act(async () => {
    setFound(await window.sensei.jobSearch.setStatus(ids, "dismissed"));
    onToast(ids.length === 1 ? "Put away. It won't be offered again." : `Put away ${ids.length} jobs. They won't be offered again.`, () => void window.sensei.jobSearch.setStatus(ids, "new").then(setFound));
    exitSelect();
  });
  const rateMatches = (ids: string[]) => act(async () => { const { waits } = await window.sensei.jobSearch.rate(ids.slice(0, 10)); onToast(waits ? "Agy is out of quota. It rates them when it's back." : "Agy is rating them. You'll be told when it finishes."); exitSelect(); });

  const stale = staleApplications(jobs);
  async function closeStale() {
    if (!(await askConfirm({ title: `Mark ${plural(stale.length, "application")} as rejected?`, body: `No reply after ${STALE_DAYS} days. You can change any of them back later.`, confirmLabel: "Mark as rejected", risk: "none" }))) return;
    const closed = [...stale];
    const undos: Array<(() => Promise<void>) | undefined> = [];
    for (const job of closed) undos.push(await onUpdateTracker(job.id, { status: "rejected" }, { quiet: true }));
    onToast(`Marked ${plural(closed.length, "application")} as rejected`, () => void (async () => { for (const undo of undos) await undo?.(); })());
  }

  // ---- Selecting ----
  function exitSelect() { setSelecting(false); setSelected(new Set()); anchor.current = null; }
  function toggleSelected(id: string, event?: { shiftKey?: boolean }) {
    setSelecting(true);
    if (held) setHeld(null);
    const from = anchor.current;
    setSelected((current) => {
      const next = new Set(current);
      if (event?.shiftKey && from && order.includes(from)) { const [a, b] = [order.indexOf(from), order.indexOf(id)].sort((x, y) => x - y); for (const between of order.slice(a, b! + 1)) next.add(between); }
      else if (!next.delete(id)) next.add(id);
      return next;
    });
    anchor.current = id;
  }
  useEffect(() => {
    if (!selecting) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape" && !document.querySelector("[aria-modal='true']")) exitSelect(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selecting]);
  const chosenJobs = jobs.filter((job) => selected.has(job.id));
  const chosenMatches = items.filter((item) => selected.has(item.id)).map((item) => item.id);
  async function setSelectedStatus(status: TrackerStatus) {
    const chosen = chosenJobs.filter((job) => effectiveStatus(job) !== status);
    if (!chosen.length) return;
    const undos: Array<(() => Promise<void>) | undefined> = [];
    setBusy(true);
    try { for (const job of chosen) undos.push(await onUpdateTracker(job.id, { status }, { quiet: true })); } finally { setBusy(false); }
    onToast(bulkMovedLine(chosen, status), () => void (async () => { for (const undo of undos) await undo?.(); })());
    exitSelect();
  }
  /** Brings archived jobs back. A rejected or withdrawn job is archived by its status, so it stays. */
  const putAway = chosenJobs.filter((job) => job.tracker?.archivedAt);
  async function unarchiveSelected() {
    const chosen = [...putAway];
    setBusy(true);
    const undos: Array<(() => Promise<void>) | undefined> = [];
    try { for (const job of chosen) undos.push(await onUpdateTracker(job.id, { archivedAt: null }, { quiet: true })); } finally { setBusy(false); }
    onToast(`${plural(chosen.length, "job")} back in Jobs`, () => void (async () => { for (const undo of undos) await undo?.(); })());
    exitSelect();
  }

  const handlersFor = (job: JobFolderSummary): JobMenuHandlers => ({
    onOpen: () => onOpenJob(job.id), onOpenEvaluation: () => onOpenEvaluation(job.id), onOpenInterview: job.interviewRoundLabel ? () => onOpenJobView(job.id, "interview") : null,
    onMoveToTrash: () => onMoveToTrash(job.id), onSetStatus: (status) => void update(job.id, { status: statusOfGroup(status) }), onArchive: (archive) => void archiveJob(job, archive), favorite: favorites.has(job.id),
    onToggleFavorite: () => setFavorites((current) => { const next = new Set(current); if (!next.delete(job.id)) next.add(job.id); return next; }),
  });

  // ---- Rows ----
  function detailOf(entry: Entry): React.ReactNode {
    const next = nextWaiting(groups, entry.id, lines, now);
    const after: AfterRow = { next: next && { name: entryCompany(next), open: () => openRow(next.id) }, onOpenJob: () => onOpenJob(entry.id) };
    if (entry.kind === "match") return <MatchDetail item={entry.item} busy={busy} after={after} onDraft={() => void draftMatches([entry.id])} onLater={() => void saveMatches([entry.id])} onNotForMe={() => void dismissMatches([entry.id])} />;
    const { job } = entry;
    const unsent = notSentYet(job, now);
    if (readyToSend(job) || job.hasApplicationMaterials) return <JobDetail job={job} need={needOf(job, lines, now)} state={stateWords(job, lines, rounds, now)} after={after}
      onLines={(open) => setLines((current) => current[job.id] === open ? current : { ...current, [job.id]: open })}
      onApplied={() => void update(job.id, { status: "applied", appliedAt: localDay() })} onNotSent={unsent && (() => void onUpdateTracker(job.id, unsent, { quiet: true }))} />;
    return <NewJobDetail job={job} busy={busy} decided={!stillWaits(entry, lines, now) || waiting.has(job.id)} state={waiting.has(job.id) ? "Waiting to be written" : stateWords(job, lines, rounds, now)} after={after}
      onDraft={() => void act(() => onDraftJob(job.id))} onLater={() => void keepForLater(job)} onNotForMe={() => void archiveJob(job, true)} />;
  }
  /** `group` with what its heading says; without it, a search result, which says where the job stands by itself. */
  function rowOf(entry: Entry, group?: { id: GroupId; head: GroupHead }): ListRow {
    const mark = selecting && <span className="row-pick" role="img" aria-label={selected.has(entry.id) ? "Selected" : "Not selected"}>{selected.has(entry.id) ? "✓" : ""}</span>;
    if (entry.kind === "match") return { id: entry.id, title: <>{mark}{entry.item.title ?? "Untitled role"}</>, place: entry.item.company ?? "Company not named", facts: [entry.item.location, payWords(entry.item.pay)], state: group ? matchAsk(entry.item) : "New", detail: openId === entry.id ? detailOf(entry) : null,
      actions: entry.item.status === "new" ? <MenuButton className="jobs-menu" listClassName="is-right" label={`More for ${entry.item.company ?? "this job"}`} buttonProps={{ className: "job-more", "aria-label": `More actions for ${entry.item.company ?? "a company not named"}, ${entry.item.title ?? "role"}`, disabled: busy }} choices={[
        { id: "write", label: "Write resume and letter", run: () => void draftMatches([entry.id]) },
        { id: "later", label: "Save for later", run: () => void saveMatches([entry.id]) },
        { id: "no", label: "Not for me", run: () => void dismissMatches([entry.id]) },
        { id: "posting", label: "Open the posting", run: () => void window.sensei.jobSearch.openPosting(entry.id) },
      ]}>⋯</MenuButton> : undefined };
    const { job } = entry;
    const need = needOf(job, lines, now);
    const opensHere = openId === job.id || need !== null && need !== "posting" || !need && stillWaits(entry, lines, now);
    const step = rounds[job.id];
    const unsent = openId !== job.id && notSentYet(job, now);
    const queued = waiting.has(job.id) && effectiveStatus(job) === "saved";
    const fact = queued ? { text: "Waiting to be written", quiet: true } : group ? rowFact(group.id, job, group.head, lines, rounds, now) : { text: stateWords(job, lines, rounds, now) };
    return {
      id: job.id, title: <>{mark}{job.title ?? "Role not recorded"}{favorites.has(job.id) && <span className="job-star" role="img" aria-label="Favorite"> ★</span>}</>,
      place: jobCompany(job), facts: [placeWords(job), payWords(job.role?.pay)], state: fact.text, quiet: fact.quiet,
      ...(opensHere ? { detail: openId === job.id ? detailOf(entry) : null } : { onOpen: () => step && !isArchived(job) ? onOpenJobView(job.id, "interview", step.round ? step.id : undefined) : onOpenJob(job.id) }),
      actions: <>{unsent && <button className="btn-quiet btn-small" onClick={() => void onUpdateTracker(job.id, unsent, { quiet: true })}>Not sent yet</button>}<JobMenuButton job={job} handlers={handlersFor(job)} /></>,
    };
  }
  const searchLink = onOpenSearch && <button className="btn-link" onClick={onOpenSearch}>{searching ? "Searching…" : "Job search"}</button>;
  const listed = onBoard ? [] : typed ? [{ id: "results", title: "Results", rows: results.slice(0, RESULTS_FIRST).map((entry) => rowOf(entry)) }]
    : groups.map((group) => { const head = groupHead(group.id, group.entries, lines, now); return { id: group.id, title: GROUP_TITLES[group.id], ...head, tone: group.id === "need" ? "needs" as const : group.id === "new" ? "look" as const : group.id === "interviews" ? "soon" as const : undefined,
      // A filter names the jobs the person wants to see, so none of them is folded away.
      first: filtered ? undefined : GROUP_FIRST[group.id], rows: group.entries.map((entry) => rowOf(entry, { id: group.id, head })),
      link: group.id === "new" && !filtered ? searchLink : undefined,
      none: leftOutWords(unfiltered?.get(group.id) ?? 0) ?? (group.id === "new" && !filtered && onOpenSearch ? "Nothing new to decide on." : undefined) }; });

  /** Clicks and keys on a row while selecting, or with Cmd or Ctrl held, pick it instead of opening it. */
  function pickInstead(event: MouseEvent) {
    const row = (event.target as Element).closest<HTMLElement>(".list-open")?.closest<HTMLElement>("[data-row]");
    if (!row || !(selecting || event.metaKey || event.ctrlKey)) return;
    event.preventDefault(); event.stopPropagation();
    toggleSelected(row.dataset.row!, event);
  }
  function openMenu(event: MouseEvent) {
    const id = (event.target as Element).closest<HTMLElement>(".group-row")?.closest<HTMLElement>("[data-row]")?.dataset.row;
    const job = id && jobs.find((candidate) => candidate.id === id);
    if (!job) return;
    event.preventDefault();
    setMenu({ job, x: event.clientX, y: event.clientY });
  }

  // ---- The page ----
  const step = headStep(groups, lines, rounds, now);
  const nothingYet = !jobs.length && !items.length;
  const addFirst = () => FEATURES.candidates ? setAddOpen(true) : onAddJob();
  // One next step on the page: the first job to add, the row being decided, or what waits first.
  // While a row is open the sentence is about it, and about the next one once it is decided.
  const sentenceOf = (entry: Entry | null | undefined) => entry ? entrySentence(entry, lines, now) : null;
  const sentence = nothingYet ? "Add your first job"
    : openEntry ? sentenceOf(stillWaits(openEntry, lines, now) ? openEntry : nextWaiting(groups, openEntry.id, lines, now))
    : step?.sentence ?? null;
  const action = nothingYet ? FEATURES.candidates && addOpen ? undefined : { label: "Add a job", onClick: addFirst }
    : openEntry || !step ? undefined
    : { label: onBoard && step.act === "show" && jobs.some((job) => job.id === step.id) ? "Open the job" : step.label, onClick: () => runStep(step) };
  function runStep(next: NonNullable<typeof step>) {
    const job = jobs.find((candidate) => candidate.id === next.id);
    const round = rounds[next.id];
    if (job && next.act === "open") { if (round) onOpenJobView(job.id, "interview", round.round ? round.id : undefined); else onOpenJob(job.id); return; }
    if (onBoard && job) { onOpenJob(job.id); return; }
    // A match is on the list only, so the list opens for it.
    if (onBoard) setView("list");
    setQuery("");
    openRow(next.id);
  }
  function viewSwitch() {
    return <div className="jobs-view" role="group" aria-label="Show jobs as">{(["list", "board"] as const).map((value) => <button key={value} className="btn-quiet" aria-pressed={view === value} onClick={() => setView(value)}>{value === "list" ? "List" : "Board"}</button>)}</div>;
  }
  const choices: MenuChoice[] = [
    ...SORTS.map((value) => ({ id: `sort-${value}`, label: SORT_LABELS[value], current: sort === value, run: () => setSort(value) })),
    // Under New in the list; here while the list doesn't show that heading.
    ...(onOpenSearch && (onBoard || filtered || typed) ? [{ id: "search", label: searching ? "Searching…" : "Job search", run: onOpenSearch }] : []),
    { id: "select", label: selecting ? "Done selecting" : "Select jobs", run: () => selecting ? exitSelect() : setSelecting(true) },
    ...(stale.length > 0 && onArchiveQuiet ? [{ id: "quiet", label: `Archive ${stale.length} with no reply for ${STALE_DAYS}+ days`, run: onArchiveQuiet }] : []),
    ...(stale.length > 0 && onArchiveQuiet === undefined ? [{ id: "quiet", label: `Mark ${stale.length} with no reply for ${STALE_DAYS}+ days as rejected`, run: () => void closeStale() }] : []),
    { id: "csv", label: "Export these jobs to CSV", disabled: !listedJobs.length, run: () => void window.sensei.jobs.exportCsv(jobsToCsv(listedJobs, CSV_COLUMNS)).then((path) => setNote(path ? `Saved ${plural(listedJobs.length, "job")} to ${path.split(/[\\/]/).pop()}` : ""), () => setNote("Export failed.")) },
    { id: "health", label: "Data health", run: () => setHealthOpen(true) },
  ];
  const showing = (Object.keys(ONLY_LABELS) as Only[]).filter((value) => FEATURES.interviews || value !== "reached");
  const clear = () => { setQuery(""); setFacets(NO_FACETS); setOnly("all"); };
  const chips = facetChips(facets);
  const savedViews = <SavedViews views={views} current={{ tab: only, query, facets, group: "none", sort }} onChange={(next) => { setViews(next); storeJobViews(next); }}
    onApply={(saved) => { setQuery(saved.query); setFacets(saved.facets); setOnly((showing as string[]).includes(saved.tab) ? saved.tab as Only : "all"); if ((SORTS as readonly string[]).includes(saved.sort)) setSort(saved.sort as JobsSort); const group = groupForStatus(saved.tab); if (group) { setWhole((current) => ({ ...current, [group]: true })); setGoto(group); } }} />;
  const tools = !nothingYet && <div className="jobs-tools">
    <JobFilters jobs={jobs} query={query} onQuery={setQuery} facets={facets} onChange={setFacets} only={{ value: only, choices: showing.map((value) => ({ value, label: ONLY_LABELS[value] })), onChange: (value) => setOnly(value as Only) }}>{savedViews}</JobFilters>
    {viewSwitch()}
    <MenuButton className="jobs-menu" listClassName="is-right" label="More for these jobs" buttonProps={{ className: "btn-quiet is-icon", "aria-label": "More for these jobs" }} choices={choices}>⋯</MenuButton>
  </div>;
  const filtersOn = (typed || filtered) && <div className="filter-chips" aria-label="Filters on">
    {typed && <button className="filter-chip" onClick={() => setQuery("")} aria-label={`Remove filter: ${typed}`}>“{typed}”<span aria-hidden="true"> ✕</span></button>}
    {only !== "all" && <button className="filter-chip" onClick={() => setOnly("all")} aria-label={`Remove filter: ${ONLY_LABELS[only]}`}>{ONLY_LABELS[only]}<span aria-hidden="true"> ✕</span></button>}
    {chips.map((chip) => <button key={chip.key} className="filter-chip" onClick={() => setFacets(chip.without)} aria-label={`Remove filter: ${chip.label}`}>{chip.label}<span aria-hidden="true"> ✕</span></button>)}
    <button className="btn-link" onClick={clear}>Show all jobs</button>
  </div>;
  return <div ref={root} className="jobs-page" onClickCapture={onBoard ? undefined : pickInstead} onContextMenu={onBoard ? undefined : openMenu}
    onKeyDown={(event) => { if (event.key !== "Escape" || !openId || event.defaultPrevented || (event.target as Element).closest("textarea, input, [role=menu]")) return; event.preventDefault(); foldRow(); }}>
    <div className="jobs-head">
      <NextStep headline sentence={sentence} action={action}>
        {nothingYet && onOpenSearch && <button className="btn-link" onClick={onOpenSearch}>{searching ? "Searching…" : "Search for jobs"}</button>}
      </NextStep>
      {tools}
    </div>
    {setup}
    <JobQueueBox open={FEATURES.candidates && addOpen} focus={FEATURES.candidates && addOpen} onClose={() => setAddOpen(false)} queue={queue} jobs={jobs} agyReady={agyReady} onOpenAgy={onOpenAgy} onSave={onSaveQueue} onQueueJob={onQueueJob} onOpenJob={onOpenJob} />
    {filtersOn}
    {facets.company && <CompanyStrip jobs={jobs} company={facets.company} onOpenJob={(jobId, jobView) => jobView ? onOpenJobView(jobId, jobView) : onOpenJob(jobId)} onClear={() => setFacets({ ...facets, company: null })} />}
    {note && <p className="muted" role="status">{note}</p>}
    {problem && <Problem>{problem}</Problem>}
    {selecting && <div className="select-bar" role="toolbar" aria-label="Selected jobs">
      <strong aria-live="polite">{selected.size ? `${plural(selected.size, "job")} selected` : "Click jobs to select them"}</strong>
      <button className="btn-link" onClick={() => setSelected(new Set(order))}>Select all {order.length}</button>
      {items.length > 0 && !onBoard && <button className="btn-link" onClick={() => setSelected(new Set(items.map((item) => item.id)))}>Select the {items.length} found</button>}
      {selected.size > 0 && <button className="btn-link" onClick={() => setSelected(new Set())}>Clear</button>}
      <button className="btn-link" onClick={exitSelect}>Done</button>
      <span className="select-bar-actions">
        {chosenMatches.length > 0 && <>
          <button className="btn-quiet" disabled={busy || Boolean(searching)} title="One Agy call for up to 10 of them" onClick={() => void rateMatches(chosenMatches)}>Rate with Agy{chosenMatches.length > 10 ? " (first 10)" : ""}</button>
          <button className="btn-quiet" disabled={busy} onClick={() => void draftMatches(chosenMatches)}>Write resumes and letters</button>
          <button className="btn-quiet" disabled={busy} onClick={() => void saveMatches(chosenMatches)}>Save for later</button>
          <button className="btn-quiet" disabled={busy} onClick={() => void dismissMatches(chosenMatches)}>Not for me</button>
        </>}
        {putAway.length > 0 && <button className="btn-quiet" disabled={busy} onClick={() => void unarchiveSelected()}>Unarchive</button>}
        {(chosenJobs.length > 0 || !chosenMatches.length) && <><span className="muted">Mark as</span>{TRACKER_STATUSES.map((status) => <button key={status} className="btn-quiet" disabled={!chosenJobs.length || busy} onClick={() => void setSelectedStatus(status)}>{TRACKER_LABELS[status]}</button>)}</>}
      </span>
    </div>}
    {healthOpen && <DataHealthPanel jobs={jobs} onOpenJob={onOpenJob} onClose={() => setHealthOpen(false)} />}
    {menu && <JobMenu job={menu.job} at={menu} handlers={handlersFor(menu.job)} onClose={() => { const id = menu.job.id; setMenu(null); rowElement(id)?.querySelector<HTMLElement>(".list-open")?.focus({ preventScroll: true }); }} />}
    {nothingYet ? null
      : typed && !results.length ? <EmptyLine >{filtered ? `No job matches “${typed}” with these filters.` : `No job matches “${typed}”.`}</EmptyLine>
      : filtered && !kept.length ? <EmptyLine>No jobs match these filters.</EmptyLine>
      : onBoard ? <JobsBoard jobs={boardJobs} leftOut={(status) => filtered ? leftOutWords(jobs.filter((job) => !isArchived(job) && statusGroupOf(job) === status).length) : null} handlersFor={handlersFor} selecting={selecting} selected={selected} onSelect={toggleSelected} onMove={(job, status) => void update(job.id, { status: statusOfGroup(status) })} />
      : <GroupedList label="Jobs" columns="jobs" storeKey={LIST_KEY} groups={listed} openId={openId} onOpenRow={(id) => id === null ? foldRow() : openRow(id)} />}
    {typed && results.length > RESULTS_FIRST && <p className="muted">The first {RESULTS_FIRST} of {results.length}. Type more to find the one you want.</p>}
  </div>;
}

/** For a group or a column the filters leave empty; null when it has nothing without them either. */
const leftOutWords = (count: number): string | null => count ? `${count} not shown because of the filters.` : null;

/** The next round of every job in an interview process, by the same rule as the job's own page. */
function useNextRounds(jobs: JobFolderSummary[]): Record<string, NextRound> {
  const [overviews, setOverviews] = useUiState<Record<string, InterviewOverview | null>>("interviews:overviews", {});
  const current = useMemo(() => FEATURES.interviews ? activeInterviews(jobs) : [], [jobs]);
  useEffect(() => {
    if (!current.length) return;
    let cancelled = false;
    void Promise.all(current.map(async (job) => [job.id, await window.sensei.interviews.getOverview(job.id).catch(() => null)] as const))
      .then((entries) => { if (!cancelled) setOverviews((before) => ({ ...before, ...Object.fromEntries(entries) })); });
    return () => { cancelled = true; };
  }, [current]);
  return useMemo(() => Object.fromEntries(current.map((job): [string, InterviewStep | null] => {
    const steps = interviewSteps(overviews[job.id] ?? null, job.tracker?.interviews ?? [], interviewsOpen(job), isArchived(job));
    return [job.id, steps.find((step) => step.state === "now") ?? steps.at(-1) ?? null];
  })), [current, overviews]);
}
