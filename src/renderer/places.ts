/**
 * Where every page lives (U229): the one table behind the top bar, the row of pages under it, and the search's "Go to"
 * entries. The row is scaffolding: a journey that takes a page into another one deletes its line here, and a place
 * left with one page shows no row. tests/places.test.ts checks that every page has exactly one place.
 */
import { RECORD_PLACE } from "./words";

export type PageKind = "jobs-home" | "search-home" | "interviews-home" | "setup-home" | "settings-home" | "agy-home" | "docs-home" | "pipeline-home" | "postings-home" | "reports-home";
export type PlaceId = "candidates" | "jobs" | "record" | "settings";

/** What an edition has of the pages that not every edition has. */
export type PlaceFeatures = { jobSearch: boolean; interviews: boolean; agyPage: boolean; candidates: boolean };

export type PlacePage = {
  kind: PageKind;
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
    { kind: "jobs-home", label: "All jobs", finds: "home list board queue" },
    { kind: "search-home", label: "Job Search", finds: "matches find companies watch", only: "jobSearch" },
    { kind: "interviews-home", label: "Interviews", finds: "rounds prep process", only: "interviews" },
  ] },
  { id: "record", label: RECORD_PLACE, pages: [
    // One page; its sections are listed in about.ts, and the search finds each of them.
    { kind: "setup-home", label: RECORD_PLACE, finds: "profile" },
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

export const PLACES = placesFor({ jobSearch: FEATURES.jobSearch, interviews: FEATURES.interviews, agyPage: FEATURES.agyPage, candidates: FEATURES.candidates });

const holds = (page: PlacePage, kind: string) => page.kind === kind;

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
