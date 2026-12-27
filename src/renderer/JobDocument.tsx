// The resume or letter of a job, line by line (U229): each line is a LineCard with its reason and its choices, what is
// about the whole document stands above it, and what the base document had and this one leaves out below it.
import type { ResumeChanges, BulletChange } from "../shared/resume-changes";
import { linesOf, type DocumentNote, type JobBlock, type JobDocument as JobDocumentData, type JobLine } from "../shared/job-lines";
import type { NoteDocument } from "../shared/line-notes";
import { plural } from "./app-shared";
import { LineCard } from "./LineCard";
import { sourceLine, type LineChoice } from "./line-card";
import { SourceMark } from "./StageMark";
import { markdownHtml } from "./markdown";
import { EmptyLine } from "./States";
import { readSession, writeSession } from "./ui-state";
import { theirWords } from "../shared/whose";

export const draftKeyOf = (jobId: string, lineId: string) => `job:${jobId}:line:${lineId}`;

/**
 * Lines are known by their place in the file, so taking one out moves the ones after it. Words being typed go with the
 * line they were typed for. True when any moved.
 */
export function rehome(jobId: string, before: JobLine[], after: JobLine[]): boolean {
  const typed = before.map((line) => draftKeyOf(jobId, line.id)).flatMap((key) => {
    const from = readSession<string | null>(`${key}:from`);
    return from ? [{ key, from, draft: readSession<string>(key) ?? "" }] : [];
  });
  const moves = typed.flatMap((entry) => {
    if (after.some((line) => draftKeyOf(jobId, line.id) === entry.key && line.text === entry.from)) return [];
    const now = after.find((line) => line.text === entry.from);
    return now ? [{ ...entry, to: draftKeyOf(jobId, now.id) }] : [];
  });
  for (const { key } of moves) { writeSession(key, ""); writeSession(`${key}:from`, null); }
  for (const { to, from, draft } of moves) { writeSession(to, draft); writeSession(`${to}:from`, from); }
  return moves.length > 0;
}

/** A section's title is a bold line in the file ("SKILLS"); a screen reader hears it as a heading. The name at the top is none. */
export function sectionHeadings(html: string, top: boolean): string {
  return html.replace(/<p>(<strong>(?:[A-Z]{3,}\b|(?:Summary|Profile|Skills|Experience|Education|Projects|Certifications)\b)[^<]*<\/strong><\/p>)/g, (found, rest: string, at: number) => top && at === 0 ? found : `<p role="heading" aria-level="2">${rest}`);
}

export function JobDocumentView({ jobId, name, document, epoch, marked, changed, workingOn, onPick, onChoose, onKeepPart, onAskAgy, onStop, onEdit }: {
  jobId: string;
  name: NoteDocument;
  document: JobDocumentData;
  /** Goes up when typed words moved to another line, so the cards read them again. */
  epoch: number;
  /** The lines the person chose, or that go with the request they chose. */
  marked: string[];
  changed: string[];
  /** The state of Agy's request about a line, or null when it has none. */
  workingOn: (line: JobLine) => { id: string; says: string } | null;
  onPick: (id: string | null) => void;
  onChoose: (line: JobLine, choice: LineChoice, text?: string) => Promise<void>;
  onKeepPart: (part: string) => void;
  onAskAgy: (line: JobLine, typed: string) => void;
  onStop: (line: JobLine, id: string) => void;
  onEdit: () => void;
}) {
  const card = ({ line }: Extract<JobBlock, { kind: "line" }>) => {
    const agy = workingOn(line);
    return <LineCard key={`${line.id}:${epoch}`} line={line} on={marked.includes(line.id)} changed={changed.includes(line.id)} draftKey={draftKeyOf(jobId, line.id)}
      working={agy ? { says: agy.says, onStop: () => onStop(line, agy.id) } : null}
      onPick={onPick} onChoose={(choice, text) => onChoose(line, choice, text)} onAskAgy={(typed) => onAskAgy(line, typed)} />;
  };
  const source = sourceLine(linesOf(document), { compared: document.compared, name });
  return <>
    {document.notes.map((note, index) => <DocumentNoteRow key={`${index}-${note.what}`} note={note} onKeep={note.keep ? () => onKeepPart(note.keep!) : null} onEdit={onEdit} />)}
    {source && <p className={`job-source by-${source.source}`}><SourceMark source={source.source} />{theirWords(source.says)}</p>}
    <article className={`job-sheet is-${name}`}>
      {document.blocks.map((block, index) => block.kind === "line" ? card(block) : <div key={`text-${index}`} className="job-sheet-text" dangerouslySetInnerHTML={{ __html: sectionHeadings(markdownHtml(block.markdown), index === 0) }} />)}
    </article>
    {document.leftOut.length > 0 && <details className="job-left-out"><summary>{theirWords(`${plural(document.leftOut.length, "line")} of your base ${name === "resume" ? "resume" : "letter"} left out here`)}</summary><ul>{document.leftOut.map((line, index) => <li key={index}>{line}</li>)}</ul></details>}
  </>;
}

