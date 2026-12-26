// The posting's side of the job page (U229): what they ask, the whole posting on request, and a place to paste a posting
// the app doesn't have.
import { useEffect, useState } from "react";
import type { PostingRecord } from "../shared/posting";
import { postingReading } from "../shared/posting-reading";
import { messageOf, toast } from "./app-shared";
import { DocInline } from "./DocInline";
import { Field } from "./Field";
import { markdownHtml } from "./markdown";
import { PostingSections } from "./PostingReading";
import { EmptyLine, Loading } from "./States";
import { useTypedDraft, useUiState } from "./ui-state";
import { whenSaved } from "./unsaved";

/** The posting's own words, read or edited in place. `folded` keeps it behind one line. */
export function FullPosting({ jobId, path, record, folded, onChanged }: { jobId: string; path: string; record: PostingRecord | null | undefined; folded: boolean; onChanged: () => void }) {
  const [open, setOpen] = useUiState(`job:${jobId}:posting-open`, false);
  const [editing, setEditing] = useState(false);
  if (editing) return <div className="job-posting"><button type="button" className="btn-quiet" onClick={() => whenSaved(() => { setEditing(false); onChanged(); })}>Done with the posting</button><DocInline path={path} label="job posting" /></div>;
  const text = <div className="job-posting">
    <PostingText path={path} record={record} />
    <button type="button" className="btn-link" onClick={() => setEditing(true)}>Edit the posting</button>
  </div>;
  if (!folded) return text;
  return <details className="job-posting-fold" open={open} onToggle={(event) => setOpen(event.currentTarget.open)}><summary>Read the full posting</summary>{open && text}</details>;
}

function PostingText({ path, record }: { path: string; record: PostingRecord | null | undefined }) {
  const [markdown, setMarkdown] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    let cancelled = false;
    setMarkdown(undefined);
    void window.sensei.files.preview(path).then((file) => { if (!cancelled) setMarkdown(file.contentType === "data-url" ? null : file.content ?? null); }, () => { if (!cancelled) setMarkdown(null); });
    return () => { cancelled = true; };
  }, [path, record]);
  if (record === undefined || markdown === undefined) return <Loading>Reading the posting…</Loading>;
  if (!markdown?.trim()) return <EmptyLine>The posting could not be read.</EmptyLine>;
  const reading = postingReading(markdown);
  return <>
    {reading.sourceUrl && <p><a href={reading.sourceUrl} target="_blank" rel="noreferrer">Open the posting on its site</a></p>}
    {record?.sections.length ? <PostingSections sections={record.sections} /> : <div dangerouslySetInnerHTML={{ __html: markdownHtml(reading.body) }} />}
  </>;
}

/** A job the app has no posting for. */
export function PastePosting({ jobId, onAdded }: { jobId: string; onAdded: () => void }) {
  const [text, setText] = useTypedDraft(`job:${jobId}:posting-paste`, "the pasted job posting");
  const [html, setHtml] = useState<string | undefined>(undefined);
  const [problem, setProblem] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  async function save() {
    if (!text.trim() || saving) return;
    setSaving(true); setProblem(null);
    try { await window.sensei.jobs.addPosting(jobId, text, html); setText(""); toast("Posting added."); onAdded(); }
    catch (caught) { setProblem(messageOf(caught, "The posting could not be saved. Your text is still here.")); }
    finally { setSaving(false); }
  }
  return <form className="job-paste" onSubmit={(event) => { event.preventDefault(); void save(); }}>
    <Field label="Paste the posting" note="This job has no posting yet, so there is nothing to compare." problem={problem}>{(props) => <textarea {...props} rows={10} value={text}
      onPaste={(event) => setHtml(event.currentTarget.value.trim() ? undefined : event.clipboardData.getData("text/html") || undefined)}
      onChange={(event) => setText(event.target.value)} />}</Field>
    <button className="btn-quiet" disabled={!text.trim() || saving}>{saving ? "Adding…" : "Add the posting"}</button>
  </form>;
}
