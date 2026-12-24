// What the finalizer puts back on a tailored resume (#574, ledger R15): a skills line that only changed order. It never
// judges a bullet: merged, split and rewritten ones look alike to it, and undoing a good one loses true content.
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
