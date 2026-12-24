// What the finalizer mends on a tailored resume (#574, #612, ledger R15): base skills dropped without need, skills that
// were only studied, duties copied as skills, and a skills line that only changed order. It never
// judges a bullet: merged, split and rewritten ones look alike to it, and undoing a good one loses true content.
import type { EvidenceSnapshot, PostingKeyword } from "../src/shared/schemas";
import { abbreviates, baseText, copiedDuty, namesTerm, postingText, sameTerm, usableRows } from "./keyword-check";

type Line = { text: string; evidenceIds: string[] };

const plain = (value: string) => value.replaceAll("\\-", "-").replace(/[*_`#|]/g, "").replace(/\s+/g, " ").trim().toLowerCase().replace(/\.$/, "");
const label = (line: string) => /^([^:]{1,60}):/.exec(plain(line))?.[1]?.trim() ?? "";
const items = (line: string) => plain(line).replace(/^[^:]{1,60}:\s*/, "").split(/\s*[,;]\s*(?![^()]*\))/).map((item) => item.replace(/\(([^)]*)\)/g, (_, inside: string) => `(${inside.split(/\s*[,;]\s*/).sort().join(", ")})`)).filter(Boolean).sort().join("\n");

/** Skills lines that hold the base line's items in another order go back to the base line, and so does the order of the lines. */
export function restoreSkillOrder<L extends Line>(lines: L[], baseLines: string[]): { lines: L[]; putBack: string[] } {
  const putBack: string[] = [];
  const restored = lines.map((line) => {
    const base = baseLines.find((candidate) => label(candidate) === label(line.text) && items(candidate) === items(line.text));
    if (!base || plain(base) === plain(line.text)) return line;
    putBack.push(`Skills line "${label(line.text) || "skills"}" only changed order, so the base resume's order is back.`);
    return { ...line, text: base };
  });
  const place = (line: Line) => baseLines.findIndex((base) => plain(base) === plain(line.text));
  const places = restored.map(place);
  if (places.some((at) => at < 0) || places.every((at, index) => index === 0 || at > places[index - 1]!)) return { lines: restored, putBack };
  putBack.push("The skills lines only changed order, so the base resume's order is back.");
  return { lines: [...restored].sort((a, b) => place(a) - place(b)), putBack };
}

const LABEL = /^\s*(?:[-*+]\s+)?(?:\*\*[^*]+:\*\*|\*\*[^*]+\*\*:|[^:*]{1,60}:)?\s*/;
const SEPARATOR = /\s*[,;|•·]\s*(?![^()]*\))/;
/** A skills line as its label, its skills, and what joins and ends them. */
function split(line: string) {
  const start = LABEL.exec(line)?.[0] ?? "";
  const body = line.slice(start.length).trim();
  const mark = /[;|•·]/.exec(body.replace(/\([^)]*\)/g, ""))?.[0];
  return {
    start, end: body.endsWith(".") ? "." : "", joint: !mark ? ", " : mark === ";" ? "; " : ` ${mark} `,
    skills: body.replace(/\.$/, "").split(SEPARATOR).map((skill) => skill.replace(/^(?:and|&)\s+/i, "").trim()).filter(Boolean),
  };
}
const join = ({ start, skills, joint, end }: ReturnType<typeof split>) => `${start}${skills.join(joint)}${end}`;
/** The names inside one skill: "Excel (VLOOKUP, pivot tables)" is three. */
const names = (skill: string) => skill.split(/[(),;/]/).map((name) => name.trim()).filter(Boolean);

/** Marks a skill Agy lists as only studied, unless the base resume names it: "Excel (studied)", "Excel (SQL, studied)". */
function markStudied(skill: string, keywords: PostingKeyword[], base: string): string {
  const studied = keywords.filter(({ term, status }) => status === "studied" && namesTerm(skill, term) && !namesTerm(base, term)
    && !keywords.some((other) => other.status === "backed" && sameTerm(other.term, term)));
  if (!studied.length || /\bstudied\b/i.test(skill)) return skill;
  return skill.endsWith(")") ? skill.replace(/\)$/, ", studied)") : `${skill} (studied)`;
}

