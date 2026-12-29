// Agy page → Conversations (#34): this workspace's past Agy conversations. Resume one in the Agy panel, start a new
// one, or delete one or many. The main process stops Agy before any of these (electron/agy-conversations.ts).
import { useEffect, useState } from "react";
import type { AgyConversationSummary, JobFolderSummary, JobQueue } from "../shared/schemas";
import { conversationLines, splitConversations } from "../shared/agy-conversation-words";
import { Section } from "./Section";
import { CompanyMark } from "./Templates";
import { askConfirm } from "./confirm";

const when = (iso: string) => new Date(iso).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

/** Jobs shown of one conversation before "Show N more". */
const LINES = 3;

export function AgyConversations({ jobs, queue, onOpened }: { jobs: JobFolderSummary[]; queue: JobQueue; /** Show the Agy panel after a resume or a new conversation. */ onOpened: () => void }) {
  const [list, setList] = useState<AgyConversationSummary[] | null>(null);
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [unfolded, setUnfolded] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const load = () => window.sensei.terminal.conversations().then(setList, (error: unknown) => setProblem(error instanceof Error ? error.message : String(error)));
  useEffect(() => { void load(); }, []);

  const act = async (label: string, work: () => Promise<unknown>) => {
    setBusy(label);
    setProblem(null);
    try { await work(); } catch (error) { setProblem(error instanceof Error ? error.message : String(error)); } finally { setBusy(null); }
  };
  const open = (id: string | null) => act(id ? "Opening the conversation…" : "Starting a new conversation…", async () => { await window.sensei.terminal.openConversation(id); onOpened(); });
  const remove = async (ids: string[]) => {
    if (!ids.length) return;
    const what = ids.length === 1 ? "this conversation" : `these ${ids.length} conversations`;
    if (!await askConfirm({ title: `Delete ${what}?`, body: "Agy restarts, and they can't be brought back.", confirmLabel: "Delete", risk: "loses" })) return;
    void act("Deleting…", async () => { setList(await window.sensei.terminal.deleteConversations(ids)); setChosen(new Set()); });
  };
  const toggle = (id: string) => setChosen((current) => { const next = new Set(current); if (next.has(id)) next.delete(id); else next.add(id); return next; });

  const { own, background } = splitConversations(list ?? []);
  const row = (entry: AgyConversationSummary) => {
    const lines = conversationLines(entry, jobs, queue.items);
    const shown = unfolded.has(entry.id) ? lines : lines.slice(0, LINES);
    const first = lines[0];
    const name = [first?.company, first?.role, first?.what ?? entry.prompt, when(entry.lastUsedAt)].filter(Boolean).join(", ");
    // Each job of the conversation has its own line, and what was done stands beside it on the same line.
    const all = { gridRow: `1 / span ${shown.length + 1}` };
    return <div key={entry.id} role="row" className={`agy-conversation-row${chosen.has(entry.id) ? " is-selected" : ""}`}>
      <span role="cell" style={all}><input type="checkbox" checked={chosen.has(entry.id)} onChange={() => toggle(entry.id)} aria-label={`Choose: ${name}`} /></span>
      <div role="cell" className="agy-conversation-lines">{shown.map((line, at) => <span key={at} className="agy-conversation-job" style={{ gridRow: at + 1 }}>
        {line.company && <CompanyMark name={line.company} />}
        <span>{line.company && <strong>{line.company}</strong>}{line.role ? <span className={line.company ? "muted" : undefined}>{line.role}</span> : !line.company && <span className="muted">No job</span>}</span>
      </span>)}
        {lines.length > shown.length && <button className="btn-link agy-conversation-more" style={{ gridRow: LINES + 1 }} onClick={() => setUnfolded((current) => new Set(current).add(entry.id))}>Show {lines.length - shown.length} more</button>}
      </div>
      <span role="cell" className="agy-conversation-when tabular" style={all}>{when(entry.lastUsedAt)}</span>
      <div role="cell" className="agy-conversation-lines">{shown.map((line, at) => <span key={at} className="agy-conversation-what" title={line.own ? undefined : entry.prompt} style={{ gridRow: at + 1 }}>{line.own ? `“${line.what}”` : line.what}</span>)}{!lines.length && <span className="agy-conversation-what muted">{entry.prompt}</span>}</div>
      <div role="cell" className="agy-conversation-do" style={all}>
        <button className="btn-quiet" disabled={Boolean(busy)} aria-label={`Resume: ${name}`} onClick={() => void open(entry.id)}>Resume</button>
        <button className="btn-quiet" disabled={Boolean(busy)} aria-label={`Delete: ${name}`} onClick={() => void remove([entry.id])}>Delete</button>
      </div>
    </div>;
  };
  const table = (label: string, entries: AgyConversationSummary[]) => <div className="job-list" role="table" aria-label={label}>
    <div role="row" className="agy-conversation-row agy-conversation-head">
      <span role="columnheader"><span className="sr-only">Chosen</span></span><span role="columnheader">Job</span><span role="columnheader">When</span><span role="columnheader">What it was for</span><span role="columnheader"><span className="sr-only">Resume or delete</span></span>
    </div>
    {entries.map(row)}
  </div>;

  return <div className="agy-conversations">
    <div className="agy-conversations-bar">
      <p className="muted">{list === null ? "Loading…" : own.length ? `${own.length} conversation${own.length === 1 ? "" : "s"} in this workspace, newest first.` : list.length ? "No conversations of your own in this workspace yet." : "No conversations in this workspace yet."}</p>
      <div className="row-actions">
        {chosen.size > 0 && <button className="btn-quiet" disabled={Boolean(busy)} onClick={() => void remove([...chosen])}>Delete {chosen.size}</button>}
        <button className="btn-quiet" disabled={Boolean(busy)} onClick={() => void open(null)}>New conversation</button>
      </div>
    </div>
    <OlderConversations onDeleted={() => void load()} />
    {busy && <p role="status" className="agy-busy">{busy}</p>}
    {problem && <p role="alert" className="form-error">{problem}</p>}
    {own.length > 0 && table("Your conversations", own)}
    {background.length > 0 && <Section id="agy-background-runs" className="agy-background" title="The app's background runs" count={background.length} defaultOpen={false}>{table("The app's background runs", background)}</Section>}
  </div>;
}

