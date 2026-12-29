// Parsers for the candidate's story bank (profile/story_bank.md) and the old interview voice file. Shared so the
// application pipeline (cover letters, answers, #382) and interview prep read them the same way.
export const EVIDENCE_ID_PATTERN = /\b[a-z][a-z0-9-]*(?::[a-z0-9][a-z0-9.+-]*){2,}\b/gi;

export interface Story {
  id: string;
  title: string;
  themes: string[];
  evidenceIds: string[];
  cues: string[];
  framingLimit: string;
  /** Roughly when it happened ("spring 2025"); empty when the story doesn't say. */
  when?: string;
  /** What the story shows about how the candidate works (U174). */
  shows?: string;
}

/**
 * Story bank format (`data/profile/story_bank.md`):
 *   ## S1 · <title>
 *   - Themes: ownership, hard customer
 *   - Evidence: context:a:b, context:c:d
 *   - Cues: short cue · short cue · short cue
 *   - Framing limit: how strongly it can be told without inventing anything
 *   - When: roughly when (optional)            - Shows: how I work, in one line (optional, U174)
 * Any `S<number>` is a story (the bank grows from interviews, U174).
 */
export function parseStoryBank(markdown: string): Story[] {
  const stories: Story[] = [];
  for (const block of markdown.replaceAll("\r\n", "\n").split(/\n(?=##\s+S\d+\b)/)) {
    const heading = /^##\s+(S\d+)\b\s*[·:—–-]?\s*(.*)$/m.exec(block);
    if (!heading) continue;
    const field = (name: string) => new RegExp(`^\\s*[-*]\\s+\\*{0,2}${name}\\*{0,2}\\s*:\\*{0,2}[ \\t]*(.+)$`, "im").exec(block)?.[1]?.trim() ?? "";
    const list = (value: string, separator: RegExp) => value.split(separator).map((item) => item.trim()).filter(Boolean);
    stories.push({
      id: heading[1]!,
      title: heading[2]!.trim(),
      themes: list(field("Themes"), /,/),
      evidenceIds: [...field("Evidence").matchAll(EVIDENCE_ID_PATTERN)].map((match) => match[0]),
      cues: list(field("Cues"), /\s+·\s+|;/),
      framingLimit: field("Framing limit"),
      ...(field("When") ? { when: field("When") } : {}),
      ...(field("Shows") ? { shows: field("Shows") } : {}),
    });
  }
  return stories;
}

/** The next free story ID: one past the highest number in the bank. */
/**
 * Story codes in Agy's coaching text ("(S6)", "S1/S3") shown with each story's title (U207), for display only: the saved
 * text is never changed. Only the shapes Agy writes are matched, so "AWS S3" stays as it is; a code with no story is
 * left as written.
 */
export function withStoryTitles(text: string, titles: Record<string, string>): string {
  const named = (id: string) => (titles[id] ? `${id} · ${titles[id]}` : id);
  return text
    .replace(/\((S\d+)\)/g, (_match, id: string) => `(${named(id)})`)
    .replace(/\bS\d+(?:\/S\d+)+\b/g, (group) => group.split("/").map(named).join(" / "));
}

export function nextStoryId(stories: Array<Pick<Story, "id">>): string {
  return `S${Math.max(0, ...stories.map((story) => Number(story.id.slice(1)) || 0)) + 1}`;
}

const cueText = (value: string) => value.replace(/\s+/g, " ").replace(/\s*;\s*|\s+·\s+/g, ", ").trim();

/** One story-bank section in the format `parseStoryBank` reads: the app's own writer (U156, U174). */
export function formatStory(story: Story): string {
  return [
    `## ${story.id} · ${story.title.replace(/\s+/g, " ").trim()}`,
    ...(story.when?.trim() ? [`- When: ${story.when.trim()}`] : []),
    `- Themes: ${story.themes.map((theme) => theme.replace(/,/g, " ").trim()).filter(Boolean).join(", ")}`,
    `- Evidence: ${story.evidenceIds.join(", ")}`,
    `- Cues: ${story.cues.map(cueText).filter(Boolean).join(" · ")}`,
    ...(story.shows?.trim() ? [`- Shows: ${story.shows.replace(/\s+/g, " ").trim()}`] : []),
    `- Framing limit: ${story.framingLimit.replace(/\s+/g, " ").trim()}`,
  ].join("\n");
}

/** The fact line about which stories recent applications used (U174): counts only, never a ranking. */
export function storyUsageLine(counts: Map<string, number>, applications: number): string | null {
  if (!applications || !counts.size) return null;
  const used = [...counts].sort((a, b) => b[1] - a[1] || Number(a[0].slice(1)) - Number(b[0].slice(1))).map(([id, count]) => `${id} ×${count}`);
  return `Used in your last ${applications} application${applications === 1 ? "" : "s"}: ${used.join(", ")}.`;
}

/** What a person can change in a story on the Story bank page. Its evidence IDs point at career records and stay as they are. */
export interface StoryEdit { title: string; when: string; themes: string[]; cues: string[]; shows: string; framingLimit: string }

const FIELD_ORDER = ["When", "Themes", "Evidence", "Cues", "Shows", "Framing limit"] as const;
const fieldLine = (name: string) => new RegExp(`^(\\s*[-*]\\s+\\*{0,2}${name}\\*{0,2}\\s*:\\*{0,2})[ \\t]*(.*?)(\\r?)$`, "i");
const oneLine = (value: string) => value.replace(/\s+/g, " ").trim();

/** A story's lines: its heading up to the next heading of the same or a higher level. */
function storyRange(lines: string[], id: string): { start: number; end: number } {
  const heading = new RegExp(`^##\\s+${id}\\b`);
  const starts = lines.flatMap((line, index) => (heading.test(line) ? [index] : []));
  if (!starts.length) throw new Error("That story isn't in the story bank any more.");
  if (starts.length > 1) throw new Error(`Two stories are called ${id}. Give one of them its own number in the file first.`);
  const next = lines.findIndex((line, index) => index > starts[0]! && /^#{1,2}\s/.test(line));
  return { start: starts[0]!, end: next < 0 ? lines.length : next };
}

/**
 * The story bank with one story changed. Only the lines of the fields that changed are written, so every other line,
 * also one `parseStoryBank` doesn't read, stays as the person wrote it. A field left empty loses its line.
 */
export function editStory(markdown: string, id: string, edit: StoryEdit): string {
  const lines = markdown.split("\n");
  const { start, end } = storyRange(lines, id);
  const now = parseStoryBank(lines.slice(start, end).join("\n"))[0]!;
  const title = oneLine(edit.title);
  if (!title) throw new Error("A story needs a title.");
  const framingLimit = oneLine(edit.framingLimit);
  if (!framingLimit && now.framingLimit) throw new Error("A story needs its framing limit: it keeps Agy to what really happened.");
  const eol = lines[start]!.endsWith("\r") ? "\r" : "";
  const block = lines.slice(start, end);
  if (title !== now.title) block[0] = `## ${id} · ${title}${eol}`;
  const themes = (list: string[]) => list.map((theme) => oneLine(theme.replace(/,/g, " "))).filter(Boolean).join(", ");
  const cues = (list: string[]) => list.map(cueText).filter(Boolean).join(" · ");
  const values: Array<{ name: (typeof FIELD_ORDER)[number]; from: string; to: string }> = [
    { name: "When", from: now.when ?? "", to: oneLine(edit.when) },
    { name: "Themes", from: themes(now.themes), to: themes(edit.themes) },
    { name: "Cues", from: cues(now.cues), to: cues(edit.cues) },
    { name: "Shows", from: now.shows ?? "", to: oneLine(edit.shows) },
    { name: "Framing limit", from: now.framingLimit, to: framingLimit },
  ];
  const at = (name: string) => block.findIndex((line, index) => index > 0 && fieldLine(name).test(line));
  for (const { name, from, to } of values) {
    if (oneLine(from) === to) continue;
    const index = at(name);
    if (index >= 0 && to) block[index] = block[index]!.replace(fieldLine(name), (_line, head: string, _old, end: string) => `${head} ${to}${end}`);
    else if (index >= 0) block.splice(index, 1);
    else if (to) {
      const before = FIELD_ORDER.slice(0, FIELD_ORDER.indexOf(name)).map(at).filter((line) => line >= 0);
      block.splice(Math.max(0, ...before) + 1, 0, `- ${name}: ${to}${eol}`);
    }
  }
  return [...lines.slice(0, start), ...block, ...lines.slice(end)].join("\n");
}

/** What the file holds beside the stories' own fields, so the page can show it: a story's further lines by its ID, and the rest. */
export function storyBankExtras(markdown: string): { byStory: Record<string, string>; rest: string } {
  const byStory: Record<string, string[]> = {};
  const rest: string[] = [];
  let id: string | null = null;
  let seen = new Set<string>();
  for (const line of markdown.replaceAll("\r\n", "\n").split("\n")) {
    const story = /^##\s+(S\d+)\b/.exec(line);
    if (story) { id = story[1]!; seen = new Set(); continue; }
    if (/^#{1,2}\s/.test(line)) id = null;
    if (/^#\s+story bank\s*$/i.test(line)) continue;
    const name = id ? FIELD_ORDER.find((field) => !seen.has(field) && fieldLine(field).test(line)) : undefined;
    if (name) { seen.add(name); continue; }
    if (id) (byStory[id] ??= []).push(line); else rest.push(line);
  }
  return { byStory: Object.fromEntries(Object.entries(byStory).map(([key, lines]) => [key, lines.join("\n").trim()]).filter(([, text]) => text)), rest: rest.join("\n").trim() };
}

/** Where a story was used: an application's written answer, or a round's prepared questions. */
export type StoryUse = { kind: "answer" | "prep"; job: string };

export interface InterviewVoice { deliveryFixes: string[]; phrases: string[]; structure: string[] }

function bulletsUnder(markdown: string, heading: RegExp): string[] {
  const lines = markdown.replaceAll("\r\n", "\n").split("\n");
  const start = lines.findIndex((line) => /^##\s+/.test(line) && heading.test(line));
  if (start < 0) return [];
  const items: string[] = [];
  for (const line of lines.slice(start + 1)) {
    if (/^#{1,2}\s+/.test(line)) break;
    const item = /^\s*[-*]\s+(.+)$/.exec(line)?.[1]?.trim();
    if (item) items.push(item);
  }
  return items;
}

/** The old interview voice file (`profile/interview_voice.md`, before U204): read once to start the Get better list. */
export function parseInterviewVoice(markdown: string): InterviewVoice {
  return {
    // Every line: each section holds a set number of lines (VOICE_CAPS) and is kept current by updates and the tidy
    // (U203), so the newest lessons are never cut off by a reader taking the first few.
    deliveryFixes: bulletsUnder(markdown, /delivery fixes/i),
    phrases: bulletsUnder(markdown, /phrases/i),
    structure: bulletsUnder(markdown, /structure/i),
  };
}

