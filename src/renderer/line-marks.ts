// Draws the check's reasons under the lines they are about (U208). Works on the finished, sanitized HTML of a document;
// every word it adds goes in as text, never as HTML.
import { lineText, placeNotes, wholeNotes, type LineNote } from "../shared/line-notes";

const CUT = 160;
const cut = (text: string) => { const plain = text.replace(/\*\*|__|`/g, ""); return plain.length > CUT ? `${plain.slice(0, CUT).replace(/\s+\S*$/, "")}…` : plain; };

function noteElement(page: Document, note: LineNote, tag: "span" | "p"): HTMLElement {
  const element = page.createElement(tag);
  element.className = `line-note${note.mustFix ? " is-fix" : ""}`;
  const lead = page.createElement("b");
  lead.textContent = note.sent ? "Note." : note.mustFix ? "To fix." : "To check.";
  element.append(lead, ` ${note.what}${note.says ? ` They say: ${cut(note.says)}` : note.todo ? ` ${note.todo}` : ""}`);
  if (note.framing) {
    for (const [choice, label] of [["keep", "Keep"], ...(note.framing.canRevert ? [["revert", "Use my base line"]] : [])] as Array<[string, string]>) {
      const button = page.createElement("button");
      button.type = "button";
      button.className = "btn-link";
      button.dataset.framing = note.framing.text;
      button.dataset.choice = choice;
      button.textContent = label;
      element.append(" ", button);
    }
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
  notes.forEach((note, index) => { const block = blocks[places[index]!]; if (block) flag(page, block, note); });
  // The reasons come after every mark is drawn, so a mark never swallows one.
  notes.forEach((note, index) => {
    const block = blocks[places[index]!];
    if (block && ![...block.querySelectorAll(".line-note")].some((other) => other.textContent?.includes(note.what))) block.append(noteElement(page, note, "span"));
  });
  const whole = wholeNotes(notes.filter((note) => !note.sentence));
  const moved = notes.filter((note, index) => note.sentence && places[index] === -1).length;
  const top = page.createElement("div");
  top.className = "line-notes";
  for (const note of whole) top.append(noteElement(page, { ...note, what: note.count > 1 ? `${note.what} (${note.count})` : note.what }, "p"));
  if (moved) {
    const line = page.createElement("p");
    line.className = "line-note";
    line.textContent = `${moved === 1 ? "A line" : `${moved} lines`} the last check named ${moved === 1 ? "has" : "have"} changed since. Run the check again in Checks and fit.`;
    top.append(line);
  }
  if (top.childElementCount) page.body.prepend(top);
  return page.body.innerHTML;
}
