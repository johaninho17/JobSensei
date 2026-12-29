// Who the pages speak about (#718). The regular app speaks to the applicant: "your files". In the Recruiter Edition the
// reader is the recruiter and the applicant is someone else: "their files". Each sentence stays written once, as the
// regular app says it; this changes only the words that name the applicant's own things. Set at start (main.ts via
// currentEdition, and src/renderer/main.tsx).

let others = false;
export function setWritesForOthers(on: boolean): void { others = on; }

const THEIRS = /\b([Yy])our(?= (?:(?:base|career|own) )?(?:resume|letter|document|files|evidence|application|facts)\b| interview with\b| old | jobs than\b| regular work\b)/g;

/** A sentence about the applicant's things, for whoever is reading. Quoted lines (“…”) stay as written. */
export function theirWords(text: string): string {
  if (!others) return text;
  return text.split(/(“[^”]*”)/).map((part) => part.startsWith("“") ? part : part.replace(THEIRS, (_match, y: string) => y === "Y" ? "Their" : "their").replace(/\bbefore you apply\b/g, "before they apply").replace(/\bDay you applied\b/g, "Day they applied")).join("");
}
