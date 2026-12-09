// The candidate's never-say rules (context/denylist.md, parsed into the evidence snapshot) are checked the same way
// for every text the app sends out: resume, cover letter, application answers, and interview prep (#403).

export type DenylistRule = { ruleId: string; blockedClaim: string; safeHandling: string };

const normalize = (value: string) => value.replaceAll("\\-", "-").replace(/[*_`#|]/g, "").replace(/\s+/g, " ").trim().toLowerCase();

/** Rules whose blocked wording appears in the text. Very short entries are skipped: they would match inside other words. */
export function denylistHits(text: string, rules: readonly DenylistRule[] = []): DenylistRule[] {
  const normalized = normalize(text);
  return rules.filter((rule) => {
    const blocked = normalize(rule.blockedClaim);
    return blocked.length >= 12 && normalized.includes(blocked);
  });
}

/** One prompt line per rule: what never to say and what to do instead. */
export function denylistPromptLines(rules: readonly DenylistRule[] = []): string[] {
  return rules.map((rule) => `- Never say "${rule.blockedClaim}". ${rule.safeHandling}`);
}
