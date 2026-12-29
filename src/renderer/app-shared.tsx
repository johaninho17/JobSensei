import { useEffect, useRef } from "react";
import { type TrackerStatus, type FileTreeNode, type JobFolderSummary } from "../shared/schemas";
import { TRACKER_LABELS, readyToSend, statusLabel } from "../shared/tracker";
import { FIT_GATE } from "../shared/fit-credit";
import { readSaved, writeSaved } from "./ui-state";
import { parseDay } from "../shared/dates";

export const IS_MAC = /mac/i.test(navigator.platform);
/** A request for the Agy panel; `task` picks the model it runs on (#110; defaults to the panel task). */
export type PromptRequest = { id: number; text: string; label: string; task?: "panel" | "application" | "interviewPrep" };
export type JobWorkspaceTab = "overview" | "application" | "interview" | "files";

export const JOB_FAVORITES_KEY = "sensei-job-favorites";

export function storedFavoriteJobIds(): Set<string> {
  try {
    const parsed: unknown = JSON.parse(readSaved(JOB_FAVORITES_KEY) ?? "[]");
    return new Set(Array.isArray(parsed) ? parsed.filter((value): value is string => typeof value === "string") : []);
  } catch {
    return new Set();
  }
}

const FAVORITES_EVENT = "sensei-favorites-changed";

/** Saves the starred jobs (Jobs ☆) and tells the rest of the window, so the search's favorites follow at once. */
export function saveFavoriteJobIds(ids: Set<string>): void {
  writeSaved(JOB_FAVORITES_KEY, JSON.stringify([...ids]));
  window.dispatchEvent(new Event(FAVORITES_EVENT));
}

export function onFavoritesChanged(callback: (ids: Set<string>) => void): () => void {
  const listener = () => callback(storedFavoriteJobIds());
  window.addEventListener(FAVORITES_EVENT, listener);
  return () => window.removeEventListener(FAVORITES_EVENT, listener);
}

/** Job links waiting for Agy. While the queue runs (not paused), the next link is sent (and run) when Agy is idle. */
/** `batch`: this link is one of several pasted together (index from 0), so a recruiter can choose candidates once. */
export type QueueJob = (input: { kind: "link"; url: string; batch?: { index: number; size: number } } | { kind: "paste"; text: string; note?: string; html?: string } | { kind: "staged"; id: string; url: string | null; company: string; title: string }, manual: boolean) => Promise<number>;

export function TrackerPill({ status, job }: { status: TrackerStatus; job?: JobFolderSummary }) {
  const ready = job ? readyToSend(job) : false;
  return <span className={`tracker-pill is-${ready ? "ready" : status}`}>{job ? statusLabel(job) : TRACKER_LABELS[status]}</span>;
}

export function StatusPill({ value }: { value: string }) {
  const spaced = value.replaceAll("_", " ");
  const normalized = spaced.charAt(0).toUpperCase() + spaced.slice(1);
  const tone = /interview|ready|validated|applied/i.test(value) ? "positive" : /review|pending|stale|invalid/i.test(value) ? "warning" : "neutral";
  return <span className={`status-pill is-${tone}`}>{normalized}</span>;
}

/** How well a job fits, as a number and its color, without the word "Fit" (U209, #790). The tooltip and a screen reader hear what it is. */
export function FitBadge({ rating, gate = FIT_GATE }: { rating: number | null; /** The job's own gate (its stamped settings). */ gate?: number }) {
  if (rating === null) return <span className="fit-badge is-none">—</span>;
  const tone = rating >= 4 ? "high" : rating >= gate ? "mid" : "low";
  const words = `Fit ${rating.toFixed(1)} of 5, ${tone === "high" ? "a strong match" : tone === "mid" ? "above your bar" : "below your bar"}`;
  return <span className={`fit-badge tabular is-${tone}`} role="img" aria-label={words} title={words}>{rating.toFixed(1)}</span>;
}

