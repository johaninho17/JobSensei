// Page templates (#551, ledger U202): every page is built from these, so a fix in one place reaches every page.
// Styles live in layout.css between "templates start" and "templates end"; values come from tokens.css.
// The approved mocks are dev-notes/mocks/ui-directions-2026-12-17.html (private): A list, B board, C detail page,
// E side panel, F–M the other pages on the same pieces.
import { useRef, useState, type ReactNode } from "react";
import { InfoTip } from "./BentoPrimitives";
import { useDismiss } from "./menu-dismiss";

/** `group` puts related views into one segment with a menu, named after the open one (#239, U113): a row keeps to
 * about four segments. */
export type ViewOption<T extends string> = { id: T; label: string; count?: number | null; group?: string };

/** Segmented view switch in a page header (Active · Interviewing · Archived). Counts are muted, never the only label. */
export function ViewSwitch<T extends string>({ label, views, value, onChange }: {
  label: string;
  views: ViewOption<T>[];
  value: T;
  onChange: (id: T) => void;
}) {
  const count = (view: ViewOption<T>) => view.count !== undefined && view.count !== null && <span className="tabular">{view.count}</span>;
  return <div className="view-switch" role="group" aria-label={label}>
    {views.map((view, index) => {
      if (!view.group) return <button key={view.id} type="button" aria-pressed={view.id === value} onClick={() => onChange(view.id)}>{view.label}{count(view)}</button>;
      if (views.findIndex((other) => other.group === view.group) !== index) return null;
      return <ViewGroup key={`group-${view.group}`} label={view.group} items={views.filter((other) => other.group === view.group)} value={value} onChange={onChange} count={count} />;
    })}
  </div>;
}

function ViewGroup<T extends string>({ label, items, value, onChange, count }: { label: string; items: ViewOption<T>[]; value: T; onChange: (id: T) => void; count: (view: ViewOption<T>) => ReactNode }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useDismiss(ref, open, () => setOpen(false));
  const current = items.find((item) => item.id === value);
  return <div className="view-switch-group" ref={ref}>
    <button type="button" aria-pressed={Boolean(current)} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>{current ? current.label : label}<span aria-hidden="true" className="view-switch-caret">▾</span></button>
    {open && <div className="menu view-switch-menu" role="menu" aria-label={label}>{items.map((item) => <button key={item.id} type="button" role="menuitemradio" aria-checked={item.id === value} className="menu-item" onClick={() => { setOpen(false); onChange(item.id); }}>{item.label}{count(item)}</button>)}</div>}
  </div>;
}

/** The one page frame: a header row (title, views, status, actions), an optional toolbar row (search, filter chips,
 * Display), then the body. `aside` is a panel at the right that the body never pushes off screen (the peek). */
