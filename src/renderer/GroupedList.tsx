// A list in groups (U229): the group's name in a line over its rows, one line per row; a row can open in place. What is
// the same for a whole group is said once in its heading, and the heading names the last column where that needs a name. A group is as loud as what it wants from the person. The list holds the
// person's place: when rows above open, close or leave, the row they are on stays where it was on the screen, and when
// that row itself leaves, the focus goes to the one after it. A row that leads nowhere is text, not a button.
import { useLayoutEffect, useRef, type ReactNode, type RefObject } from "react";
import { rowAfter } from "./grouped-list";
import { StageMark } from "./StageMark";
import type { GroupId } from "./jobs-list";
import { useUiState } from "./ui-state";

export type ListRow = {
  id: string;
  title: ReactNode;
  /** The second and the last column. */
  place?: ReactNode;
  state?: ReactNode;
  /** What the state is, for a screen reader, where only the heading shows it: "Applied" before a date. */
  said?: string;
  /** The state is a plain fact among rows that ask for something. */
  quiet?: boolean;
  /** How well it fits, before the state. */
  badge?: ReactNode;
  /** The stage of a job where no heading says it, as in search results. */
  stage?: GroupId;
  /** The state is something to check. */
  alert?: boolean;
  /** Columns between them, in a list with `columns`; an unknown fact is an empty cell. */
  facts?: ReactNode[];
  /** One line under the title, only when the app has the fact it states. */
  more?: ReactNode;
  /** Opens a page. Without it and without `detail` the row is plain text. */
  onOpen?: () => void;
  /** Opens in place, under the row; `openId` says which row is open. */
  detail?: ReactNode;
  /** Buttons at the end of the row, such as its menu. */
  actions?: ReactNode;
};
export type ListGroup = {
  id: string;
  title: string;
  rows: ListRow[];
  /** "needs": a decision waits. "look": worth a look, such as unread recordings. Without it, a record. */
  tone?: "needs" | "look";
  /** A group of jobs at one stage: its heading has that stage's color and icon. */
  stage?: GroupId;
  /** Said once for all rows, beside the name. */
  note?: string;
  /** What the last column holds. */
  label?: string;
  /** A link at the end of the heading, such as the page these rows come from. */
  link?: ReactNode;
  /** How many rows show until the person asks for the rest: 0 for a group people rarely open. */
  first?: number;
  /** Said when no row is shown though the group has some, such as rows a filter leaves out. Without it an empty group is left out. */
  none?: string;
};

export function GroupedList({ label, groups, storeKey, columns, openId = null, onOpenRow }: {
  label: string;
  groups: ListGroup[];
  /** Remembers which groups are shown whole, while the app runs. */
  storeKey: string;
  /** A list whose rows have `facts`: its column widths are in parts.css. */
  columns?: "jobs" | "recordings";
  openId?: string | null;
  onOpenRow?: (id: string | null) => void;
}) {
  const root = useRef<HTMLDivElement>(null);
  const [opened, setOpened] = useUiState<Record<string, boolean>>(`list:${storeKey}`, {});
  const rowsOf = (group: ListGroup) => opened[group.id] || group.first === undefined ? group.rows : group.rows.slice(0, group.first);
  const shown = groups.flatMap((group) => rowsOf(group).map((row) => row.id));
  useHeldPlace(root, shown);
  function toggle(id: string, whole: boolean, button: HTMLElement) {
    setOpened({ ...opened, [id]: !whole });
    // Folded from far down, the group comes back into sight with its heading.
    if (whole) requestAnimationFrame(() => button.closest("section")?.scrollIntoView({ block: "nearest" }));
  }
  return <div className="grouped-list" ref={root} role="group" aria-label={label} data-columns={columns}><div className="list-groups">
    {groups.filter((group) => group.rows.length > 0 || group.none).map((group) => {
      const rows = rowsOf(group);
      const whole = Boolean(opened[group.id]);
      return <section key={group.id} className={`list-group${group.tone ? ` is-${group.tone}` : ""}${group.stage ? ` has-stage stage-${group.stage}` : ""}`} aria-label={group.title}>
        <div className="list-head">
          <div><h2>{group.stage && <StageMark stage={group.stage} />}{group.title}</h2>
            {group.note && <p title={group.note}>{group.note}</p>}
            {group.first !== undefined && group.rows.length > group.first && <button type="button" className="btn-link list-more" aria-expanded={whole} aria-label={`${moreWords(group, whole)}, ${group.title}`} onClick={(event) => toggle(group.id, whole, event.currentTarget)}>{moreWords(group, whole)}</button>}
            {group.link}</div>
          {group.label && rows.length > 0 && <span className="list-label">{group.label}</span>}
        </div>
        <div>
          {!group.rows.length && <p className="list-none">{group.none}</p>}
          {rows.length > 0 && <ul>{rows.map((row) => <Row key={row.id} row={row} open={openId === row.id} onToggle={() => onOpenRow?.(openId === row.id ? null : row.id)} />)}</ul>}
        </div>
      </section>;
    })}
  </div></div>;
}

