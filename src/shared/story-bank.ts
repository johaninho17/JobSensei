// Parsers for the candidate's interview banks (profile/story_bank.md, profile/interview_voice.md). Shared so the
// application pipeline (cover letters, answers, #382) and interview prep read them the same way.
export const EVIDENCE_ID_PATTERN = /\b[a-z][a-z0-9-]*(?::[a-z0-9][a-z0-9.+-]*){2,}\b/gi;

export interface Story {
  id: string;
  title: string;
  themes: string[];
  evidenceIds: string[];
  cues: string[];
  framingLimit: string;
}

/**
 * Story bank format (`data/profile/story_bank.md`):
 *   ## S1 · <title>
 *   - Themes: ownership, hard customer
 *   - Evidence: context:a:b, context:c:d
 *   - Cues: short cue · short cue · short cue
 *   - Framing limit: how strongly it can be told without inventing anything
 */
export function parseStoryBank(markdown: string): Story[] {
  const stories: Story[] = [];
  for (const block of markdown.replaceAll("\r\n", "\n").split(/\n(?=##\s+S\d{1,2}\b)/)) {
    const heading = /^##\s+(S\d{1,2})\b\s*[·:—–-]?\s*(.*)$/m.exec(block);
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
    });
  }
  return stories;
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

/** Interview voice format (`data/profile/interview_voice.md`): `## Delivery fixes`, `## Phrases I use`, `## How I structure answers`. */
export function parseInterviewVoice(markdown: string): InterviewVoice {
  return {
    deliveryFixes: bulletsUnder(markdown, /delivery fixes/i).slice(0, 5),
    phrases: bulletsUnder(markdown, /phrases/i).slice(0, 12),
    structure: bulletsUnder(markdown, /structure/i).slice(0, 4),
  };
}