export function AppPage({ title, titleId, views, status, tip, actions, toolbar, aside, className, children }: {
  title: string;
  titleId?: string;
  views?: ReactNode;
  status?: ReactNode;
  tip?: ReactNode;
  actions?: ReactNode;
  toolbar?: ReactNode;
  aside?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return <section className={["app-page", aside ? "has-aside" : "", className ?? ""].filter(Boolean).join(" ")} aria-labelledby={titleId}>
    <header className="app-page-head">
      <h1 id={titleId}>{title}</h1>
      {views}
      {tip && <InfoTip label={`About ${title}`}>{tip}</InfoTip>}
      <div className="app-page-end">
        {status && <span className="app-page-status">{status}</span>}
        {actions}
      </div>
    </header>
    {toolbar && <div className="app-page-toolbar">{toolbar}</div>}
    <div className="app-page-body">
      <div className="app-page-main">{children}</div>
      {aside}
    </div>
  </section>;
}

/** A group heading inside a list: the group's name and its count, sticky while its rows scroll. */
export function GroupHead({ label, count, action }: { label: string; count?: number; action?: ReactNode }) {
  return <div className="group-head" role="presentation">
    <span>{label}</span>{count !== undefined && <span className="group-count tabular">{count}</span>}
    {action && <span className="group-action">{action}</span>}
  </div>;
}

/** A flat panel: hairline border on the raised surface, an optional small heading and one action at its right. */
export function Panel({ title, action, className, id, children }: { title?: string; action?: ReactNode; className?: string; id?: string; children: ReactNode }) {
  return <section id={id} className={["panel", className ?? ""].filter(Boolean).join(" ")} aria-label={title}>
    {(title || action) && <header className="panel-head">{title && <h2>{title}</h2>}{action}</header>}
    {children}
  </section>;
}

/** Panels side by side that fill the page's width: 4 or 2 across, stepping down as the page narrows. */
export function PanelGrid({ columns = 2, children }: { columns?: 2 | 4; children: ReactNode }) {
  return <div className={`panel-grid cols-${columns}`}>{children}</div>;
}

/** Facts as label/value lines (job details, profile basics, the properties column). Empty values say so in words. */
export function PropertyList({ rows }: { rows: Array<{ label: string; value: ReactNode; key?: string }> }) {
  return <dl className="property-list">
    {rows.map((row) => <div key={row.key ?? row.label} className="property-row">
      <dt>{row.label}</dt>
      <dd>{row.value === null || row.value === undefined || row.value === "" ? <span className="muted">Not set</span> : row.value}</dd>
    </div>)}
  </dl>;
}


/** The peek: a column at the right of a list that shows the selected row without leaving the page. */
export function PeekPanel({ label, onClose, children }: { label: string; onClose: () => void; children: ReactNode }) {
  return <aside className="peek-panel" aria-label={label}>
    <button type="button" className="peek-close icon-button" aria-label="Close" title="Close" onClick={onClose}>×</button>
    {children}
  </aside>;
}

/** One section of a peek or rail: a small heading and its content. */
export function PeekSection({ title, children }: { title?: string; children: ReactNode }) {
  return <section className="peek-section">{title && <h3>{title}</h3>}{children}</section>;
}

/** A big number with its label and one muted note (Overview). */
export function Stat({ label, value, note, onOpen }: { label: string; value: ReactNode; note?: ReactNode; onOpen?: () => void }) {
  const body = <><span className="stat-label">{label}</span><strong className="stat-value tabular">{value}</strong>{note && <span className="stat-note">{note}</span>}</>;
  return onOpen ? <button type="button" className="panel stat is-button" onClick={onOpen}>{body}</button> : <div className="panel stat">{body}</div>;
}

/** A settings row: what it is, one short line, and its control at the right. `wide` puts a text box or a form below. */
export function SettingsRow({ title, note, tip, control, htmlFor, wide }: { title: string; note?: ReactNode; tip?: ReactNode; control: ReactNode; htmlFor?: string; wide?: boolean }) {
  return <div className={wide ? "settings-row is-wide" : "settings-row"}>
    <div className="settings-row-text"><div className="settings-row-title">{htmlFor ? <label htmlFor={htmlFor}>{title}</label> : <strong>{title}</strong>}{tip && <InfoTip label={`About ${title}`}><p>{tip}</p></InfoTip>}</div>{note && <span>{note}</span>}</div>
    <div className="settings-row-control">{control}</div>
  </div>;
}

/** A vertical list of sections (Settings, Docs): one is open at a time. Optional group labels sit between items. */
export function SectionNav<T extends string>({ label, items, value, onChange }: {
  label: string;
  items: Array<{ id: T; label: string; group?: string }>;
  value: T;
  onChange: (id: T) => void;
}) {
  let group: string | undefined;
  return <nav className="section-nav" aria-label={label}>
    {items.map((item) => {
      const heading = item.group && item.group !== group ? item.group : null;
      group = item.group ?? group;
      return <div key={item.id} className="section-nav-item">
        {heading && <p className="section-nav-group">{heading}</p>}
        <button type="button" aria-current={item.id === value ? "page" : undefined} onClick={() => onChange(item.id)}>{item.label}</button>
      </div>;
    })}
  </nav>;
}

/** The two-column body of a detail page: the main content and a fixed-width rail of panels at the right. */
export function DetailColumns({ main, rail }: { main: ReactNode; rail?: ReactNode }) {
  return <div className={rail ? "detail-columns has-rail" : "detail-columns"}>
    <div className="detail-main">{main}</div>
    {rail && <div className="detail-rail">{rail}</div>}
  </div>;
}

/** The first letter of a company in a small square, so rows scan by company. Never the only label. */
export function CompanyMark({ name, size = "s" }: { name: string | null | undefined; size?: "s" | "l" }) {
  const letter = (name ?? "").trim().charAt(0).toUpperCase() || "·";
  let hash = 0;
  for (const char of name ?? "") hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return <span className={`company-mark is-${size} tone-${hash % 6}`} aria-hidden="true">{letter}</span>;
}
