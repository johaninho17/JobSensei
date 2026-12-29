// What an interview round's question_bank.md already used. Shared, because the story bank page reads it as well as the
// interview pipeline (#800).
export const STORY_ID_PATTERN = /\bS\d+\b/g;

export interface QuestionBankUsage { questions: string[]; storyIds: string[]; reverseQuestions: string[] }

function sectionBody(markdown: string, heading: RegExp): string {
  const lines = markdown.replaceAll("\r\n", "\n").split("\n");
  const start = lines.findIndex((line) => /^##\s+/.test(line) && heading.test(line));
  if (start < 0) return "";
  const end = lines.findIndex((line, index) => index > start && /^##\s+/.test(line));
  return lines.slice(start + 1, end < 0 ? undefined : end).join("\n");
}

/** Questions, story IDs, and reverse questions a round already used (for no-overlap across rounds). */
export function questionBankUsage(markdown: string): QuestionBankUsage {
  const questions = [...markdown.matchAll(/^###\s+(?:Question|Gap|Follow-up)\s*\d*\s*[:.]\s*(.+)$/gim)].map((match) => match[1]!.trim());
  const storyIds = [...new Set([...markdown.matchAll(/\*\*(?:Proof|Real example):?\*\*:?\s*(.+)$/gim)]
    .flatMap((match) => [...match[1]!.matchAll(STORY_ID_PATTERN)].map((id) => id[0])))];
  const reverseQuestions = sectionBody(markdown, /questions to ask/i).split("\n")
    .map((line) => /^\s*(?:[-*]|\d+[.)])\s+(.+)$/.exec(line)?.[1]?.replace(/[*_"“”]/g, "").trim() ?? "")
    .filter((line) => line.length > 8);
  return { questions, storyIds, reverseQuestions };
}
