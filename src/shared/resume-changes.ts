// What changed (#351): the tailored resume compared with the base resume the draft started from (the snapshot's
// canonical baseline), bullet by bullet, so surgical tailoring (R1) can be checked without reading both documents.

export type WordPart = { text: string; change: "same" | "added" | "removed" };
export type BulletChange =
  | { state: "unchanged"; text: string }
  | { state: "reworded"; text: string; before: string; words: WordPart[] }
  | { state: "added"; text: string }
  | { state: "removed"; text: string };
/** One section to compare. `exact` lines (contact, job headings, education) come first, and any difference in them counts. */
export type ComparedSection = { name: string; exact?: string[]; lines: string[] };
export type ResumeSection = { name: string; changes: BulletChange[] };
export type ResumeChanges = { sections: ResumeSection[]; changed: number };

const plain = (value: string) => value.replace(/\*\*|__|`/g, "").replace(/\s+/g, " ").trim();
const key = (value: string) => plain(value).toLowerCase().replace(/[^a-z0-9%$]+/g, " ").trim();
const tokens = (value: string) => new Set(key(value).split(" ").filter((word) => word.length > 2));

/** Shared words over all words: how alike two bullets are. */
export function bulletSimilarity(a: string, b: string): number {
  const left = tokens(a);
  const right = tokens(b);
  if (!left.size || !right.size) return 0;
  let shared = 0;
  for (const word of left) if (right.has(word)) shared += 1;
  return shared / (left.size + right.size - shared);
}

/** A bullet this alike to a base bullet is that bullet reworded; less alike is a new bullet. */
const REWORDED = 0.3;

/** Word-level difference (longest common subsequence over words, punctuation kept with its word). */
export function wordDiff(before: string, after: string): WordPart[] {
  const a = plain(before).split(" ").filter(Boolean);
  const b = plain(after).split(" ").filter(Boolean);
  const norm = (word: string) => word.toLowerCase().replace(/[^a-z0-9%$]/g, "");
  const table = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i -= 1) for (let j = b.length - 1; j >= 0; j -= 1) {
    table[i]![j] = norm(a[i]!) === norm(b[j]!) ? table[i + 1]![j + 1]! + 1 : Math.max(table[i + 1]![j]!, table[i]![j + 1]!);
  }
  const parts: WordPart[] = [];
  const push = (text: string, change: WordPart["change"]) => {
    const last = parts.at(-1);
    if (last && last.change === change) last.text += ` ${text}`; else parts.push({ text, change });
  };
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (norm(a[i]!) === norm(b[j]!)) { push(b[j]!, "same"); i += 1; j += 1; }
    else if (table[i + 1]![j]! >= table[i]![j + 1]!) { push(a[i]!, "removed"); i += 1; }
    else { push(b[j]!, "added"); j += 1; }
  }
  while (i < a.length) push(a[i++]!, "removed");
  while (j < b.length) push(b[j++]!, "added");
  return parts;
}

/**
 * One section's bullets against the base's: the same text is unchanged; otherwise each tailored bullet takes the most
 * alike unpaired base bullet (reworded) or is added; base bullets left unpaired were removed. Tailored order is kept,
 * and a removed bullet shows where it stood in the base.
 */
export function compareBullets(base: string[], tailored: string[], same: (value: string) => string = key): BulletChange[] {
  const used = new Set<number>();
  const pairs = new Map<number, number>();
  tailored.forEach((line, index) => {
    const match = base.findIndex((candidate, at) => !used.has(at) && same(candidate) === same(line));
    if (match >= 0) { used.add(match); pairs.set(index, match); }
  });
  tailored.forEach((line, index) => {
    if (pairs.has(index)) return;
    let best = -1;
    let score = REWORDED;
    base.forEach((candidate, at) => {
      if (used.has(at)) return;
      const similarity = bulletSimilarity(candidate, line);
      if (similarity >= score) { score = similarity; best = at; }
    });
    if (best >= 0) { used.add(best); pairs.set(index, best); }
  });
  const out: Array<BulletChange & { order: number }> = tailored.map((line, index) => {
    const at = pairs.get(index);
    const text = plain(line);
    if (at === undefined) return { state: "added", text, order: index };
    const before = plain(base[at]!);
    return same(before) === same(line) ? { state: "unchanged", text, order: index } : { state: "reworded", text, before, words: wordDiff(before, line), order: index };
  });
  // A removed bullet sits after the tailored bullet that took the base bullet before it.
  base.forEach((line, at) => {
    if (used.has(at)) return;
    const previous = [...pairs.entries()].filter(([, baseAt]) => baseAt < at).map(([index]) => index);
    out.push({ state: "removed", text: plain(line), order: (previous.length ? Math.max(...previous) : -1) + 0.5 });
  });
  return out.sort((left, right) => left.order - right.order).map(({ order: _order, ...change }) => change as BulletChange);
}

export function compareResume(base: ComparedSection[], tailored: ComparedSection[]): ResumeChanges {
  const sections: ResumeSection[] = [];
  const used = new Set<number>();
  for (const [index, section] of tailored.entries()) {
    // Roles line up by position; the canonical check keeps employer order, so a name match is the fallback.
    let at = base[index] && key(base[index]!.name) === key(section.name) && !used.has(index) ? index : base.findIndex((candidate, position) => !used.has(position) && key(candidate.name) === key(section.name));
    if (at < 0 && base[index] && !used.has(index)) at = index;
    if (at >= 0) used.add(at);
    sections.push({ name: section.name, changes: [...compareBullets(at >= 0 ? base[at]!.exact ?? [] : [], section.exact ?? [], plain), ...compareBullets(at >= 0 ? base[at]!.lines : [], section.lines)] });
  }
  base.forEach((section, at) => { if (!used.has(at)) sections.push({ name: section.name, changes: [...section.exact ?? [], ...section.lines].map((text) => ({ state: "removed", text: plain(text) })) }); });
  return { sections, changed: sections.reduce((total, section) => total + section.changes.filter((change) => change.state !== "unchanged").length, 0) };
}
