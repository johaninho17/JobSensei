// Draws the check's reasons under the lines they are about (U208). Works on the finished, sanitized HTML of a document;
// every word it adds goes in as text, never as HTML.
import { linesOf, needsLook, type JobDocument, type JobLine } from "../shared/job-lines";
import { documentNotes, findingDocument, findingSentence, lineText, placeNotes, wholeNotes, type LineNote, type NoteDocument } from "../shared/line-notes";
import type { ApplicationValidationReport } from "../shared/schemas";
import { AGY_WROTE, lineChoices, type LineChoice } from "./line-card";


const CUT = 160;
const cut = (text: string) => { const plain = text.replace(/\*\*|__|`/g, ""); return plain.length > CUT ? `${plain.slice(0, CUT).replace(/\s+\S*$/, "")}…` : plain; };

function noteElement(page: Document, note: LineNote, tag: "span" | "p"): HTMLElement {
  const element = page.createElement(tag);
  element.className = `line-note${note.mustFix ? " is-fix" : ""}`;
  const lead = page.createElement("b");
  lead.textContent = note.done ? "" : note.sent ? "Note." : note.mustFix ? "To fix." : "To check.";
  element.append(lead, ` ${note.what}${note.says ? ` They say: ${cut(note.says)}` : note.todo ? ` ${note.todo}` : ""}`);
  for (const { label, value } of note.actions ?? []) {
    const button = page.createElement("button");
    button.type = "button";
    button.className = "btn-link";
    button.dataset.line = value;
    button.textContent = label;
    element.append(" ", button);
  }
  return element;
}

/** Marks the sentence itself when it sits in one piece of text, or else the whole line. */
function flag(page: Document, block: Element, note: LineNote): void {
  if (block.querySelector(".line-flag") && lineText(block.textContent ?? "") === lineText(note.sentence!)) return;
  const mark = page.createElement("span");
  mark.className = `line-flag${note.mustFix ? " is-fix" : ""}`;
  // A quote the check cut short names the whole line.
  const start = /(?:…|\.{3})$/.test(note.sentence!) ? null : note.sentence!.trim();
  const walker = page.createTreeWalker(block, 4 /* text */);
  for (let node = start === null ? null : walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
    if (node.parentElement?.closest(".line-note, .line-flag")) continue;
    const at = node.data.indexOf(start!);
    if (at < 0) continue;
    const range = page.createRange();
    range.setStart(node, at);
    range.setEnd(node, at + start!.length);
    range.surroundContents(mark);
    return;
  }
  if (block.querySelector(".line-flag")) return;
  mark.append(...[...block.childNodes].filter((child) => !(child instanceof Element && child.classList.contains("line-note"))));
  block.prepend(mark);
}

export function markLines(html: string, notes: LineNote[]): string {
  if (!notes.length) return html;
  const page = new DOMParser().parseFromString(html, "text/html");
  const blocks = [...page.body.querySelectorAll("li, p")].filter((block) => !block.querySelector("li, p"));
  const places = placeNotes(blocks.map((block) => block.textContent ?? ""), notes);
  notes.forEach((note, index) => { const block = blocks[places[index]!]; if (block && !note.done) flag(page, block, note); });
  // The reasons come after every mark is drawn, so a mark never swallows one.
  notes.forEach((note, index) => {
    const block = blocks[places[index]!];
    if (block && ![...block.querySelectorAll(".line-note")].some((other) => other.textContent?.includes(note.what))) block.append(noteElement(page, note, "span"));
  });
  const whole = wholeNotes(notes.filter((note) => !note.sentence));
  const moved = notes.filter((note, index) => note.sentence && !note.done && places[index] === -1).length;
  const top = page.createElement("div");
  top.className = "line-notes";
  for (const note of whole) top.append(noteElement(page, { ...note, what: note.count > 1 ? `${note.what} (${note.count})` : note.what }, "p"));
  if (moved) {
    const line = page.createElement("p");
    line.className = "line-note";
    line.textContent = `${moved === 1 ? "A line" : `${moved} lines`} the last check named ${moved === 1 ? "has" : "have"} changed since. Run the check again on the Evaluation page.`;
    top.append(line);
  }
  if (top.childElementCount) page.body.prepend(top);
  return page.body.innerHTML;
}

type Findings = ApplicationValidationReport["issues"];
const holds = (line: JobLine, sentence: string) => lineText(line.text).includes(lineText(sentence));

/** Findings still open: a warning about a line the person kept, put back or changed since is done (T12, U74). */
export function openFindings(findings: Findings, documents: Record<NoteDocument, JobDocument | null> | null): Findings {
  return findings.filter((finding) => {
    const document = findingDocument(finding);
    const sentence = findingSentence(finding);
    if (finding.severity === "error" || !document || !sentence) return true;
    const line = linesOf(documents?.[document] ?? null).find((candidate) => holds(candidate, sentence));
    return !line || needsLook(line);
  });
}

const ACTION_WORDS: Partial<Record<LineChoice, string>> = { keep: "Keep", back: "Use my base line", undoAgy: "Use the line from before Agy", useAgy: "Use Agy's line", takeOut: "Take it out" };
export const ASK_AGY = "ask";
/** The buttons under a line; the words themselves are changed with Edit. */
const actionsOf = (line: JobLine) => [...lineChoices(line).flatMap((choice) => ACTION_WORDS[choice] ? [{ label: ACTION_WORDS[choice], value: `${choice} ${line.id}` }] : []), { label: "Ask Agy to change it", value: `${ASK_AGY} ${line.id}` }];

/** The check's reasons for one document, with what can be done about each line, and lines that wait for a look without a finding. */
export function notesOf(findings: Findings, document: NoteDocument, lines: JobDocument | null, sent = false): LineNote[] {
  const all = linesOf(lines);
  const noted = new Set<string>();
  const notes = documentNotes(findings, document).map((note): LineNote => {
    const line = note.sentence ? all.find((candidate) => holds(candidate, note.sentence!)) : undefined;
    if (line) noted.add(line.id);
    const own = !note.sentence ? lines?.notes.find((candidate) => candidate.keep && candidate.what === note.what) : undefined;
    return { ...note, actions: sent ? [] : line ? actionsOf(line) : own ? [{ label: "Keep", value: `part ${own.keep}` }] : [] };
  });
  const waiting = all.filter((line) => needsLook(line) && !noted.has(line.id) && (!sent || line.beforeAgy))
    .map((line): LineNote => ({ sentence: line.text, mustFix: false, what: line.check ?? AGY_WROTE, todo: "", says: null, actions: actionsOf(line) }));
  // A line put in place of Agy's: the notice with Undo is gone after some seconds, this stays (#797).
  const back = sent ? [] : all.filter((line) => line.agysLine && !noted.has(line.id) && !needsLook(line))
    .map((line): LineNote => ({ sentence: line.text, done: true, mustFix: false, what: "Agy had another line here.", todo: "", says: null, actions: [{ label: ACTION_WORDS.useAgy!, value: `useAgy ${line.id}` }] }));
  return [...notes.map((note) => sent ? { ...note, mustFix: false, sent: true } : note), ...waiting, ...back];
}
