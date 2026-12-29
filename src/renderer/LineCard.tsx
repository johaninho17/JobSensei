// One line of the document and, once chosen, everything the app knows about it (U229): why to check it, what they ask,
// what the person's files say, and the line before. Missing facts leave their label out. The rules are in line-card.ts.
import { useRef, useState, type ReactNode } from "react";
import { AGY_WROTE, CHOICE_WORDS, STOP_ASKING, focusAfter, lineChoices, lineLabel, lineSource, newWords, sourceOf, type CardLine, type LineChoice } from "./line-card";
import { SourceMark } from "./StageMark";
import { Problem } from "./States";
import { useTypedDraft, useUiState, writeSession } from "./ui-state";
import { FILES_LABEL } from "./words";
import { theirWords } from "../shared/whose";

/** The text between two places, with the words the line before had not underlined. */
function marked(text: string, added: Array<[number, number]>, from = 0, to = text.length): ReactNode {
  const parts: ReactNode[] = [];
  let at = from;
  for (const [start, end] of added) {
    const first = Math.max(start, at), last = Math.min(end, to);
    if (first >= last) continue;
    parts.push(text.slice(at, first), <ins key={first}>{text.slice(first, last)}</ins>);
    at = last;
  }
  return parts.length ? [...parts, text.slice(at, to)] : text.slice(from, to);
}

export function LineCard({ line, on, changed = false, working, draftKey, onPick, onAskAgy, onChoose }: {
  line: CardLine;
  /** The person chose this line, or the request it goes with. */
  on: boolean;
  /** It just changed from outside, for example by Agy (`useOutsideChanges`). */
  changed?: boolean;
  /** Agy has a request about this line: the choices wait for its answer, or for the person to stop it. */
  working?: { says: string; onStop: () => void } | null;
  /** Names the text being typed (document and line), so it survives a reload of the page or a change of the file. */
  draftKey: string;
  onPick: (id: string | null) => void;
  /** Opens the Agy panel for this line, with the words typed so far. Left out where Agy can't change it. */
  onAskAgy?: (typed: string) => void;
  /** Saves the choice; `text` is the new wording for "reword". A failure is shown on the line and nothing is lost. */
  onChoose: (choice: LineChoice, text?: string) => Promise<void>;
}) {
  const why = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const [draft, setDraft] = useTypedDraft(draftKey, "the new words for a line");
  // The words the typing started from: when the line itself changes meanwhile, the card says so and keeps the typed text.
  const [from, setFrom] = useUiState<string | null>(`${draftKey}:from`, null);
  const [text, setText] = useState(draft || line.text);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const editing = from !== null;
  const rest = (step: Parameters<typeof focusAfter>[0]) => requestAnimationFrame(() => (focusAfter(step) === "box" ? box : why).current?.focus({ preventScroll: true }));
  const stop = () => { setDraft(""); writeSession(`${draftKey}:from`, null); setFrom(null); };

  async function choose(choice: LineChoice, wording?: string) {
    if (choice === "reword" && wording === undefined) { setText(line.text); setFrom(line.text); rest("reword"); return; }
    setBusy(true); setProblem(null);
    rest(choice === "reword" ? "saved" : choice);
    try { await onChoose(choice, wording); if (choice === "reword") stop(); }
    catch (caught) { setProblem(caught instanceof Error ? caught.message : "That could not be saved."); }
    finally { setBusy(false); }
  }

  const check = line.check ?? (line.beforeAgy ? AGY_WROTE : null);
  const label = working ? working.says : lineLabel(line);
  const source = sourceOf(line);
  const before = line.beforeAgy ?? (line.kind === "changed" ? line.before : null);
  const added = on ? newWords(line.text, before) : [];
  const facts: Array<[string, string[], string]> = [
    ...(check ? [["Check this", [check], "is-check"] as [string, string[], string]] : []),
    ...(line.asks?.length ? [["They ask", line.asks, "by-posting"] as [string, string[], string]] : []),
    ...(source ? [[theirWords(FILES_LABEL), [source], "by-you"] as [string, string[], string]] : []),
    ...(before ? [["Before", [before], "is-before"] as [string, string[], string]] : []),
  ];
  return <div className={["line-card", on && "is-on", (line.check || line.beforeAgy) && "is-check", line.kind !== "same" && "is-changed", lineSource(line) && `by-${lineSource(line)}`, changed && "is-fresh"].filter(Boolean).join(" ")} data-line={line.id}>
    <button type="button" className="line-text" aria-expanded={on} onClick={() => onPick(on ? null : line.id)}>
      {(label || changed) && <em>{lineSource(line) && <SourceMark source={lineSource(line)!} />}{changed && !line.beforeAgy ? line.check ? "Just changed. Check it" : "Just changed" : label}</em>}{line.bold && line.text.startsWith(line.bold) ? <><strong>{marked(line.text, added, 0, line.bold.length)}</strong>{marked(line.text, added, line.bold.length)}</> : marked(line.text, added)}
    </button>
    {(on || editing) && <div className="line-why" ref={why} tabIndex={-1} role="group" aria-label="About this line">
      {facts.length > 0 && <dl>{facts.map(([name, says, kind]) => <div key={name} className={kind}><dt>{name}</dt>{says.map((text, index) => <dd key={index}>{text}</dd>)}</div>)}
        {/* A button is read as plain text, so what is underlined in it is said here. */}
        {added.length > 0 && <div className="sr-only"><dt>New words</dt><dd>{added.map(([from, to]) => line.text.slice(from, to)).join("; ")}</dd></div>}</dl>}
      {editing ? <>
        {from !== line.text && <p className="muted" role="status">This line changed while you were writing. Your words are still here.</p>}
        <textarea ref={box} rows={3} aria-label="New words for this line" value={text} onChange={(event) => { const next = event.target.value.replace(/\n/g, " "); setText(next); setDraft(next === line.text ? "" : next); }} />
        <div className="line-choices">
          <button type="button" className="btn-quiet" disabled={busy || !text.trim() || text.trim() === line.text} onClick={() => void choose("reword", text.trim())}>Save the words</button>
          <button type="button" className="btn-quiet" disabled={busy} onClick={() => { stop(); rest("cancelled"); }}>Leave it as it was</button>
          {onAskAgy && <button type="button" className="btn-link" disabled={busy} onClick={() => { const typed = text.trim() === line.text ? "" : text.trim(); stop(); onAskAgy(typed); }}>{line.beforeAgy ? "Ask Agy again" : "Ask Agy to change it"}</button>}
        </div>
      </> : working ? <div className="line-choices"><button type="button" className="btn-quiet" onClick={() => { rest("cancelled"); working.onStop(); }}>{STOP_ASKING}</button></div>
        : <div className="line-choices">{lineChoices(line).map((choice) => <button key={choice} type="button" className="btn-quiet" disabled={busy} onClick={() => void choose(choice)}>{CHOICE_WORDS[choice]}</button>)}</div>}
      {problem && <Problem>{problem}</Problem>}
    </div>}
  </div>;
}
