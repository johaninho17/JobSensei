// Parses interview round Markdown (question_bank.md, prep.md, story_bank.md) into structured cards for the interview view.
// Reads the current card format (pipeline SKILL "Question card": Say / Proof / Likely follow-up), the older
// Cues / Real example cards, and free-form banks. Say maps onto `cues` and Proof onto `example`.

export type CardKind = "question" | "gap" | "followup" | "ask";

export type InterviewCard = {
  id: string;
  kind: CardKind;
  question: string;
  why: string | null;
  /** Proof (or the older "Real example"). */
  example: string | null;
  /** Say points (or the older "Cues"). */
  cues: string[];
  /** The one question they will probably ask next, with its cue after "→". */
  followUp: string | null;
  approach: string[];
  landOn: string | null;
  careful: string | null;
  gap: string | null;
  closest: string | null;
  ramp: string | null;
  /** Anything else under the card (older banks: "Suggested answer" and STAR notes), as Markdown. */
  notes: string | null;
};

export type MarkdownSection = { title: string; body: string };

const FIELD_LINE = /^\s*(?:[-*]\s+)?\*\*([^*]+?):?\*\*:?\s*(.*)$/;

function plain(value: string): string {
  return value.replace(/\[([^\]]+)]\([^)]*\)/g, "$1").replace(/[*_`]/g, "").trim();
}

function sectionKind(title: string): CardKind {
  if (/gap/i.test(title)) return "gap";
  if (/follow/i.test(title)) return "followup";
  if (/ask|reverse/i.test(title)) return "ask";
  return "question";
}

function isNone(value: string | null): boolean {
  return !value || /^none\b|^n\/a\b|^—$/i.test(value.trim());
}

function splitCues(value: string): string[] {
  return value.split(/\s+·\s+|\s*;\s*|\s+\|\s+/).map(plain).filter(Boolean);
}

function splitSteps(value: string): string[] {
  const steps = value.split(/\s*(?:^|\s)\d+[).]\s+/).map(plain).filter(Boolean);
  return steps.length ? steps : [plain(value)];
}

/** Splits Markdown into `##` sections (title without the hashes, body below it). */
export function markdownSections(markdown: string): MarkdownSection[] {
  const sections: MarkdownSection[] = [];
  let current: MarkdownSection | null = null;
  for (const line of markdown.replaceAll("\r\n", "\n").split("\n")) {
    const heading = /^##\s+(.+?)\s*$/.exec(line);
    if (heading) {
      if (current) sections.push(current);
      current = { title: plain(heading[1]!), body: "" };
    } else if (current) {
      current.body += `${line}\n`;
    }
  }
  if (current) sections.push(current);
  return sections.map((section) => ({ ...section, body: section.body.trim() }));
}

/** Bullet or numbered list items in a Markdown block, as plain text. */
export function listItems(markdown: string): string[] {
  return markdown.split("\n")
    .map((line) => /^\s*(?:[-*]|\d+[.)])\s+(.+)$/.exec(line)?.[1])
    .filter((item): item is string => Boolean(item))
    .map(plain);
}

function emptyCard(id: string, kind: CardKind, question: string): InterviewCard {
  return { id, kind, question, why: null, example: null, cues: [], followUp: null, approach: [], landOn: null, careful: null, gap: null, closest: null, ramp: null, notes: null };
}

export function parseInterviewCards(markdown: string): InterviewCard[] {
  const cards: InterviewCard[] = [];
  const counts = new Map<CardKind, number>();
  const nextId = (kind: CardKind) => {
    const count = (counts.get(kind) ?? 0) + 1;
    counts.set(kind, count);
    return `${kind}-${count}`;
  };
  for (const section of markdownSections(markdown)) {
    const kind = sectionKind(section.title);
    const blocks = section.body.split(/\n(?=###\s+)/);
    for (const block of blocks) {
      const heading = /^###\s+(.+)$/m.exec(block);
      if (!heading) {
        // Questions to ask and follow-ups are often a plain list.
        if (kind === "ask" || kind === "followup") {
          for (const item of listItems(block)) if (!FIELD_LINE.test(item)) cards.push(emptyCard(nextId(kind), kind, item));
        }
        continue;
      }
      const question = plain(heading[1]!).replace(/^(?:question|gap|q)\s*\d+\s*[:.)-]\s*/i, "");
      const card = emptyCard(nextId(kind), kind, question);
      const notes: string[] = [];
      let lastField: string | null = null;
      for (const line of block.split("\n").slice(block.split("\n").indexOf(heading[0]) + 1)) {
        const field = FIELD_LINE.exec(line);
        if (field) {
          const label = field[1]!.trim().toLowerCase();
          const value = field[2]!.trim();
          lastField = label;
          if (/^why they ask$|^what it tests$|^why$/.test(label)) card.why = plain(value);
          else if (/^proof$|^real example$|^example$|^story$/.test(label)) card.example = isNone(value) ? null : plain(value);
          else if (/^say$|^cues?$/.test(label)) card.cues = splitCues(value);
          else if (/^likely follow-up$|^follow-up$/.test(label)) card.followUp = plain(value);
          else if (/^your approach$|^approach$/.test(label)) card.approach = splitSteps(value);
          else if (/^land on$/.test(label)) card.landOn = plain(value);
          else if (/^careful$|^watch out$/.test(label)) card.careful = plain(value);
          else if (/^gap$/.test(label)) card.gap = plain(value);
          else if (/^closest real experience$/.test(label)) card.closest = plain(value);
          else if (/^ramp plan$/.test(label)) card.ramp = plain(value);
          else { lastField = null; notes.push(line); }
          continue;
        }
        if (line.trim() && lastField === null) notes.push(line);
        else if (line.trim()) notes.push(line);
      }
      const noteText = notes.join("\n").trim();
      card.notes = noteText || null;
      cards.push(card);
    }
  }
  return cards;
}

/** A card's notes as read: no divider lines, and no evidence line that holds only file paths and IDs. */
export function readableNotes(notes: string): string {
  return notes.split("\n").filter((line) => {
    if (/^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/.test(line)) return false;
    const list = /^\s*(?:[-*]\s+)?\**(?:evidence|sources?)(?:\s+ids?)?\s*:?\**\s*:?(.*)$/i.exec(line);
    if (!list) return true;
    const words = list[1]!.replace(/`[^`]*`/g, "").replace(/[\w./-]+\.(?:md|json|docx|pdf)(?:#[\w-]+)?/gi, "").replace(/\b[a-z][\w-]*(?::[\w.-]+)+/gi, "");
    return /[a-z0-9]/i.test(words);
  }).join("\n").trim();
}

/** Story titles by ID from `profile/story_bank.md` headings like `## S2 · Partner launch`. */
export function storyTitles(markdown: string): Record<string, string> {
  const titles: Record<string, string> = {};
  for (const match of markdown.matchAll(/^##\s+(S\d+)\b\s*[·:—–-]?\s*(.*)$/gm)) titles[match[1]!] = plain(match[2] ?? "");
  return titles;
}

/** Story and evidence IDs pulled out of display text, so the view shows plain words (IDs go in a tooltip). */
export function splitIds(value: string): { text: string; ids: string[] } {
  const ids: string[] = [];
  const text = value
    .replace(/\s*\(([^()]*)\)\s*\.?$/, (whole, inner: string) => {
      const found = inner.split(/[,;\s]+/).filter((part) => /^S\d+$|^[a-z][a-z0-9-]*(?::[a-z0-9][a-z0-9.+-]*){2,}$/i.test(part));
      if (!found.length) return whole;
      ids.push(...found);
      return "";
    })
    .replace(/`?\b[a-z][a-z0-9-]*(?::[a-z0-9][a-z0-9.+-]*){2,}\b`?/gi, (id) => { ids.push(id.replace(/`/g, "")); return ""; })
    .replace(/^(S\d+)\s*·\s*/, (_whole, id: string) => { ids.push(id); return ""; })
    .replace(/\(\s*[,;]*\s*\)/g, "")
    .replace(/^[\s·,;:-]+|[\s·,;:-]+$/g, "")
    .replace(/\s{2,}/g, " ")
    .replace(/\s+([.,;:])/g, "$1")
    .trim();
  return { text, ids: [...new Set(ids)] };
}

/** The question `move` places on in the list; the ends hold, so ±Infinity is the first or last. */
export function stepId(ids: string[], currentId: string, move: number): string {
  return ids[Math.max(0, Math.min(ids.length - 1, ids.indexOf(currentId) + move))] ?? currentId;
}

/** Cards from the round's checked `question_bank.json` (#307): the same card fields, read from data, not Markdown. */
export function cardsFromBank(bank: import("../shared/question-bank").QuestionBank): InterviewCard[] {
  const asked = (question: string) => /[?]$/.test(question) ? question : `${question.replace(/[.!]+$/, "")}?`;
  const cited = (fact: { text: string; ids: string[] }) => fact.ids.length ? `${fact.text} (${fact.ids.join(", ")})` : fact.text;
  return [
    ...bank.primary.map((card, index): InterviewCard => ({
      ...emptyCard(`question-${index + 1}`, "question", asked(card.question)),
      why: card.whyTheyAsk, cues: card.say, example: card.proof ? cited(card.proof) : null, approach: card.approach ?? [],
      followUp: card.followUp ? `${asked(card.followUp.question)} → ${card.followUp.cue}` : null, landOn: card.landOn, careful: card.careful ?? null,
    })),
    ...bank.gaps.map((gap, index): InterviewCard => ({
      ...emptyCard(`gap-${index + 1}`, "gap", asked(gap.question)),
      gap: gap.gap, closest: cited(gap.closestExperience), ramp: gap.rampPlan, landOn: gap.landOn,
    })),
    ...bank.questionsToAsk.map((question, index) => emptyCard(`ask-${index + 1}`, "ask", asked(question))),
  ];
}