const megabytes = (bytes: number) => bytes < 1_000_000 ? "less than 1 MB" : `${Math.round(bytes / 1_000_000).toLocaleString()} MB`;

/** Asked once per workspace: old background conversations from before the app kept a record of them (#559). */
export function OlderConversations({ onDeleted }: { onDeleted: () => void }) {
  const [older, setOlder] = useState<{ count: number; bytes: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => { void window.sensei.terminal.olderConversations().then(setOlder, () => undefined); }, []);
  if (!older) return null;
  const answer = async (choice: "delete" | "keep") => {
    setBusy(true);
    setProblem(null);
    try { await window.sensei.terminal.answerOlderConversations(choice); setOlder(null); if (choice === "delete") onDeleted(); } catch { setProblem("They couldn't be deleted now. Try again in a minute."); } finally { setBusy(false); }
  };
  return <div className="agy-older">
    <p>{older.count === 1 ? "1 old conversation" : `${older.count.toLocaleString()} old conversations`} from the app's own background work ({megabytes(older.bytes)}). You wrote in none of them. Deleted ones can't be brought back.</p>
    <div className="row-actions">
      <button className="btn-quiet" disabled={busy} onClick={() => void answer("delete")}>{busy ? "Deleting…" : "Delete them"}</button>
      <button className="btn-quiet" disabled={busy} onClick={() => void answer("keep")}>Keep them</button>
    </div>
    {problem && <p role="alert" className="form-error">{problem}</p>}
  </div>;
}
