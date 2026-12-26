/** A skills line's parts, read one way everywhere. */

/** The line's label with its colon, in bold or plain, the closing marks before or after the colon. */
export const SKILLS_LABEL = /^\s*(?:[-*+]\s+)?(?:\*\*[^*]+:\s*\*\*|\*\*[^*]+\*\*\s*:|[^:*]{1,60}:)?\s*/;
const SEPARATOR = /\s*[,;|•·]\s*(?![^()]*\))/;

/** A skills line as its label, its skills, and what joins and ends them. */
export function splitSkills(line: string) {
  const start = SKILLS_LABEL.exec(line)?.[0] ?? "";
  const body = line.slice(start.length).trim();
  const mark = /[;|•·]/.exec(body.replace(/\([^)]*\)/g, ""))?.[0];
  return {
    start, end: body.endsWith(".") ? "." : "", joint: !mark ? ", " : mark === ";" ? "; " : ` ${mark} `,
    skills: body.replace(/\.$/, "").split(SEPARATOR).map((skill) => skill.replace(/^(?:and|&)\s+/i, "").trim()).filter(Boolean),
  };
}
export const joinSkills = ({ start, skills, joint, end }: ReturnType<typeof splitSkills>) => `${start}${skills.join(joint)}${end}`;
