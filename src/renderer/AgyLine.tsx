// The box in the Agy panel for one line (U229): the line, what the person asked, what came of it, and where to write.
// It says only what is known: waiting, working, changed, nothing changed, or no answer; never how long it takes.
import { useEffect, useRef, useState } from "react";
import { askAbout, askOf, isRunning, leaveLine, lineNow, showLine, useJobLines, wordsKey, type LineRef } from "./agy-line";
import { messageOf } from "./app-shared";
import { STOP_ASKING } from "./line-card";
import { Problem } from "./States";
import { useTypedDraft } from "./ui-state";

const DOCUMENT = { resume: "resume", letter: "letter" } as const;

export function AgyLineBox({ about, onShow }: { about: LineRef; /** Brings the job's page to the front; the page then shows the line. */ onShow: (about: LineRef) => void }) {
  const { lines } = useJobLines(about.jobId);
  const [words, setWords] = useTypedDraft(wordsKey(about), "what you typed for Agy");
  const [problem, setProblem] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const box = useRef<HTMLTextAreaElement>(null);
  const said = useRef<HTMLDivElement>(null);
  const ask = askOf(lines, about);
  const running = isRunning(ask);
  // Taken out, or reworded somewhere else: there is nothing left to ask about.
  const gone = lines !== null && !running && !lineNow(lines, about);
  const key = `${about.jobId} ${about.document} ${about.line}`;
  useEffect(() => { setProblem(null); }, [key]);
  // Asked for by the person, so the box has the focus; a line merely chosen on the page never takes it from there.
  useEffect(() => { box.current?.focus({ preventScroll: true }); }, []);
  // Agy's change has new words: the box stays with the line it is about.
  const asked = useRef<string | null>(null);
  useEffect(() => {
    if (ask && running) { asked.current = ask.id; return; }
    const changed = lines?.asks.find((candidate) => candidate.id === asked.current && candidate.state === "changed");
    if (!changed) return;
    // Once only: after that the person may choose another line, or put this one back.
    asked.current = null;
    if (changed.line !== about.line) askAbout({ ...about, line: changed.line });
  }, [lines, ask?.id, running]);

  async function send(text = words) {
    const next = text.trim();
    if (!next || sending || running) return;
    setSending(true); setProblem(null);
    try { await window.sensei.jobs.askLine(about.jobId, about.document, about.line, next); setWords(""); said.current?.focus({ preventScroll: true }); }
    catch (caught) { setProblem(messageOf(caught, "That could not be sent. Your words are still here.")); }
    finally { setSending(false); }
  }
  async function stop() {
    if (!ask) return;
    const back = await window.sensei.jobs.stopLine(about.jobId, ask.id).catch(() => null);
    if (back) setWords((now) => now || back);
    requestAnimationFrame(() => box.current?.focus({ preventScroll: true }));
  }
  const show = () => { onShow(about); showLine(about); };
  const link = (label: string, act: () => void) => <button type="button" className="btn-link" onClick={act}>{label}</button>;

  if (gone) return <section className="agy-line" aria-label="One line for Agy">
    <p>Choose a line in your {DOCUMENT[about.document]}. Then write here what should change.</p>
    <button type="button" className="btn-link agy-line-chat" onClick={leaveLine}>Back to the chat</button>
  </section>;
  return <section className="agy-line" aria-label="One line for Agy">
    <p className="agy-line-quote">{about.line}</p>
    <div className="agy-line-said" ref={said} tabIndex={-1} role="status">
      {ask && <><h3>You asked</h3><p>{ask.words}</p></>}
      {ask?.state === "waiting" && <p><strong>Waiting. Agy works on one thing at a time.</strong></p>}
      {ask?.state === "working" && <p><strong>Agy is working on this line. You can keep using the page.</strong></p>}
      {running && link(STOP_ASKING, () => void stop())}
      {ask?.state === "changed" && <><p><strong>Agy changed the line. It is marked in your {DOCUMENT[about.document]} and waits for your choice.</strong></p>{link("Show the line", show)}</>}
      {ask?.state === "same" && <><p><strong>Agy changed nothing.</strong></p>{ask.reason && <p>{ask.reason}</p>}</>}
      {ask?.state === "failed" && <><p><strong>Agy gave no answer. Your line is as it was.</strong></p>{link("Ask again", () => void send(ask.words))} {link("Change the words myself", show)}</>}
    </div>
    {!running && <form onSubmit={(event) => { event.preventDefault(); void send(); }}>
      <label htmlFor="agy-line-words">What should change in this line?</label>
      <textarea id="agy-line-words" ref={box} rows={3} maxLength={1000} value={words} onChange={(event) => setWords(event.target.value)}
        onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); void send(); } }} />
      {problem && <Problem>{problem}</Problem>}
      <div><button className="btn-primary" disabled={!words.trim() || sending}>Send to Agy</button><small>The new line waits for your choice.</small></div>
    </form>}
    <button type="button" className="btn-link agy-line-chat" onClick={leaveLine}>Back to the chat</button>
  </section>;
}
