// Compare with base (#839): the base document's page and the job's page, each with the words the other doesn't have
// marked. Works on the HTML the PDFs are printed from, so both sides look exactly like the finished pages.
import { bulletSimilarity } from "./resume-changes";

type Word = { block: number; key: string; item: string; start: number; end: number; marked: boolean };
type Block = { tag: string; start: number; end: number; text: string; list: boolean; words: Word[]; skipped: boolean };

const BLOCK = /<(p|li|h[1-6]|blockquote)(?: [^>]*)?>([\s\S]*?)<\/\1>/g;
/** Less alike than this, two blocks are not one block reworded. */
const REWORDED = 0.3;
const LIST_ITEMS = 5;
const keyOf = (word: string) => word.replace(/&(?:amp|lt|gt|quot);/g, "").toLowerCase().replace(/[^\p{L}\p{N}%$+#]/gu, "");

function blocksOf(html: string): Block[] {
  return [...html.matchAll(BLOCK)].map((match, index) => {
    const from = match.index + match[0].indexOf(">") + 1;
    const words: Word[] = [];
    for (const piece of match[2]!.matchAll(/<[^>]*>|[^\s<]+/g)) {
      if (piece[0].startsWith("<")) continue;
      words.push({ block: index, key: keyOf(piece[0]), item: "", start: from + piece.index, end: from + piece.index + piece[0].length, marked: false });
    }
    // The parts of a skills line, between its commas: moving one is no change.
    const list = words.filter((word) => /,$/.test(html.slice(word.start, word.end))).length >= LIST_ITEMS - 1 && match[1] === "p";
    if (list) {
      let open: Word[] = [];
      const close = () => { const item = open.map((word) => word.key).join(" ").trim(); for (const word of open) word.item = item; open = []; };
      for (const word of words) { open.push(word); if (/[,:.]$/.test(html.slice(word.start, word.end))) close(); }
      close();
    }
    return { tag: match[1]!, start: from, end: from + match[2]!.length, text: match[2]!.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim(), list, words, skipped: false };
  });
}

/** Marks the words of two paired blocks that the other lacks (longest common run of words). */
function markPair(a: Word[], b: Word[]): void {
  const table = Array.from({ length: a.length + 1 }, () => new Uint16Array(b.length + 1));
  for (let i = a.length - 1; i >= 0; i -= 1) for (let j = b.length - 1; j >= 0; j -= 1) table[i]![j] = a[i]!.key === b[j]!.key ? table[i + 1]![j + 1]! + 1 : Math.max(table[i + 1]![j]!, table[i]![j + 1]!);
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i]!.key === b[j]!.key) { i += 1; j += 1; }
    else if (j >= b.length || (i < a.length && table[i + 1]![j]! >= table[i]![j + 1]!)) a[i++]!.marked = true;
    else b[j++]!.marked = true;
  }
}

function withMarks(html: string, blocks: Block[]): string {
  let out = "";
  let at = 0;
  let last: Word | null = null;
  for (const word of blocks.flatMap((block) => block.words).filter((entry) => entry.marked)) {
    const between = html.slice(at, word.start);
    // Neighbouring marked words are one mark, unless a tag stands between them.
    if (last && last.block === word.block && /^\s+$/.test(between)) out = `${out.slice(0, -"</mark>".length)}${between}`;
    else out += `${between}<mark>`;
    out += `${html.slice(word.start, word.end)}</mark>`;
    at = word.end;
    last = word;
  }
  return out + html.slice(at);
}

/** Both pages with their differing words in <mark>, and how many blocks differ. `letter`: what stands above the greeting is not compared. */
export function markDifferences(baseHtml: string, draftHtml: string, letter = false): { base: string; draft: string; changed: number } {
  const base = blocksOf(baseHtml);
  const draft = blocksOf(draftHtml);
  if (letter) for (const blocks of [base, draft]) {
    const greeting = blocks.findIndex((block) => /^(?:dear|hello|hi)\b/i.test(block.text));
    blocks.forEach((block, index) => { block.skipped = index < greeting; });
  }
  const same = (block: Block) => block.words.map((word) => word.key).join(" ").replace(/\s+/g, " ").trim();
  const pairs = new Map<Block, Block>();
  const free = new Set(base.filter((block) => !block.skipped));
  const open = draft.filter((block) => !block.skipped);
  for (const block of open) for (const other of free) if (same(other) === same(block)) { pairs.set(block, other); free.delete(other); break; }
  for (const block of open) {
    if (pairs.has(block)) continue;
    let best: Block | null = null;
    let score = REWORDED;
    for (const other of free) { const alike = other.tag === block.tag ? bulletSimilarity(other.text, block.text) : 0; if (alike >= score) { score = alike; best = other; } }
    if (best) { pairs.set(block, best); free.delete(best); }
  }
  const items = (blocks: Block[]) => new Set(blocks.filter((block) => block.list).flatMap((block) => block.words.map((word) => word.item)));
  const [baseItems, draftItems] = [items(base), items(draft)];
  for (const block of open) {
    const other = pairs.get(block);
    if (!other) { if (block.list) markItems(block, baseItems); else for (const word of block.words) word.marked = true; }
    else if (block.list && other.list) { markItems(block, baseItems); markItems(other, draftItems); }
    else markPair(other.words, block.words);
  }
  for (const block of free) if (block.list) markItems(block, draftItems); else for (const word of block.words) word.marked = true;
  for (const block of [...base, ...draft]) for (const word of block.words) if (!word.key) word.marked = false;
  const differs = (block: Block) => block.words.some((word) => word.marked);
  const changed = open.filter((block) => differs(block) || (pairs.has(block) && differs(pairs.get(block)!))).length + [...free].filter(differs).length;
  return { base: withMarks(baseHtml, base), draft: withMarks(draftHtml, draft), changed };
}

function markItems(block: Block, others: Set<string>): void {
  for (const word of block.words) word.marked = !others.has(word.item);
}
