// One line of the document and, once chosen, everything the app knows about it (U229): why to check it, what they ask,
// what the person's files say, and the line before. Missing facts leave their label out. The rules are in line-card.ts.
import { useRef, useState } from "react";
import { CHOICE_WORDS, focusAfter, lineChoices, lineLabel, sourceOf, type CardLine, type LineChoice } from "./line-card";
import { Problem } from "./States";
import { useTypedDraft, useUiState } from "./ui-state";
import { FILES_LABEL } from "./words";

export function LineCard({ line, on, changed = false, draftKey, onPick, onAskAgy, onChoose }: {
  line: CardLine;
  /** The person chose this line, or the request it goes with. */
  on: boolean;
  /** It just changed from outside, for example by Agy (`useOutsideChanges`). */
  changed?: boolean;
  /** Names the text being typed (document and line), so it survives a reload of the page or a change of the file. */
  draftKey: string;
  onPick: (id: string | null) => void;
  /** Opens the Agy panel for this line. Left out where Agy can't change it. */
  onAskAgy?: () => void;
  /** Saves the choice; `text` is the new wording for "reword". A failure is shown on the line and nothing is lost. */
  onChoose: (choice: LineChoice, text?: string) => Promise<void>;
}) {
  const why = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const [draft, setDraft] = useTypedDraft(draftKey);
  // The words the typing started from: when the line itself changes meanwhile, the card says so and keeps the typed text.
  const [from, setFrom] = useUiState<string | null>(`${draftKey}:from`, null);
  const [text, setText] = useState(draft || line.text);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const editing = from !== null;
  const rest = (step: Parameters<typeof focusAfter>[0]) => requestAnimationFrame(() => (focusAfter(step) === "box" ? box : why).current?.focus({ preventScroll: true }));
  const stop = () => { setDraft(""); setFrom(null); };

  async function choose(choice: LineChoice, wording?: string) {
    if (choice === "reword" && wording === undefined) { setText(line.text); setFrom(line.text); rest("reword"); return; }
    setBusy(true); setProblem(null);
    rest(choice === "reword" ? "saved" : choice);
    try { await onChoose(choice, wording); if (choice === "reword") stop(); }
    catch (caught) { setProblem(caught instanceof Error ? caught.message : "That could not be saved."); }
    finally { setBusy(false); }
  }

  const label = lineLabel(line);
  const source = sourceOf(line);
  const before = line.beforeAgy ?? (line.kind === "changed" ? line.before : null);
  const facts: Array<[string, string, string?]> = [
    ...(line.check ? [["Check this", line.check, "is-check"] as [string, string, string]] : []),
    ...(line.asks ?? []).map((ask, index): [string, string] => [index ? "" : "They ask", ask]),
    ...(source ? [[FILES_LABEL, source] as [string, string]] : []),
    ...(before ? [["Before", before, "is-before"] as [string, string, string]] : []),
  ];
  return <div className={["line-card", on && "is-on", (line.check || line.beforeAgy) && "is-check", line.kind !== "same" && "is-changed", changed && "is-fresh"].filter(Boolean).join(" ")} data-line={line.id}>
    <button type="button" className="line-text" aria-expanded={on} onClick={() => onPick(on ? null : line.id)}>
      {(label || changed) && <em>{changed && !line.beforeAgy ? line.check ? "Just changed. Check it" : "Just changed" : label}</em>}{line.text}
    </button>
    {(on || editing) && <div className="line-why" ref={why} tabIndex={-1} role="group" aria-label="About this line">
      {facts.length > 0 && <dl>{facts.map(([name, says, kind], index) => <div key={index} className={kind}><dt>{name}</dt><dd>{says}</dd></div>)}</dl>}
      {editing ? <>
        {from !== line.text && <p className="muted" role="status">This line changed while you were writing. Your words are still here.</p>}
        <textarea ref={box} rows={3} aria-label="New words for this line" value={text} onChange={(event) => { const next = event.target.value.replace(/\n/g, " "); setText(next); setDraft(next === line.text ? "" : next); }} />
        <div className="line-choices">
          <button type="button" className="btn-quiet" disabled={busy || !text.trim() || text.trim() === line.text} onClick={() => void choose("reword", text.trim())}>Save the words</button>
          <button type="button" className="btn-quiet" disabled={busy} onClick={() => { stop(); rest("cancelled"); }}>Leave it as it was</button>
        </div>
      </> : <div className="line-choices">{lineChoices(line).map((choice) => <button key={choice} type="button" className="btn-quiet" disabled={busy} onClick={() => void choose(choice)}>{CHOICE_WORDS[choice]}</button>)}{onAskAgy && <button type="button" className="btn-quiet" disabled={busy} onClick={onAskAgy}>{line.beforeAgy ? "Ask Agy again" : "Ask Agy to change it"}</button>}</div>}
      {problem && <Problem>{problem}</Problem>}
    </div>}
  </div>;
}
