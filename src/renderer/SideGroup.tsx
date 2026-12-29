// A page of the sidebar with its parts listed under it (U79, #817). The arrow folds the list; the choice is remembered on
// this computer. Until there is one, Jobs, Interviews and Profile are open, the others while their page is open.
import { useState, type ReactNode } from "react";
import { readSaved, writeSaved } from "./ui-state";

export type SidePart = { id: string; label: string; current: boolean; onOpen: () => void };

const OPEN_AT_FIRST = ["jobs", "interviews", "profile"];
export const sideGroupOpen = (id: string, saved: string | null, onPage: boolean): boolean => saved === "open" || saved === "closed" ? saved === "open" : OPEN_AT_FIRST.includes(id) || onPage;

export function SideGroup({ id, name, current, onOpen, parts, children }: {
  id: "jobs" | "search" | "interviews" | "profile" | "agy";
  /** What the arrow shows and hides, in words: "job views". */
  name: string;
  /** The page itself is open. */
  current: boolean;
  onOpen: () => void;
  parts: SidePart[];
  /** The page's own line: icon, name and count. */
  children: ReactNode;
}) {
  const [saved, setSaved] = useState(() => readSaved(`sensei-side-${id}`));
  const open = sideGroupOpen(id, saved, current || parts.some((part) => part.current));
  const toggle = () => { const next = open ? "closed" : "open"; setSaved(next); writeSaved(`sensei-side-${id}`, next); };
  if (!parts.length) return <li><button aria-current={current ? "page" : undefined} onClick={onOpen}>{children}</button></li>;
  return <li className="side-has-sub">
    <button aria-current={current ? "page" : undefined} onClick={onOpen}>{children}</button>
    <button className="side-sub-toggle" aria-label={`${open ? "Hide" : "Show"} ${name}`} aria-expanded={open} aria-controls={`side-${id}-views`} onClick={toggle}><span aria-hidden="true">{open ? "▾" : "▸"}</span></button>
    {open && <ul id={`side-${id}-views`} className="side-sub">{parts.map((part) => <li key={part.id}><button aria-current={part.current ? "page" : undefined} onClick={part.onOpen}><span className="side-label">{part.label}</span></button></li>)}</ul>}
  </li>;
}
