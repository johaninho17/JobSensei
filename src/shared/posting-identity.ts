/**
 * Which posting a job is (owner of this rule, #456). A job is its posting, not its company and title: a company can
 * post the same title again months later with another location, pay, or team, and that is a new job. Two postings are
 * the same when their boards' posting IDs (or links) match; without a link on both sides, when their text is nearly
 * the same.
 */

/** The board's posting ID for a link (Ashby, Lever, Greenhouse), else the link without its apply suffix. */
export function postingKey(url: string | null | undefined): string | null {
  if (!url || !/^https?:\/\//i.test(url)) return null;
  try {
    const link = new URL(url);
    const uuid = link.pathname.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i)?.[0] ?? link.searchParams.get("ashby_jid");
    if (uuid) return `id:${uuid.toLowerCase()}`;
    const greenhouse = link.searchParams.get("gh_jid") ?? (/greenhouse\.io$/i.test(link.hostname) ? link.pathname.match(/\/jobs\/(\d+)/)?.[1] : null);
    if (greenhouse) return `gh:${greenhouse}`;
    return `${link.hostname.replace(/^www\./, "")}${link.pathname.replace(/\/(apply|application)\/?$/i, "").replace(/\/+$/, "")}`.toLowerCase();
  } catch { return null; }
}

/** The link a saved posting names on its Source line. */
export function postingSource(markdown: string): string | null {
  return markdown.match(/^\*\*Source:\*\*\s*(\S+)/m)?.[1] ?? null;
}

const words = (markdown: string) => new Set(markdown.replace(/^[\s\S]*?\*\*Source:\*\*[^\n]*\n/, "").toLowerCase().match(/[a-z0-9$]+/g) ?? []);

/** Share of words two postings have in common (0–1). */
export function postingTextSimilarity(a: string, b: string): number {
  const left = words(a), right = words(b);
  if (!left.size || !right.size) return 0;
  let shared = 0;
  for (const word of left) if (right.has(word)) shared += 1;
  return shared / Math.max(left.size, right.size);
}

/** Same posting: matching board IDs or links when both have one; otherwise nearly the same text. */
export function samePosting(a: { url?: string | null; markdown: string }, b: { url?: string | null; markdown: string }): boolean {
  const left = postingKey(a.url ?? postingSource(a.markdown));
  const right = postingKey(b.url ?? postingSource(b.markdown));
  if (left && right) return left === right;
  return postingTextSimilarity(a.markdown, b.markdown) >= 0.95;
}
