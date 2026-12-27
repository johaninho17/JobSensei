// The board (#518, #586): a column per status. Dragging a card and its menu set the status the same way. The rules are
// in jobs-list.ts; JobsHome.tsx decides which jobs are on it.
import { useEffect, useRef, useState, type CSSProperties, type DragEvent } from "react";
import type { JobFolderSummary } from "../shared/schemas";
import { statusGroupLabel, statusGroupOf, type StatusGroup } from "../shared/tracker";
import { FitBadge, jobCompany, plural } from "./app-shared";
import { BOARD_COLUMNS, END_GROUPS, canMoveTo, cardFact, groupForStatus } from "./jobs-list";
import { StageMark } from "./StageMark";
import { JobMenu, JobMenuButton, type JobMenuHandlers } from "./JobMenu";

export const BOARD_FIRST = 12;

export function JobsBoard({ jobs, leftOut, handlersFor, selecting, selected, onSelect, onMove }: {
  jobs: JobFolderSummary[];
  /** What a column says when a filter leaves out every job it has; null when it has none. */
  leftOut: (status: StatusGroup) => string | null;
  handlersFor: (job: JobFolderSummary) => JobMenuHandlers;
  selecting: boolean;
  selected: Set<string>;
  onSelect: (jobId: string, event: { shiftKey?: boolean }) => void;
  onMove: (job: JobFolderSummary, status: StatusGroup) => void;
}) {
  const [opened, setOpened] = useState<Set<string>>(new Set());
  const root = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState<{ id: string; from: StatusGroup } | null>(null);
  const [dropOn, setDropOn] = useState<StatusGroup | null>(null);
  // The card moved last: it leads its new column, so it never vanishes under "Show N more".
  const [moved, setMoved] = useState<{ id: string; from: StatusGroup } | null>(null);
  const moveFocus = useRef<"menu" | "landed" | null>(null);
  const move = (job: JobFolderSummary, status: StatusGroup, by: "drag" | "menu") => {
    setMoved({ id: job.id, from: statusGroupOf(job) });
    moveFocus.current = by === "menu" ? "menu" : null;
    onMove(job, status);
  };
  // Focus follows a card moved from its menu, and comes back to the card after Undo, whose toast takes the focus with it.
  useEffect(() => {
    const job = moved && jobs.find((candidate) => candidate.id === moved.id);
    if (!moved) return;
    const more = root.current?.querySelector<HTMLElement>(`[data-job-id="${CSS.escape(moved.id)}"] .job-more`);
    if (!job || statusGroupOf(job) !== moved.from) {
      // A card that left the board (Rejected) leaves the focus on the column it was in.
      if (moveFocus.current === "menu") (more ?? root.current?.querySelector<HTMLElement>(`[data-group="${moved.from}"] h2`))?.focus();
      moveFocus.current = "landed";
    } else if (moveFocus.current === "landed") {
      if (document.activeElement === document.body) more?.focus({ preventScroll: true });
      moveFocus.current = null;
      setMoved(null);
    }
  }, [jobs]);
  // A card whose status changed mid-drag (from a file, say) is no longer the one picked up: the drag is over.
  const dragJob = dragging ? jobs.find((job) => job.id === dragging.id && statusGroupOf(job) === dragging.from) ?? null : null;
  const endDrag = () => { setDragging(null); setDropOn(null); };
  useEffect(() => { if (dragging && !dragJob) endDrag(); }, [jobs]);
  const dropTarget = (event: DragEvent): StatusGroup | null => {
    const status = (event.target as Element).closest?.("[data-group]")?.getAttribute("data-group") as StatusGroup | null | undefined;
    return dragJob && status && canMoveTo(dragJob, status) ? status : null;
  };
  return <div ref={root} className={`jobs-board${dragJob ? " is-dragging" : ""}`}
    onDragOver={(event) => { const status = dropTarget(event); if (status) { event.preventDefault(); event.dataTransfer.dropEffect = "move"; } if (status !== dropOn) setDropOn(status); }}
    onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDropOn(null); }}
    onDrop={(event) => { const status = dropTarget(event); if (!status || !dragJob) return; event.preventDefault(); endDrag(); move(dragJob, status, "drag"); }}>
    <div className="jobs-board-columns" style={{ "--columns": BOARD_COLUMNS.length } as CSSProperties}>{BOARD_COLUMNS.map((status) => {
      const inColumn = jobs.filter((job) => statusGroupOf(job) === status);
      const lead = moved && moved.from !== status ? inColumn.find((job) => job.id === moved.id) : undefined;
      const column = lead ? [lead, ...inColumn.filter((job) => job !== lead)] : inColumn;
      const open = opened.has(status);
      const drop = !dragJob || statusGroupOf(dragJob) === status ? "" : canMoveTo(dragJob, status) ? " can-drop" : " no-drop";
      return <section key={status} data-group={status} className={`jobs-board-column stage-${groupForStatus(status) ?? "saved"}${column.length ? "" : " is-empty"}${drop}${dropOn === status ? " is-over" : ""}`} aria-label={`${statusGroupLabel(status)}, ${plural(column.length, "job")}`}>
        <h2 className="jobs-board-head" tabIndex={-1}><StageMark stage={groupForStatus(status) ?? "saved"} />{statusGroupLabel(status)}</h2>
        {!column.length && leftOut(status) && <p className="list-none">{leftOut(status)}</p>}
        {column.length > 0 && <ul className="jobs-board-cards">{(open ? column : column.slice(0, BOARD_FIRST)).map((job) => <JobCard key={job.id} job={job} handlers={{ ...handlersFor(job), onSetStatus: (next) => move(job, next, "menu") }} selecting={selecting} selected={selected.has(job.id)} dragged={dragJob === job} onSelect={(event) => onSelect(job.id, event)} onDrag={() => setDragging({ id: job.id, from: status })} onDragEnd={endDrag} />)}</ul>}
        {column.length > BOARD_FIRST && <button className="btn-link jobs-board-more" aria-expanded={open} onClick={() => setOpened((current) => { const next = new Set(current); if (!next.delete(status)) next.add(status); return next; })}>{open ? "Show fewer" : `Show ${column.length - BOARD_FIRST} more`}</button>}
      </section>;
    })}</div>
    {dragJob && <div className="jobs-board-ends">{END_GROUPS.filter((status) => canMoveTo(dragJob, status)).map((status) => <div key={status} data-group={status} className={dropOn === status ? "is-over" : undefined}>{statusGroupLabel(status)}</div>)}</div>}
  </div>;
}