function DocumentNoteRow({ note, onKeep, onEdit }: { note: DocumentNote; onKeep: (() => void) | null; onEdit: () => void }) {
  return <section className={`job-note${note.mustFix ? " is-fix" : ""}`} aria-label={note.mustFix ? "To fix" : "To look at"}>
    <p><strong>{note.what}</strong> {note.todo}</p>
    {(note.before || note.now) && <dl>{note.before && <div><dt>Before</dt><dd>{note.before}</dd></div>}{note.now && <div><dt>Now</dt><dd>{note.now}</dd></div>}</dl>}
    <div className="line-choices">{onKeep && <button type="button" className="btn-quiet" onClick={onKeep}>Keep it, it is right</button>}<button type="button" className="btn-quiet" onClick={onEdit}>Edit the document</button></div>
  </section>;
}

export const lineWordsOf = (document: JobDocumentData | null) => { const words = new Map(linesOf(document).map((line) => [line.id, line.text])); return (id: string) => words.get(id); };

const CHANGE_LABEL = { reworded: "Reworded", added: "Added", removed: "Removed" } as const;

/** Compare with base (#351, #550): each changed line with its words marked; unchanged lines fold into one line per section. */
export function ChangesView({ changes, base }: { changes: ResumeChanges; base: "resume" | "cover letter" }) {
  if (!changes.changed) return <EmptyLine>Every line matches your base {base}.</EmptyLine>;
  const count = (state: BulletChange["state"]) => changes.sections.reduce((total, section) => total + section.changes.filter((change) => change.state === state).length, 0);
  const summary = (["reworded", "added", "removed"] as const).map((state) => [count(state), CHANGE_LABEL[state].toLowerCase()] as const).filter(([value]) => value > 0).map(([value, label]) => `${value} ${label}`).join(" · ");
  return <div className="resume-changes">
    <p className="resume-changes-summary">{summary}</p>
    {changes.sections.map((section, index) => {
      const changed = section.changes.filter((change) => change.state !== "unchanged");
      const same = section.changes.filter((change) => change.state === "unchanged");
      return <section key={`${section.name}-${index}`} className="resume-changes-section">
        <h4>{section.name}</h4>
        {changed.length > 0 && <ul>{changed.map((change, at) => <li key={at} className={`resume-change is-${change.state}`}>
          <span className="resume-change-tag">{CHANGE_LABEL[change.state as keyof typeof CHANGE_LABEL]}</span>
          <span className="resume-change-text">{change.state === "reworded" ? change.words.map((part, partAt) => part.change === "same" ? <span key={partAt}>{part.text} </span> : part.change === "added" ? <ins key={partAt}>{part.text} </ins> : <del key={partAt}>{part.text} </del>) : change.text}</span>
        </li>)}</ul>}
        {same.length > 0 && <details className="resume-changes-same"><summary>{plural(same.length, "unchanged line")}</summary><ul>{same.map((change, at) => <li key={at}>{change.text}</li>)}</ul></details>}
      </section>;
    })}
  </div>;
}

