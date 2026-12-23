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
    const field = (name: string) => new RegExp(`^\\s*[-*]\\s+\\*{0,2}${name}\\*{0,2}\\s*:\\*{0,2}\\s*(.+)$`, "im").exec(block)?.[1]?.trim() ?? "";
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

