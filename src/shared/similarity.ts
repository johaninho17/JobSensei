// How alike two short texts are, shared by questions, coaching items, stories, and facts (its own module so the
// files that use it don't import each other).
const words = (value: string) => new Set(value.toLowerCase().replace(/[^a-z0-9 ]+/g, " ").split(/\s+/).filter((word) => word.length > 2));
/** How alike two questions are (shared words over all words), 0–1. Reviews shorten questions, so exact text rarely matches. */
export function questionSimilarity(a: string, b: string): number {
  const left = words(a);
  const right = words(b);
  if (!left.size || !right.size) return 0;
  const shared = [...left].filter((word) => right.has(word)).length;
  return shared / new Set([...left, ...right]).size;
}