const moreWords = (group: ListGroup, whole: boolean) => whole ? group.first ? "Show fewer" : "Hide" : `Show ${group.first ? "all " : ""}${group.rows.length}`;
/** The whole text of a cell that may be cut short. */
const tip = (text: ReactNode) => typeof text === "string" && text ? text : undefined;

function Row({ row, open, onToggle }: { row: ListRow; open: boolean; onToggle: () => void }) {
  const words = <><span className="list-title" title={tip(row.title)}>{row.title}{row.more && <small>{row.more}</small>}</span><span className="list-place" title={tip(row.place)}>{row.place}</span>{row.facts?.map((fact, at) => <span key={at} className="list-fact" title={tip(fact)}>{fact}</span>)}<span className={`list-state${row.quiet ? " is-quiet" : ""}${row.alert ? " is-alert" : ""}`} title={tip(row.state)}>{row.badge}{row.said && row.state && <span className="sr-only">{row.said} </span>}{row.stage ? <span className={`list-stage stage-${row.stage}`}><StageMark stage={row.stage} />{row.state}</span> : row.state}</span></>;
  return <li data-row={row.id} className={[open && "is-open", row.detail !== undefined && "can-open"].filter(Boolean).join(" ") || undefined}>
    <div className="group-row">
      {row.detail !== undefined ? <button type="button" className="list-open" aria-expanded={open} onClick={onToggle}>{words}</button>
        : row.onOpen ? <button type="button" className="list-open" onClick={row.onOpen}>{words}</button>
        : <div className="list-open">{words}</div>}
      {row.actions}
    </div>
    {open && row.detail !== undefined && <div className="list-detail">{row.detail}</div>}
  </li>;
}

type Place = { ids: string[]; id: string; top: number; focused: boolean };
const rowOf = (root: HTMLElement, id: string) => root.querySelector<HTMLElement>(`[data-row="${CSS.escape(id)}"]`);

/** Keeps the row with the focus, else the first one in sight, where it was on the screen across every change of the list. */
function useHeldPlace(root: RefObject<HTMLDivElement | null>, ids: string[]): void {
  const last = useRef<Place | null>(null);
  // Read before the browser is given the new rows: where the person is now.
  const list = root.current;
  if (list) last.current = placeIn(list, last.current);
  useLayoutEffect(() => {
    const list = root.current;
    const held = last.current;
    if (!list || !held) return;
    const id = rowAfter(held.ids, ids, held.id);
    const row = id && rowOf(list, id);
    if (!row) return;
    const scroller = list.closest<HTMLElement>(".viewer-panel");
    if (scroller && scroller.scrollTop > 0) scroller.scrollTop += row.getBoundingClientRect().top - held.top;
    if (held.focused && !list.contains(document.activeElement)) row.querySelector<HTMLElement>(".list-open")?.focus({ preventScroll: true });
  });
}

function placeIn(list: HTMLElement, before: Place | null): Place | null {
  const rows = [...list.querySelectorAll<HTMLElement>("[data-row]")];
  const focused = (document.activeElement as HTMLElement | null)?.closest<HTMLElement>("[data-row]");
  const top = list.closest(".viewer-panel")?.getBoundingClientRect().top ?? 0;
  const row = focused && list.contains(focused) ? focused : rows.find((candidate) => candidate.getBoundingClientRect().top >= top) ?? null;
  if (!row) return before;
  return { ids: rows.map((candidate) => candidate.dataset.row!), id: row.dataset.row!, top: row.getBoundingClientRect().top, focused: row === focused };
}
