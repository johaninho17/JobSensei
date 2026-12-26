// What can be done with a job without opening it: the menu behind its ⋯ and behind a right-click, on the list and the board.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { JobFolderSummary } from "../shared/schemas";
import { statusGroupLabel, statusGroupOf, type StatusGroup } from "../shared/tracker";
import { jobCompany } from "./app-shared";
import { statusChoices } from "./jobs-list";
import { useDismiss } from "./menu-dismiss";

export type JobMenuHandlers = { onOpen: () => void; onOpenEvaluation: () => void; onOpenInterview: (() => void) | null; onMoveToTrash: () => void; onSetStatus: (status: StatusGroup) => void; onArchive: (archive: boolean) => void; favorite: boolean; onToggleFavorite: () => void };

/** The job actions menu, shared by the ⋯ button and right-click. It opens on the current status; arrow
 * keys move, Escape and Tab close (the ARIA menu pattern). It is also the way to move a card without dragging, by click or
 * by key, which WCAG 2.2 asks for (2.5.7 Dragging Movements). */
export function JobMenu({ job, at, handlers, onClose }: { job: JobFolderSummary; at: { x: number; y: number }; handlers: JobMenuHandlers; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useDismiss(ref, true, onClose);
  useEffect(() => {
    (ref.current?.querySelector<HTMLButtonElement>('[aria-checked="true"]') ?? ref.current?.querySelector<HTMLButtonElement>("button"))?.focus();
    window.addEventListener("blur", onClose);
    return () => window.removeEventListener("blur", onClose);
  }, []);
  const run = (action: () => void) => { onClose(); action(); };
  // Keep the whole menu on screen: measure it, then shift it up if it would run past the bottom.
  const [menuHeight, setMenuHeight] = useState(460);
  useLayoutEffect(() => { if (ref.current) setMenuHeight(ref.current.offsetHeight); }, []);
  return createPortal(<div ref={ref} role="menu" aria-label={`Actions for ${jobCompany(job)}`} className="tree-context-menu job-card-menu menu" style={{ left: Math.max(8, Math.min(at.x, window.innerWidth - 240)), top: Math.max(8, Math.min(at.y, window.innerHeight - menuHeight - 8)), maxHeight: window.innerHeight - 16, overflowY: "auto" }}
    onClick={(event) => event.stopPropagation()}
    onKeyDown={(event) => {
      if (event.key === "Escape" || event.key === "Tab") { event.preventDefault(); onClose(); return; }
      if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
      event.preventDefault();
      const items = [...(ref.current?.querySelectorAll<HTMLButtonElement>("button") ?? [])];
      const index = items.indexOf(document.activeElement as HTMLButtonElement);
      items[(index + (event.key === "ArrowDown" ? 1 : items.length - 1)) % items.length]?.focus();
    }}>
    <p className="menu-label" id={`job-menu-status-${job.id}`}>Status</p>
    <div role="group" aria-labelledby={`job-menu-status-${job.id}`} className="job-menu-status">{statusChoices(job).map((status) => { const current = statusGroupOf(job) === status; return <button key={status} role="menuitemradio" aria-checked={current} className="menu-item" onClick={() => run(() => { if (!current) handlers.onSetStatus(status); })}><span aria-hidden="true">{current ? "✓" : ""}</span>{statusGroupLabel(status)}</button>; })}</div>
    <hr />
    <button role="menuitem" className="menu-item" onClick={() => run(handlers.onOpen)}>Open job</button>
    <button role="menuitem" className="menu-item" onClick={() => run(handlers.onOpenEvaluation)}>Open evaluation</button>
    {handlers.onOpenInterview && <button role="menuitem" className="menu-item" onClick={() => run(handlers.onOpenInterview!)}>Open interview prep</button>}
    <button role="menuitem" className="menu-item" onClick={() => run(handlers.onToggleFavorite)}>{handlers.favorite ? "Remove from favorites" : "Add to favorites"}</button>
    <button role="menuitem" className="menu-item" onClick={() => run(() => void window.sensei.app.copyText(job.relativePath))}>Copy folder path</button>
    <button role="menuitem" className="menu-item" onClick={() => run(() => void window.sensei.files.reveal(job.relativePath))}>Show in file manager</button>
    <button role="menuitem" className="menu-item" onClick={() => run(() => handlers.onArchive(!job.tracker?.archivedAt))}>{job.tracker?.archivedAt ? "Unarchive" : "Archive"}</button>
    <button role="menuitem" className="menu-item is-danger" onClick={() => run(handlers.onMoveToTrash)}>Move job to Trash</button>
  </div>, document.body);
}

export function JobMenuButton({ job, handlers }: { job: JobFolderSummary; handlers: JobMenuHandlers }) {
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  return <>
    <button ref={buttonRef} className="job-more" aria-haspopup="menu" aria-expanded={Boolean(at)} aria-label={`More actions for ${jobCompany(job)}, ${job.title ?? "role"}`} title="More actions"
      onClick={(event) => { event.stopPropagation(); const rect = event.currentTarget.getBoundingClientRect(); setAt(at ? null : { x: rect.right - 220, y: rect.bottom + 4 }); }}
      onKeyDown={(event) => event.stopPropagation()}><span aria-hidden="true">⋯</span></button>
    {at && <JobMenu job={job} at={at} handlers={handlers} onClose={() => { setAt(null); buttonRef.current?.focus(); }} />}
  </>;
}
