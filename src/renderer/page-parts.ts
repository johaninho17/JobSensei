// The parts of each page (#817): the page's own tabs and the sidebar's entries read the same lists, so their names and
// order can't drift apart. A part is chosen by its shared key (useSharedUiState), which both write and both mark.
import type { ViewOption } from "./Templates";
import { oneOf } from "./ui-state";

export type InterviewsView = "active" | "past" | "better" | "learned";
export const INTERVIEWS_VIEW_KEY = "interviews:view";
export const INTERVIEW_PARTS: ViewOption<InterviewsView>[] = [{ id: "active", label: "Current" }, { id: "past", label: "Past" }, { id: "better", label: "Get better" }, { id: "learned", label: "Recordings" }];

export type SearchView = "matches" | "drafting" | "saved" | "dismissed" | "settings" | "runs";
export const SEARCH_VIEW_KEY = "search:tab";
/** Two grouped segments (#239): the found jobs, and the search itself. */
export const SEARCH_PARTS: ViewOption<SearchView>[] = [
  { id: "matches", label: "Matches", group: "Matches" },
  { id: "drafting", label: "Sent for drafts", group: "Matches" },
  { id: "saved", label: "Saved", group: "Matches" },
  { id: "dismissed", label: "Dismissed", group: "Matches" },
  { id: "settings", label: "Search settings", group: "Search" },
  { id: "runs", label: "Runs", group: "Search" },
];

export type ContextView = "overview" | "tailor" | "setup" | "sources" | "resumes" | "jobs" | "notes" | "findings" | "answers" | "bullets" | "stories";
export const PROFILE_VIEW_KEY = "profile:view";
/** This edition's parts. Each flag is named where its part stands: Vite replaces only FEATURES.<name>, and the names of
 * pages the Recruiter Edition leaves out must not reach its bundle (tests/edition-bundle.test.ts). */
export const PROFILE_PARTS: ViewOption<ContextView>[] = [
  ...(FEATURES.tailor ? [{ id: "overview" as const, label: "Overview" }, { id: "tailor" as const, label: "Tailor" }] : []),
  { id: "setup", label: "Setup" },
  { id: "sources", label: "Sources", group: "Career files" },
  { id: "resumes", label: "Resumes", group: "Career files" },
  { id: "jobs", label: "Job files", group: "Career files" },
  ...(FEATURES.candidates ? [{ id: "notes" as const, label: "Recruiter notes", group: "Career files" }] : []),
  ...(FEATURES.dataAnalysis ? [{ id: "findings" as const, label: "Findings", group: "Your data" }] : []),
  ...(FEATURES.applicationQuestions ? [{ id: "answers" as const, label: "Saved answers", group: "Your data" }] : []),
  ...(FEATURES.candidates ? [] : [{ id: "bullets" as const, label: "Reusable bullets", group: "Your data" }]),
  ...(FEATURES.interviewProfile ? [{ id: "stories" as const, label: "Story bank", group: "Interview" }] : []),
];

/** The sidebar's lines for a page with grouped parts (#839): one line per group, named as the page's own tab names it.
 * A group's line opens its first list, or stays on the list of it that is open. */
export function sideParts<T extends string>(parts: ViewOption<T>[], open: T): Array<{ id: T; label: string; current: boolean }> {
  return parts.filter((part, index) => !part.group || parts.findIndex((other) => other.group === part.group) === index).map((part) => {
    const inside = part.group ? parts.find((other) => other.group === part.group && other.id === open) : undefined;
    return { id: inside?.id ?? part.id, label: part.group ?? part.label, current: part.id === open || inside !== undefined };
  });
}

export type AgyTab = "actions" | "activity" | "behavior" | "conversations" | "memory" | "how" | "sees";
export const AGY_TAB_KEY = "sensei-agy-tab";
/** Runs · Actions · Behavior ▾ (Behavior, Memory) · Conversations · How it works ▾ (How it works, What Agy sees; #239, #567, #562). */
export const AGY_PARTS: ViewOption<AgyTab>[] = [
  { id: "activity", label: "Runs" },
  { id: "actions", label: "Actions" },
  { id: "behavior", label: "Behavior", group: "Behavior" },
  { id: "memory", label: "Memory", group: "Behavior" },
  { id: "conversations", label: "Conversations" },
  { id: "how", label: "How it works", group: "How it works" },
  { id: "sees", label: "What Agy sees", group: "How it works" },
];
/** The Agy page opens on the part it was left on, also after a restart. */
export const AGY_TAB_KEPT = { saved: oneOf(AGY_PARTS.map((part) => part.id)) };
