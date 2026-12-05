// One drop zone (#349, #350): whatever the user drops on or pastes into the window is filed by kind, from any page.
// This module only decides where a thing goes; filing it stays with the code that already owns each kind (the job
// queue, career-file import with evidence rows to approve (U145), recording import (U100, U146)).

/** File types a career file or recording can be (electron/document-text.ts READABLE_EXTENSIONS, recording-import.ts). */
const READABLE = [".md", ".txt", ".json", ".csv", ".rtf", ".docx", ".pdf"];
const CAPTIONS = [".vtt", ".srt"];

export type FileRoute =
  | { to: "recording"; kind: "interview" | "practice" }
  | { to: "career"; kind: "structured" | "broad" }
  | { to: "unknown" };

export type PasteRoute =
  | { to: "job-links"; urls: string[] }
  | { to: "job-posting"; text: string }
  | { to: "recording-text"; text: string }
  | { to: "unknown" };

const extension = (name: string) => { const dot = name.lastIndexOf("."); return dot > 0 ? name.slice(dot).toLowerCase() : ""; };
const words = (name: string) => name.toLowerCase().replace(/\.[^.]+$/, "").replace(/[-_.]+/g, " ");

/**
 * Where a dropped file goes, by its name and type: captions and files named like an interview are recordings
 * (practice when named like a mock); work records (resumes, reviews, project write-ups) are structured career files;
 * any other readable document is a broad career file.
 */
export function routeFile(path: string, features: { interviews: boolean }): FileRoute {
  const name = path.split(/[\\/]/).pop() ?? path;
  const type = extension(name);
  const said = words(name);
  const recording = CAPTIONS.includes(type) || /\b(?:interview|debrief|transcript|recording|granola|otter|fathom|mock|practice|phone screen|screening call)\b/.test(said);
  if (recording && features.interviews && (CAPTIONS.includes(type) || READABLE.includes(type))) {
    return { to: "recording", kind: /\b(?:mock|practice)\b/.test(said) ? "practice" : "interview" };
  }
  if (!READABLE.includes(type)) return { to: "unknown" };
  return { to: "career", kind: /\b(?:resume|cv|review|performance|project|portfolio|accomplishments?|achievements?|brag|work history)\b/.test(said) ? "structured" : "broad" };
}

const URL_ONLY = /^https?:\/\/\S+$/i;
/** Two or more of these and a long paste reads as a job posting. */
const POSTING_SIGNS = [/responsibilit/i, /requirements?\b/i, /qualifications?\b/i, /what you(?:'|’)ll do/i, /about the (?:role|team|job)/i, /you will\b/i, /experience (?:with|in)\b/i, /benefits\b/i, /apply\b/i];

/**
 * What pasted text is: one or more job links, a job posting, or an interview transcript or notes. A transcript reads
 * as speaker turns ("Interviewer: …", "Speaker 2: …") or timestamps; a posting as a long text with posting sections.
 */
export function routePaste(raw: string, features: { interviews: boolean }): PasteRoute {
  const text = raw.replaceAll("\r\n", "\n").trim();
  if (!text) return { to: "unknown" };
  const tokens = text.split(/\s+/);
  if (tokens.every((token) => URL_ONLY.test(token))) return { to: "job-links", urls: [...new Set(tokens)] };
  // Speaker turns: two or more speakers who each talk at least twice ("Location:" lines in a posting say it once).
  const labels = new Map<string, number>();
  for (const match of text.matchAll(/^\s*(?:\[?\d{1,2}:\d{2}(?::\d{2})?\]?\s*)?([A-Za-z][A-Za-z]*(?: [A-Za-z]+|\s*\d+)?)\s*:/gm)) {
    const label = match[1]!.toLowerCase();
    labels.set(label, (labels.get(label) ?? 0) + 1);
  }
  const speakers = [...labels.values()].filter((count) => count >= 2).length;
  const stamps = text.match(/^\s*\[?\d{1,2}:\d{2}(?::\d{2})?\]?/gm)?.length ?? 0;
  if (features.interviews && (speakers >= 2 || stamps >= 4)) return { to: "recording-text", text };
  const signs = POSTING_SIGNS.filter((sign) => sign.test(text)).length;
  if (text.length >= 400 && signs >= 2) return { to: "job-posting", text };
  return { to: "unknown" };
}

/** Whether a paste landed where the user is typing, so the window must leave it alone. */
export function isTypingTarget(target: { tagName?: string; isContentEditable?: boolean; closest?: (selector: string) => unknown } | null): boolean {
  if (!target) return false;
  if (target.isContentEditable) return true;
  const tag = (target.tagName ?? "").toLowerCase();
  if (tag === "input" || tag === "textarea" || tag === "select") return true;
  return Boolean(target.closest?.("[contenteditable='true'], .xterm"));
}