/** Whether a fact about the job may be shown: read from its posting, or typed by the person. Without a posting it is a guess. */
export const knownFact = (job: Pick<JobFolderSummary, "health" | "editedFields">, field: JobFolderSummary["editedFields"][number]): boolean => job.health?.posting !== "missing" || (job.editedFields ?? []).includes(field);

/** A pop-up for something that just finished ("Saved."): a toast, never a label that stays on the page (U89). */
export function toast(message: string, /** Shows Undo beside it. */ undo?: () => void): void { window.dispatchEvent(new CustomEvent("sensei-announce", { detail: undo ? { message, undo } : message })); }
export const OPEN_SETTINGS_EVENT = "sensei-open-settings";
/** Opens how Agy behaves: the Agy page's Behavior tab, or the Recruiter Edition's settings. */
export function openAgyBehavior(): void {
  writeSaved("sensei-agy-tab", "behavior");
  window.dispatchEvent(new CustomEvent(OPEN_SETTINGS_EVENT, { detail: "behavior" }));
}
/** Opens the Settings page on one of its sections, from a place that has no way there of its own. */
export function openSettingsAt(section: string): void {
  writeSaved("sensei-settings-section", section);
  window.dispatchEvent(new Event(OPEN_SETTINGS_EVENT));
}

/** A result for a page the user may have left: shown in place while it's open, as an app toast once it's gone. */
export function useAnnounce() {
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  return (message: string) => { if (!mounted.current) window.dispatchEvent(new CustomEvent("sensei-announce", { detail: message })); };
}

export { displayJobName, jobCompany, jobLabel } from "../shared/job-company";

export function formatRelativeDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Unknown";
  const days = Math.floor((Date.now() - date.getTime()) / 86_400_000);
  if (days <= 0) return "Today";
  if (days === 1) return "Yesterday";
  if (days < 14) return `${days} days ago`;
  return date.toLocaleDateString(undefined, { month: "short", day: "numeric", year: date.getFullYear() === new Date().getFullYear() ? undefined : "numeric" });
}

export function formatJobDate(value: string): string {
  const date = parseDay(value);
  return Number.isNaN(date.getTime()) ? "Unknown" : date.toLocaleDateString(undefined, { month: "short", day: "numeric", year: date.getFullYear() === new Date().getFullYear() ? undefined : "numeric" });
}

export function formatBytes(bytes: number): string { if (bytes < 1024) return `${bytes} B`; if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`; return `${(bytes / (1024 * 1024)).toFixed(1)} MB`; }
export function plural(count: number, noun: string): string { return `${count} ${noun}${count === 1 ? "" : "s"}`; }
/**
 * The one wording of a check's findings (U207), used by the job header chip, the progress strip, the checks page and
 * the Agy panel's run card: errors are "to fix", warnings are "to check", both when both.
 */
export function checkCountLabel(errors: number, warnings: number): string {
  return [errors ? `${errors} to fix` : "", warnings ? `${warnings} to check` : ""].filter(Boolean).join(" · ");
}
/** An error in the app's own words, without the prefix Electron puts before a message from the main process. */
export function messageOf(caught: unknown, fallback: string): string { return caught instanceof Error ? caught.message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, "") : fallback; }
export function workspaceLabel(path: string): string { return path.split("/").filter(Boolean).pop() ?? "data"; }
export function filePaths(nodes: FileTreeNode[]): string[] { return nodes.flatMap((node) => node.kind === "directory" ? filePaths(node.children ?? []) : [node.relativePath]); }
export function fileNodes(nodes: FileTreeNode[]): FileTreeNode[] { return nodes.flatMap((node) => node.kind === "directory" ? fileNodes(node.children ?? []) : [node]); }
export function findNode(nodes: FileTreeNode[], path: string): FileTreeNode | null { for (const node of nodes) { if (node.relativePath === path) return node; const found = node.children ? findNode(node.children, path) : null; if (found) return found; } return null; }

/** "Dec 18", with the year when it is another one. */
export const shortDay = (at: string | Date) => new Date(at).toLocaleDateString(undefined, { month: "short", day: "numeric", ...(new Date(at).getFullYear() === new Date().getFullYear() ? {} : { year: "numeric" }) });
