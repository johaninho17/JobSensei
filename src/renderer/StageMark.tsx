// A job's stage as an icon (U233). The color of a stage is in parts.css and its words stand beside it, so the color is
// never the only sign. The colors say who the thing comes from, on the Jobs page and on a job's page alike: blue is the
// employer's posting, purple is what Agy wrote, green is the person's own.
import type { ReactNode } from "react";
import type { GroupId } from "./jobs-list";
import type { PlaceId } from "./places";

const ICONS: Record<GroupId, ReactNode> = {
  new: <><path d="M2.5 9.5 4 3.5h8l1.5 6v3h-11z" /><path d="M2.5 9.5h3l1 1.5h3l1-1.5h3" /></>,
  ready: <><path d="m10.5 3 2.5 2.5L6 12.5l-3 .5.5-3z" /><path d="m9 4.5 2.5 2.5" /></>,
  applied: <path d="M13.5 2.5 7 9M13.5 2.5 9.5 13.5 7 9 2.5 6.5z" />,
  interviews: <path d="M3 3h10v7.5H8L5 13v-2.5H3z" />,
  saved: <path d="M4.5 2.5h7v11L8 10.5l-3.5 3z" />,
  archived: <><path d="M2.5 3h11v3h-11z" /><path d="M3.5 6v7h9V6M6.5 8.5h3" /></>,
};

const Mark = ({ children }: { children: ReactNode }) => <svg className="stage-mark" viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>;

export function StageMark({ stage }: { stage: GroupId }) { return <Mark>{ICONS[stage]}</Mark>; }

export type Source = "posting" | "agy" | "you" | "check";
const SOURCE_ICONS: Record<Source, ReactNode> = {
  posting: ICONS.new,
  agy: ICONS.ready,
  you: <><circle cx="8" cy="5" r="2.5" /><path d="M3 13.5c.5-3 2.5-4.5 5-4.5s4.5 1.5 5 4.5" /></>,
  check: <><path d="M8 2.5 14 13.5H2z" /><path d="M8 6.5v3M8 11.5v.01" /></>,
};
/** A request of the posting that the person's documents answer. */
export function MetMark() { return <Mark><path d="m3 8.5 3.5 3.5L13 4.5" /></Mark>; }
/** Who a thing on a job's page comes from. Its color is the class `by-<source>` in parts.css. */
export function SourceMark({ source }: { source: Source }) { return <Mark>{SOURCE_ICONS[source]}</Mark>; }

/** The places of the top bar. */
const PLACE_ICONS: Record<PlaceId, ReactNode> = {
  candidates: <><circle cx="6" cy="5.5" r="2.5" /><path d="M1.5 13c.4-2.8 2.2-4 4.5-4s4.1 1.2 4.5 4M10.5 3.3a2.5 2.5 0 0 1 0 4.4M12 9.4c1.4.6 2.3 1.8 2.5 3.6" /></>,
  jobs: <><path d="M2 5h12v8H2zM2 8.5h12" /><path d="M5.5 5V3h5v2" /></>,
  interviews: ICONS.interviews,
  record: SOURCE_ICONS.you,
  settings: <><path d="M2 5h6M12 5h2M2 11h2M8 11h6" /><circle cx="10" cy="5" r="2" /><circle cx="6" cy="11" r="2" /></>,
};
export function PlaceMark({ place }: { place: PlaceId }) { return <Mark>{PLACE_ICONS[place]}</Mark>; }

/** What a past interview left behind. The word stands beside it. */
const KEPT_ICONS = {
  recording: <><rect x="6" y="2" width="4" height="7" rx="2" /><path d="M3.5 7.5a4.5 4.5 0 0 0 9 0M8 12v2" /></>,
  practice: ICONS.interviews,
  round: <><path d="M2.5 3.5h11v10h-11zM2.5 6.5h11M5.5 2v2.5M10.5 2v2.5" /></>,
};
export function KeptMark({ kind }: { kind: keyof typeof KEPT_ICONS }) { return <Mark>{KEPT_ICONS[kind]}</Mark>; }
