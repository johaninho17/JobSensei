// The parts of each page (#817): the page's own tabs and the sidebar's entries read the same lists, so their names and
// order can't drift apart. A part is chosen by its shared key (useSharedUiState), which both write and both mark.
import type { Features } from "../shared/edition";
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

export type ContextView = "setup" | "sources" | "resumes" | "jobs" | "notes" | "findings" | "answers" | "bullets" | "stories";
export const PROFILE_VIEW_KEY = "profile:view";
export function profileParts(features: Pick<Features, "dataAnalysis" | "applicationQuestions" | "candidates" | "interviewProfile">): ViewOption<ContextView>[] {
  return [
    { id: "setup", label: "Setup" },
    { id: "sources", label: "Sources", group: "Career files" },
    { id: "resumes", label: "Resumes", group: "Career files" },
    { id: "jobs", label: "Job files", group: "Career files" },
    ...(features.candidates ? [{ id: "notes" as const, label: "Recruiter notes", group: "Career files" }] : []),
    ...(features.dataAnalysis ? [{ id: "findings" as const, label: "Findings", group: "Your data" }] : []),
    ...(features.applicationQuestions ? [{ id: "answers" as const, label: "Saved answers", group: "Your data" }] : []),
    ...(features.candidates ? [] : [{ id: "bullets" as const, label: "Reusable bullets", group: "Your data" }]),
    ...(features.interviewProfile ? [{ id: "stories" as const, label: "Story bank", group: "Interview" }] : []),
  ];
}

/** This edition's parts. Each flag is named: Vite replaces only FEATURES.<name>. */
export const PROFILE_PARTS = profileParts({ dataAnalysis: FEATURES.dataAnalysis, applicationQuestions: FEATURES.applicationQuestions, candidates: FEATURES.candidates, interviewProfile: FEATURES.interviewProfile });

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
