import { timeWords } from "./dates";
/**
 * A readable view of any JSON file the app opens (#486): labelled fields, lists as items, dates and yes/no in words,
 * internal IDs and hashes left out. The app's own pages draw their data with purpose-built views; this is the
 * floor for every other JSON file, so none is shown as raw text.
 */
export type DataNode =
  | { kind: "text"; label: string | null; text: string }
  | { kind: "list"; label: string | null; items: string[] }
  | { kind: "group"; label: string | null; title: string | null; children: DataNode[] };

const HIDDEN = /^(?:id|ids|.*Id|.*Ids|.*Hash|hash|sha256|schemaVersion|version|\$schema|runId|snapshotId|manifestHash|evidenceIds?)$/;
const TITLE_KEYS = ["title", "name", "question", "heading", "label", "company", "headline", "summary", "text"];
const ISO = /^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/;

/** "startedAt" / "fit_score" → "Started at" / "Score". */
export function fieldLabel(key: string): string {
  const words = key.replace(/[_-]+/g, " ").replace(/([a-z0-9])([A-Z])/g, "$1 $2").trim().toLowerCase().replace(/\bfit score\b/, "score");
  const sentence = words.charAt(0).toUpperCase() + words.slice(1);
  return sentence.replace(/\b(url|jd|ai|api|pdf|ats)\b/gi, (word) => word.toUpperCase());
}

export function valueText(value: unknown): string | null {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (typeof value === "number") return Number.isInteger(value) ? String(value) : String(Math.round(value * 100) / 100);
  if (typeof value === "string") {
    if (ISO.test(value) && !Number.isNaN(Date.parse(value))) {
      const date = new Date(value);
      return value.length > 10 ? timeWords(date, { month: "short", day: "numeric", year: "numeric" }) : date.toLocaleDateString(undefined, { dateStyle: "medium", timeZone: "UTC" });
    }
    return value.trim() || null;
  }
  return null;
}

function titleOf(record: Record<string, unknown>): string | null {
  for (const key of TITLE_KEYS) { const text = valueText(record[key]); if (text) return text; }
  return null;
}

export function dataNodes(value: unknown, label: string | null = null, depth = 0): DataNode[] {
  const text = valueText(value);
  if (text !== null) return [{ kind: "text", label, text }];
  if (Array.isArray(value)) {
    const items = value.filter((item) => item !== null && item !== undefined && item !== "");
    if (!items.length) return [];
    if (items.every((item) => typeof item !== "object")) return [{ kind: "list", label, items: items.map((item) => valueText(item) ?? String(item)) }];
    const children = items.flatMap((item, index) => dataNodes(item, typeof item === "object" ? null : `${index + 1}`, depth + 1));
    return children.length ? [{ kind: "group", label, title: null, children }] : [];
  }
  if (value && typeof value === "object") {
    const record = value as Record<string, unknown>;
    const title = depth > 0 ? titleOf(record) : null;
    const titleKey = title ? TITLE_KEYS.find((key) => valueText(record[key]) === title) : undefined;
    const children = Object.entries(record)
      .filter(([key]) => key !== titleKey && !HIDDEN.test(key))
      .flatMap(([key, child]) => dataNodes(child, fieldLabel(key), depth + 1));
    return children.length || title ? [{ kind: "group", label, title, children }] : [];
  }
  return [];
}

/** The readable view of a JSON file's text, or null when it isn't JSON. */
export function dataViewOf(content: string): DataNode[] | null {
  try { return dataNodes(JSON.parse(content)); } catch { return null; }
}