/** A card: the title at full width, the company, and one fact. Two tab stops: the title and the menu. */
function JobCard({ job, handlers, selecting, selected, dragged, onSelect, onDrag, onDragEnd }: { job: JobFolderSummary; handlers: JobMenuHandlers; selecting: boolean; selected: boolean; dragged: boolean; onSelect: (event: { shiftKey?: boolean }) => void; onDrag: () => void; onDragEnd: () => void }) {
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const titleRef = useRef<HTMLButtonElement>(null);
  const name = jobCompany(job);
  const title = job.title ?? "Role not recorded";
  const fact = cardFact(job);
  // The title button has no handler of its own: its click, by mouse or key, is the card's. In select mode, or with
  // Cmd/Ctrl, a click selects.
  return <li className={`job-card${selected ? " is-selected" : ""}${dragged ? " is-dragged" : ""}`} data-job-id={job.id} draggable={!selecting}
    onClick={(event) => { if (selecting || event.metaKey || event.ctrlKey) onSelect(event); else handlers.onOpen(); }}
    onContextMenu={(event) => { event.preventDefault(); event.stopPropagation(); setMenu({ x: event.clientX, y: event.clientY }); }}
    // Chromium cancels a drag when the page changes inside "dragstart", so the columns light up just after it. The data
    // has the app's own type: a card dropped on a text field types nothing.
    onDragStart={(event) => { event.dataTransfer.effectAllowed = "move"; event.dataTransfer.setData("application/x-sensei-job", job.id); window.setTimeout(onDrag); }}
    onDragEnd={onDragEnd}>
    <div className="job-card-title">
      {selecting && <input type="checkbox" className="job-select" checked={selected} aria-label={`Select ${name}, ${title}`} onClick={(event) => event.stopPropagation()} onChange={(event) => onSelect({ shiftKey: (event.nativeEvent as globalThis.MouseEvent).shiftKey })} />}
      <h3><button ref={titleRef} title={title} aria-label={`${title}, ${name}`}><span>{title}</span></button></h3>
    </div>
    <p>{name}</p>
    <div className="job-card-fact">
      <span className="job-card-fact-text">{fact && ("rating" in fact ? <FitBadge rating={fact.rating} gate={fact.gate} /> : fact.title ? <span title={fact.title}><span aria-hidden="true">{fact.text}</span><span className="sr-only">{fact.title}</span></span> : <span>{fact.text}</span>)}</span>
      {handlers.favorite && <span className="job-star" role="img" aria-label="Favorite">★</span>}
      <JobMenuButton job={job} handlers={handlers} />
    </div>
    {menu && <JobMenu job={job} at={menu} handlers={handlers} onClose={() => { setMenu(null); titleRef.current?.focus({ preventScroll: true }); }} />}
  </li>;
}
