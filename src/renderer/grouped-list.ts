// Keeping the person's place in a list whose rows open, close, or leave (U229).

/** The row to stand on after `id` left the list: the one that took its place, else the last one; null when none is left. */
export function rowAfter(before: string[], after: string[], id: string): string | null {
  if (after.includes(id)) return id;
  const left = new Set(after);
  const at = before.indexOf(id);
  if (at < 0) return null;
  return before.slice(at + 1).find((row) => left.has(row)) ?? before.slice(0, at).reverse().find((row) => left.has(row)) ?? null;
}