/**
 * Mends the skills lines against the base resume and the posting (#612). A duty copied from the posting goes, a skill
 * that was only studied is marked, and a base skill comes back when the posting names it, when the resume no longer
 * says it anywhere, or when its line still has room at the base's length.
 */
export function mendSkills<L extends Line>(lines: L[], bullets: string[], snapshot: EvidenceSnapshot, keywords: PostingKeyword[] = []): { lines: Array<L | Line>; notes: string[] } {
  const baseLines = snapshot.canonicalResume?.originalSkillsLines ?? [];
  const [posting, base] = [postingText(snapshot), baseText(snapshot)];
  const [duties, marked, back]: string[][] = [[], [], []];
  const mended: Array<Line & { parts: ReturnType<typeof split> }> = lines.map((line) => {
    const parts = split(line.text);
    const skills = parts.skills.filter((skill) => !copiedDuty(skill, posting) || namesTerm(base, skill) || !duties.push(skill)).map((skill) => {
      const now = markStudied(skill, keywords, base);
      if (now !== skill) marked.push(skill);
      return now;
    });
    const changed = skills.length !== parts.skills.length || skills.some((skill, at) => skill !== parts.skills[at]);
    return { ...line, parts: { ...parts, skills }, text: changed ? join({ ...parts, skills }) : line.text };
  });
  const listed = () => mended.flatMap(({ parts }) => parts.skills);
  const says = (skill: string) => names(skill).every((name) => listed().some((other) => namesTerm(other, name) || abbreviates(name, other)));
  const length = (all: string[]) => all.join("").length;
  baseLines.forEach((baseLine, index) => {
    const parts = split(baseLine);
    const row = usableRows(snapshot).find(({ evidenceId }) => evidenceId === `base:skills:${index + 1}`)?.evidenceId;
    const named = label(baseLine);
    // The line with the base's label, or the one in its place when Agy gave it another name.
    let target = named
      ? mended.find(({ text }) => label(text) === named) ?? (mended.length === baseLines.length && !baseLines.some((other) => label(other) === label(mended[index]!.text)) ? mended[index] : undefined)
      : baseLines.length === 1 ? mended[0] : undefined;
    const dropped = parts.skills.filter((skill) => !says(skill));
    // What must come back goes first, so a skill that only fits never takes its room.
    const needed = (skill: string) => names(skill).some((name) => namesTerm(posting, name)) || !names(skill).every((name) => bullets.some((bullet) => namesTerm(bullet, name)));
    for (const skill of [...dropped.filter(needed), ...dropped.filter((item) => !needed(item))]) {
      // A shorter name Agy wrote for it ("Excel" for "Microsoft Excel") makes way for the base's own.
      const shorter = target?.parts.skills.findIndex((other) => namesTerm(skill, other) && !namesTerm(base.replaceAll(skill, ""), other)) ?? -1;
      const skills = !target ? [skill] : shorter >= 0 ? target.parts.skills.map((other, at) => at === shorter ? skill : other) : [...target.parts.skills, skill];
      const text = join({ ...(target?.parts ?? parts), skills });
      const fits = target ? text.length <= baseLine.length : length([...mended.map((line) => line.text), text]) <= length(baseLines);
      if (!needed(skill) && !fits) continue;
      back.push(skill);
      if (target) {
        Object.assign(target, { text, parts: { ...target.parts, skills }, evidenceIds: [...new Set([...target.evidenceIds, ...(row ? [row] : [])])] });
      } else {
        target = { text, parts: { ...parts, skills }, evidenceIds: row ? [row] : mended[0]?.evidenceIds ?? [] };
        mended.splice(index, 0, target);
      }
    }
  });
  const notes = [
    ...duties.length ? [`Left out of the skills, because it is a duty copied from the posting: ${duties.join(", ")}.`] : [],
    ...marked.length ? [`Marked as studied, not used at work: ${marked.join(", ")}.`] : [],
    ...back.length ? [`Put back skills from your base resume: ${back.join(", ")}.`] : [],
  ];
  return { lines: mended.filter(({ parts }) => parts.skills.length).map(({ parts: _, ...line }) => line), notes };
}
