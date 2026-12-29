// The frame's top (U229): the places, the search, Add a job, the Agy panel's button and the quick menu; under it, the
// row of the open place's pages. Where a page belongs is decided in places.ts, never here.
import type { ReactNode } from "react";
import { MenuButton, type MenuChoice } from "./Menu";
import { PLACES, isOpenPage, pageRow, placeOf, type PageKind, type PlaceId } from "./places";
import { IS_MAC } from "./app-shared";
import { PlaceMark } from "./StageMark";
import { theirWords } from "../shared/whose";

export function Wordmark({ onHome }: { onHome?: () => void }) {
  const mark = <><span className="wordmark-mark" aria-hidden="true">S</span><span className="wordmark-name">JobSensei{EDITION.subtitle && <small className="wordmark-edition">{EDITION.subtitle}</small>}</span></>;
  return onHome ? <button className="wordmark" aria-label={`${EDITION.productName}: all jobs`} onClick={onHome}>{mark}</button> : <span className="wordmark">{mark}</span>;
}

export function TopBar({ open, onHome, onPlace, onSearch, onAddJob, recordName, recordSwitch, update, onUpdate, agyOpen, agyReady, agyTitle, onAgy, quick }: {
  /** The kind of the location on screen. */
  open: string;
  onHome: () => void;
  onPlace: (place: PlaceId) => void;
  onSearch: () => void;
  onAddJob: () => void;
  /** Recruiter Edition: the record is the open candidate's and carries their name, with the switch beside it. */
  recordName?: string;
  recordSwitch?: ReactNode;
  /** The version waiting to be downloaded. */
  update: string | null;
  onUpdate: () => void;
  agyOpen: boolean;
  agyReady: boolean;
  agyTitle: string;
  onAgy: () => void;
  quick: MenuChoice[];
}) {
  const here = placeOf(open);
  return <header className="topbar">
    <Wordmark onHome={onHome} />
    <nav className="places" aria-label="Main">
      {PLACES.map((place) => <span key={place.id} className="place">
        <button className="place-link" aria-current={place.id === here ? "page" : undefined} onClick={() => onPlace(place.id)}><PlaceMark place={place.id} /><span>{place.id === "record" && recordName ? recordName : theirWords(place.label)}</span></button>
        {place.id === "record" && recordSwitch}
      </span>)}
    </nav>
    <button className="search-trigger" aria-label="Find a job" onClick={onSearch}><span>Find a job</span><kbd>{IS_MAC ? "⌘K" : "Ctrl K"}</kbd></button>
    {update && <button className="update-pill" onClick={onUpdate} title="Open the release page to download it">Version {update} is available</button>}
    <button className="btn-quiet topbar-add" onClick={onAddJob}>Add a job</button>
    <button className="btn-quiet agy-toggle" aria-pressed={agyOpen} title={agyTitle} onClick={onAgy}><span className={`status-dot${agyReady ? " is-ready" : ""}`} aria-hidden="true" />Agy</button>
    <QuickMenu choices={quick} />
  </header>;
}

/** Theme, notifications, shortcuts and what else is rarely used (#242). */
export function QuickMenu({ choices }: { choices: MenuChoice[] }) {
  return <MenuButton className="topbar-menu" listClassName="topbar-menu-list" label="Quick settings" choices={choices} buttonProps={{ className: "btn-quiet topbar-menu-trigger", "aria-label": "Quick settings", title: "Quick settings" }}><span aria-hidden="true">⋯</span></MenuButton>;
}

/** The pages of the open place. Nothing on a job or a file, nor where a place has one page. */
export function PageRow({ open, onPage, notes }: { open: string; onPage: (kind: PageKind) => void; /** A word beside a page's name, such as how many matches are new. */ notes?: Partial<Record<PageKind, { text: string; title: string }>> }) {
  const pages = pageRow(open);
  if (!pages.length) return null;
  const place = PLACES.find((candidate) => candidate.id === placeOf(open))!;
  return <nav className="page-row" aria-label={`Pages in ${theirWords(place.label)}`}>
    {pages.map((page) => { const note = notes?.[page.kind]; return <button key={page.kind} aria-current={isOpenPage(page, open) ? "page" : undefined} onClick={() => onPage(page.kind)}>{page.label}{note && <span title={note.title}>{note.text}</span>}</button>; })}
  </nav>;
}
