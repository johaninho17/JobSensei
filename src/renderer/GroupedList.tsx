// A list in groups (U229): the group's name in the margin, one line per row with room for one line more; a row can open
// in place. A group is as loud as what it wants from the person. The list holds the
// person's place: when rows above open, close or leave, the row they are on stays where it was on the screen, and when
// that row itself leaves, the focus goes to the one after it. A row that leads nowhere is text, not a button.
import { useLayoutEffect, useRef, type ReactNode, type RefObject } from "react";
import { rowAfter } from "./grouped-list";
import { useUiState } from "./ui-state";

export type ListRow = {
  id: string;
  title: ReactNode;
  /** The second and third column. */
  place?: ReactNode;
  state?: ReactNode;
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
  /** "needs": a decision waits. "look": worth a look, such as new jobs. "soon": something dated. Without it, a record. */
  tone?: "needs" | "look" | "soon";
  /** How many rows show until the person asks for the rest: 0 for a group people rarely open. */
  first?: number;
  /** Said when no row is shown though the group has some, such as rows a filter leaves out. Without it an empty group is left out. */
  none?: string;
};

export function GroupedList({ label, groups, storeKey, openId = null, onOpenRow }: {
  label: string;
  groups: ListGroup[];
  /** Remembers which groups are shown whole, while the app runs. */
  storeKey: string;
  openId?: string | null;
  onOpenRow?: (id: string | null) => void;
}) {
  const root = useRef<HTMLDivElement>(null);
  const [opened, setOpened] = useUiState<Record<string, boolean>>(`list:${storeKey}`, {});
  const rowsOf = (group: ListGroup) => opened[group.id] || group.first === undefined ? group.rows : group.rows.slice(0, group.first);
  const shown = groups.flatMap((group) => rowsOf(group).map((row) => row.id));
  useHeldPlace(root, shown);
  return <div className="grouped-list" ref={root} role="group" aria-label={label}>
    {groups.filter((group) => group.rows.length > 0 || group.none).map((group) => {
      const rows = rowsOf(group);
      const whole = Boolean(opened[group.id]);
      return <section key={group.id} className={`list-group${group.tone ? ` is-${group.tone}` : ""}`} aria-label={group.title}>
        <h2>{group.title}</h2>
        <div>
          {!group.rows.length && <p className="list-none">{group.none}</p>}
          {rows.length > 0 && <ul>{rows.map((row) => <Row key={row.id} row={row} open={openId === row.id} onToggle={() => onOpenRow?.(openId === row.id ? null : row.id)} />)}</ul>}
          {group.first !== undefined && group.rows.length > group.first && <button type="button" className="btn-link list-more" aria-expanded={whole} onClick={() => setOpened({ ...opened, [group.id]: !whole })}>{group.first ? whole ? "Show fewer" : `Show all ${group.rows.length}` : whole ? `Hide ${group.title.toLowerCase()}` : `Show ${group.title.toLowerCase()} (${group.rows.length})`}</button>}
        </div>
      </section>;
    })}
  </div>;
}

function Row({ row, open, onToggle }: { row: ListRow; open: boolean; onToggle: () => void }) {
  const words = <><span className="list-title">{row.title}{row.more && <small>{row.more}</small>}</span><span className="list-place">{row.place}</span><span className="list-state">{row.state}</span></>;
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
