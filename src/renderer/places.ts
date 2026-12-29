/**
 * Where every page lives (U229): the one table behind the top bar, the row of pages under it, and the search's "Go to"
 * entries. The row is scaffolding: a journey that takes a page into another one deletes its line here, and a place
 * left with one page shows no row. tests/places.test.ts checks that every page has exactly one place.
 */
import { theirWords } from "../shared/whose";
import { JOB_SEARCH, RECORD_PLACE } from "./words";

export type PageKind = "jobs-home" | "search-home" | "interviews-home" | "setup-home" | "settings-home" | "agy-home" | "docs-home" | "pipeline-home" | "postings-home" | "reports-home";
export type PlaceId = "candidates" | "jobs" | "interviews" | "record" | "settings";

/** What an edition has of the pages that not every edition has. */
export type PlaceFeatures = { agyPage: boolean; candidates: boolean; interviews: boolean };

export type PlacePage = {
  kind: PageKind;
  /** A page of this one without a line of its own. */
  also?: PageKind;
  label: string;
  /** For the search: what a person might type for it. */
  finds: string;
  only?: keyof PlaceFeatures;
};
export type Place = { id: PlaceId; label: string; only?: keyof PlaceFeatures; pages: PlacePage[] };

const TABLE: Place[] = [
  { id: "candidates", label: "Candidates", only: "candidates", pages: [
    { kind: "pipeline-home", label: "Pipeline", finds: "candidates stages shortlist", only: "candidates" },
    { kind: "postings-home", label: "Postings", finds: "library jobs send", only: "candidates" },
    { kind: "reports-home", label: "Reports", finds: "numbers weekly", only: "candidates" },
  ] },
  { id: "jobs", label: "Jobs", pages: [
    { kind: "jobs-home", also: "search-home", label: "Jobs", finds: "home list board queue offers" },
  ] },
  { id: "interviews", label: "Interviews", only: "interviews", pages: [
    // One page (U236); the names its parts had when they were pages of their own still find it.
    { kind: "interviews-home", label: "Interviews", finds: "coming up recordings practice mock get better do better past interviews transcript", only: "interviews" },
  ] },
  { id: "record", label: RECORD_PLACE, pages: [
    // One page; its sections are listed in about.ts, and the search finds each of them.
    { kind: "setup-home", label: RECORD_PLACE, finds: "profile about you" },
  ] },
  { id: "settings", label: "Settings", pages: [
    { kind: "settings-home", label: "Settings", finds: "preferences writing letter privacy backup identity" },
    { kind: "agy-home", label: "Agy", finds: "assistant actions commands model run memory", only: "agyPage" },
    { kind: "docs-home", label: "Help", finds: "docs guide documentation commands troubleshooting" },
  ] },
];

/** The places of an edition, each with the pages it has. */
export function placesFor(features: PlaceFeatures): Place[] {
  const on = (item: { only?: keyof PlaceFeatures }) => !item.only || features[item.only];
  return TABLE.filter(on).map((place) => ({ ...place, pages: place.pages.filter(on) }));
}

export const PLACES = placesFor({ agyPage: FEATURES.agyPage, candidates: FEATURES.candidates, interviews: FEATURES.interviews });

const holds = (page: PlacePage, kind: string) => page.kind === kind || page.also === kind;

/** The place a page belongs to; a job and its files belong to Jobs, an opened file to where it was opened from. */
export function placeOf(kind: string, places: Place[] = PLACES): PlaceId {
  return places.find((place) => place.pages.some((page) => holds(page, kind)))?.id ?? "jobs";
}

/** The row under the top bar: the open place's pages, or none when there is nothing to choose or a job is open. */
export function pageRow(kind: string, places: Place[] = PLACES): PlacePage[] {
  const place = places.find((candidate) => candidate.pages.some((page) => holds(page, kind)));
  return place && place.pages.length > 1 ? place.pages : [];
}

export const isOpenPage = holds;

/** What the window is called: the page or the job first, then whose it is, then the app with its edition. */
export function windowTitle(page: string | null, person: string | null | undefined, product: string): string {
  return [page, person === page ? null : person, product].filter(Boolean).join(" · ");
}
/** A page by its name; the job search has none in the table. */
export const pageName = (kind: string): string | null => kind === "search-home" ? JOB_SEARCH : theirWords(PLACES.flatMap((place) => place.pages).find((page) => page.kind === kind)?.label ?? "") || null;
