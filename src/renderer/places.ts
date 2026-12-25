/**
 * Where every page lives (U229): the one table behind the top bar, the row of pages under it, and the search's "Go to"
 * entries. The row is scaffolding: a journey that takes a page into another one deletes its line here, and a place
 * left with one page shows no row. tests/places.test.ts checks that every page has exactly one place.
 */
import { RECORD_PLACE } from "./words";

export type PageKind = "jobs-home" | "search-home" | "interviews-home" | "setup-home" | "context-home" | "practice-home" | "mock-home" | "overview-home" | "settings-home" | "agy-home" | "docs-home" | "pipeline-home" | "postings-home" | "reports-home";
export type PlaceId = "candidates" | "jobs" | "record" | "settings";

/** What an edition has of the pages that not every edition has. */
export type PlaceFeatures = { jobSearch: boolean; interviews: boolean; mockInterview: boolean; overview: boolean; agyPage: boolean; candidates: boolean };

export type PlacePage = {
  kind: PageKind;
  label: string;
  /** For the search: what a person might type for it. */
  finds: string;
  /** Another location that is this same page. */
  also?: PageKind;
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
    { kind: "setup-home", also: "context-home", label: "Profile", finds: "files sources resume story bank saved answers setup" },
    { kind: "practice-home", label: "Get better", finds: "recordings debrief coach practice", only: "interviews" },
    { kind: "mock-home", label: "Mock interview", finds: "practice voice", only: "mockInterview" },
    { kind: "overview-home", label: "Numbers", finds: "overview statistics learnings deleted applications", only: "overview" },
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

export const PLACES = placesFor({ jobSearch: FEATURES.jobSearch, interviews: FEATURES.interviews, mockInterview: FEATURES.mockInterview, overview: FEATURES.overview, agyPage: FEATURES.agyPage, candidates: FEATURES.candidates });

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
