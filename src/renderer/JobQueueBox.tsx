// The jobs waiting for Agy, above the list: what is written now, what stopped and why, and the one pause switch (U207).
// In the Recruiter Edition the bar's "Add a job" opens its form for links and pasted postings here.
import { useRef, useState } from "react";
import { quotaWaitText, setQueuePaused, stoppedItem, tryQuotaNow } from "../shared/job-queue";
import { looksLikePastedPosting } from "../shared/paste-limits";
import type { JobFolderSummary, JobQueue } from "../shared/schemas";
import { jobCompany, messageOf, type QueueJob } from "./app-shared";
import { useTypedDraft } from "./ui-state";

const QUEUE_LABEL: Record<JobQueue["items"][number]["status"], string> = { queued: "Waiting", running: "Running in Agy", done: "Done", needs_attention: "Needs attention" };

export function JobQueueBox({ open, focus, onClose, queue, jobs, agyReady, onOpenAgy, onSave, onQueueJob, onOpenJob }: { open: boolean; focus: boolean; onClose: () => void; queue: JobQueue; jobs: JobFolderSummary[]; agyReady: boolean; onOpenAgy: () => void; onSave: (queue: JobQueue) => void; onQueueJob: QueueJob; onOpenJob: (jobId: string) => void }) {
  const [input, setInput] = useTypedDraft("jobs:add-input", "the text in Add jobs");
  const [problem, setProblem] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const value = input.trim();
  // Several links (one per line or separated by spaces) are added one after another.
  const links = value.split(/\s+/).filter(Boolean);
  const manyLinks = links.length > 1 && links.every((link) => /^https?:\/\/\S+$/i.test(link) && link.length <= 400);
  const isLink = /^https?:\/\/[^\s]+$/i.test(value);
  const duplicate = isLink && queue.items.some((item) => item.url === value && item.status !== "done");
  const valid = !adding && !duplicate && (manyLinks || (isLink ? value.length <= 400 : looksLikePastedPosting(value)));
  const update = (id: string, patch: Partial<JobQueue["items"][number]>) => onSave({ ...queue, items: queue.items.map((item) => item.id === id ? { ...item, ...patch } : item) });
  // The clipboard's formatted version of the last paste, sent with it while the box still holds that paste (#505).
  const pastedHtml = useRef<{ text: string; html: string } | null>(null);
  async function add(event: React.FormEvent) {
    event.preventDefault();
    if (!valid) return;
    setAdding(true);
    setProblem(null);
    try {
      if (manyLinks) {
        const fresh = [...new Set(links)].filter((link) => !queue.items.some((item) => item.url === link && item.status !== "done"));
        const failed: string[] = [];
        for (const [index, url] of fresh.entries()) {
          try { await onQueueJob({ kind: "link", url, batch: { index, size: fresh.length } }, false); }
          catch (caught) { if (caught instanceof Error && caught.name === "NotQueued") continue; failed.push(`${url} (${messageOf(caught, "couldn't be read")})`); }
        }
        setInput(failed.join("\n"));
        if (failed.length) setProblem(`${failed.length} of ${fresh.length} link${fresh.length === 1 ? "" : "s"} couldn't be added; they're left in the box. Paste those job descriptions instead.`);
      } else {
        const html = pastedHtml.current && pastedHtml.current.text.trim() === value ? pastedHtml.current.html : undefined;
        await onQueueJob(isLink ? { kind: "link", url: value } : { kind: "paste", text: value, html }, false);
        pastedHtml.current = null;
        setInput("");
      }
    } catch (caught) {
      setProblem(messageOf(caught, "That doesn't look like a job description."));
    } finally {
      setAdding(false);
    }
  }
  // Finished items leave the queue (the app prunes them); only waiting, running, and stuck items show.
  const visible = queue.items.filter((item) => item.status !== "done");
  const waiting = queue.items.filter((item) => item.status === "queued").length;
  // Running but Agy isn't ready: the wait line says why, so the switch line doesn't say it again.
  const quota = quotaWaitText(queue);
  const waitsForAgy = !quota && queue.autoRun && !queue.items.some((item) => item.status === "needs_attention") && waiting > 0 && !agyReady && !queue.items.some((item) => item.status === "running");
  // One stopped job holds everything behind it, so the queue names it instead of saying it runs (#595).
  const stopped = stoppedItem(queue);
  const nameOf = (item: JobQueue["items"][number]) => { const job = jobs.find((candidate) => candidate.id === item.jobId); return job ? `${jobCompany(job)}, ${job.title ?? "role"}` : item.label ?? item.url ?? "Pasted job description"; };
  const QUEUE_LIST = <>
    {visible.length > 0 && <ol className="queue-list" aria-label="Job queue">{visible.map((item) => {
      const job = item.jobId ? jobs.find((candidate) => candidate.id === item.jobId) : null;
      return <li key={item.id} className={`queue-item is-${item.status}`}>
        <span className="queue-state">{item.status === "queued" && !queue.autoRun && !item.manual ? "Paused" : QUEUE_LABEL[item.status]}</span>
        <span className="queue-url">{nameOf(item)}{item.status === "needs_attention" && item.reason ? <span className="muted"> · {item.reason}</span> : null}</span>
        <span className="queue-actions">
          {job && <button className="btn-link" onClick={() => onOpenJob(job.id)}>Open job</button>}
          {item.status === "needs_attention" && <button className="btn-link" onClick={() => update(item.id, { status: "queued", sentAt: null, finishedAt: null, reason: null, quotaRetried: false })}>Try again</button>}
          {item.status !== "running" && <button className="btn-link" onClick={() => onSave({ ...queue, items: queue.items.filter((candidate) => candidate.id !== item.id) })}>Remove</button>}
          {item.status === "running" && <button className="btn-link" onClick={() => update(item.id, { status: "needs_attention", finishedAt: new Date().toISOString() })}>Stop waiting</button>}
        </span>
      </li>;
    })}</ol>}
  </>;
  // The form opens from the header's Add jobs button (U79); the queue itself stays visible while it has items.
  if (!open && !visible.length) return null;
  return <section id="job-queue" className="job-queue" aria-label="Being written">
    {open && <form className="add-job" onSubmit={add}>
      <label htmlFor="add-job-url">Add jobs</label>
      <textarea id="add-job-url" autoFocus={focus} rows={!manyLinks && (isLink || !value) ? 1 : 4} value={input} onChange={(event) => { setInput(event.target.value); setProblem(null); }} onPaste={(event) => { const html = event.clipboardData.getData("text/html"); pastedHtml.current = html ? { text: event.clipboardData.getData("text/plain"), html } : null; }} placeholder="Paste a job link or description" aria-describedby="add-job-help" />
      <span className="add-job-buttons"><button className="btn-quiet" disabled={!valid}>Add to queue</button><button type="button" className="btn-link" onClick={onClose}>Close</button></span>
      <p id="add-job-help">{problem ?? (duplicate ? "That link is already in the queue." : manyLinks ? `${links.length} links: each is added in turn.` : value && !isLink && !looksLikePastedPosting(value) ? "Paste the whole job description, or just its link." : FEATURES.candidates ? <>Agy tailors one job at a time for the candidate it's for: it reads the posting, rates the fit, and drafts the resume.</> : <>Agy runs one job at a time: it reads the posting, scores your fit, and drafts the resume and cover letter.</>)}</p>
    </form>}
    {QUEUE_LIST}
    {waitsForAgy && <p className="queue-wait">{waiting} waiting for Agy. The queue starts by itself once Agy is open and signed in. <button className="btn-link" onClick={onOpenAgy}>Open Agy</button></p>}
    {/* The queue's one pause switch, in both editions, beside the queue it controls (U207). Add job never changes it. */}
    {stopped && waiting > 0 ? <p className="queue-switch"><strong>Queue stopped</strong> · {nameOf(stopped)} needs attention. Try it again or remove it, and the {waiting === 1 ? "waiting job goes" : `${waiting} waiting jobs go`} on.</p> : <p className="queue-switch"><strong>{!queue.autoRun ? "Queue paused" : quota ? quota : waitsForAgy ? "Queue waiting" : "Queue running"}</strong>{queue.autoRun ? (quota ? <> · <button className="btn-link" onClick={() => onSave(tryQuotaNow(queue))}>Try now</button> ·</> : waitsForAgy ? " ·" : " · the next job goes to Agy when it is free.") : queue.items.some((item) => item.status === "queued" && item.manual) ? " · only a job you sent since then goes to Agy." : " · nothing goes to Agy until you start it."} <button className="btn-link" onClick={() => onSave(setQueuePaused(queue, queue.autoRun))}>{queue.autoRun ? "Pause the queue" : waiting > 0 ? `Start the queue (${waiting})` : "Start the queue"}</button></p>}
  </section>;
}
