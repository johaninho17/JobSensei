// What a row says once it is open (U229): the line to check, the PDFs to make, or what a new job asks for, and the
// decision under it. After a decision the row says what the job is now and offers the next one; it never moves on by
// itself (lead-changes 17c). The page keeps the row in place (JobsHome.tsx).
import { useEffect, useRef, useState, type ReactNode } from "react";
import { findingWords } from "../shared/check-wording";
import { shortDay, type InboxItem } from "../shared/job-search";
import { lineText } from "../shared/line-notes";
import { normalPayText } from "../shared/pay";
import type { PostingRecord } from "../shared/posting";
import { DEFAULT_PDF_TEXT_SIZE, type FramingLine, type JobFolderSummary, type PdfTextSize } from "../shared/schemas";
import { messageOf, plural } from "./app-shared";
import { documentsChanged, pdfsCreated, usePdfFreshness } from "./Documents";
import { LineCard } from "./LineCard";
import type { LineChoice } from "./line-card";
import type { NeedKind } from "./jobs-list";
import { mayMakePdfs } from "./pdf-question";
import { Problem } from "./States";
import { readSession } from "./ui-state";

export type AfterRow = { /** The next row that waits, named; null when none does. */ next: { name: string; open: () => void } | null; onOpenJob: () => void };

/** The first text of an open row. The focus rests here, never on a button, so pressing Enter again decides nothing. */
function Lead({ children, said = false }: { children: ReactNode; /** The row itself shows it already: for the focus and a screen reader only. */ said?: boolean }) { return <p className={`row-lead${said ? " sr-only" : ""}`} tabIndex={-1}>{children}</p>; }

/** A line as it reads on paper, without its Markdown. */
const onPaper = (line: string) => line.replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/\*+/g, "").replace(/\s+/g, " ").trim();
/** New words keep the bold start of the old line, as in a line of skills. */
function sameBold(old: string, next: string): string {
  const bold = /^\*\*(.+?)\*\*/.exec(old)?.[1];
  return bold && next.startsWith(bold) ? `**${bold}**${next.slice(bold.length)}` : next;
}

/** The words of one open line, saved into its document: replaced, or gone when `next` is null. */
export function withLine(markdown: string, line: string, next: string | null): string | null {
  const rows = markdown.split("\n"), wanted = lineText(line);
  const at = rows.findIndex((row) => lineText(row.replace(/^\s*(?:[-*•]|\d+\.)\s+/, "")) === wanted);
  if (at >= 0) { if (next === null) rows.splice(at, 1); else rows[at] = `${/^\s*(?:(?:[-*•]|\d+\.)\s+)?/.exec(rows[at]!)![0]}${sameBold(line.trim(), next)}`; return rows.join("\n"); }
  // A sentence inside a longer paragraph, as in a letter.
  return markdown.includes(line) ? markdown.replace(line, () => next ?? "").replace(/ {2,}/g, " ") : null;
}

async function changeLine(jobId: string, line: FramingLine, next: string | null): Promise<void> {
  const source = (await window.sensei.files.pdfFreshness(jobId)).map((item) => item.source).find((path) => line.artifact === "cover-letter" ? /cover_letter\.md$/i.test(path) : /_Resume\.md$/i.test(path));
  if (!source) throw new Error("The document of this line could not be found. Open the job to change it.");
  const file = await window.sensei.files.preview(source);
  if (file.content === null) throw new Error("The document of this line could not be read. Open the job to change it.");
  const content = withLine(file.content, line.text, next);
  if (content === null) throw new Error("This line changed in the meantime. Open the job to change it.");
  await window.sensei.files.saveMarkdown({ relativePath: source, content, expectedContent: file.content, expectedModifiedAt: file.modifiedAt });
  documentsChanged();
}

export function JobDetail({ job, need, state, onLines, onApplied, onNotSent, after }: {
  job: JobFolderSummary;
  /** What waits on it now; null once it is decided. */
  need: NeedKind | null;
  /** What the job is now, in the words of its row. */
  state: string;
  onLines: (open: number) => void;
  onApplied: () => void;
  /** Only on the day it was marked applied. */
  onNotSent: (() => void) | null;
  after: AfterRow;
}) {
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const openJob = <button className="btn-link" onClick={after.onOpenJob}>Open the job</button>;
  async function makePdfs() {
    setBusy(true); setProblem(null);
    try {
      const sources = (await window.sensei.files.pdfFreshness(job.id)).map((item) => item.source).filter((source) => source.startsWith(`jobs/${job.id}/`));
      if (!sources.length) throw new Error("There is no resume to make a PDF of. Open the job to see its files.");
      if (!await mayMakePdfs(sources, after.onOpenJob)) return;
      const size = readSession<PdfTextSize>(`job:${job.id}:pdf-size`) ?? (FEATURES.candidates ? (await window.sensei.candidates.recruiterSettings()).defaults.pdfTextSize : DEFAULT_PDF_TEXT_SIZE);
      for (const source of sources) await window.sensei.files.exportMarkdownPdf(source, size);
      pdfsCreated(sources[0]!);
      documentsChanged();
    } catch (caught) { setProblem(messageOf(caught, "The PDFs could not be made.")); }
    finally { setBusy(false); }
  }
  // PDFs older than their document are made again before anything is sent.
  const stale = usePdfFreshness(need === "send" ? job.id : null).some((item) => item.state !== "current");
  if (need === "check") return <CheckLines job={job} onLines={onLines} openJob={openJob} />;
  if (need === "pdfs" || stale) return <>
    {stale ? <Lead>The text changed after the PDFs were made.</Lead> : <ChangedLines jobId={job.id} />}
    <div className="row-choices"><button className="btn-quiet" disabled={busy} onClick={() => void makePdfs()}>{busy ? "Making the PDFs…" : FEATURES.pdfsMarkApplied ? "Make the PDFs and mark applied" : "Make the PDFs"}</button>{openJob}</div>
    {problem && <Problem>{problem}</Problem>}
  </>;
  if (need === "send") return <><Lead>The PDFs are made.</Lead><div className="row-choices"><button className="btn-quiet" onClick={onApplied}>I sent it, mark applied</button>{openJob}</div></>;
  return <><Lead said>{state}</Lead><Choices after={after}>{onNotSent && <button className="btn-quiet" onClick={onNotSent}>Not sent yet</button>}</Choices></>;
}

/** Under a decided row: take it back, the next one, or the job itself. */
function Choices({ after, children }: { after: AfterRow; children?: ReactNode }) {
  return <div className="row-choices">{after.next && <button className="btn-quiet" onClick={after.next.open}>Next: {after.next.name}</button>}{children}<button className="btn-link" onClick={after.onOpenJob}>Open the job</button></div>;
}

function ChangedLines({ jobId }: { jobId: string }) {
  const [changed, setChanged] = useState<number | null>(null);
  useEffect(() => { void window.sensei.jobs.resumeChanges(jobId).then((result) => setChanged(result?.sections.flatMap((section) => section.changes).filter((change) => change.state === "reworded" || change.state === "added").length ?? null), () => undefined); }, [jobId]);
  return <Lead>{changed ? `${plural(changed, "line")} on this resume ${changed === 1 ? "is" : "are"} new or changed.` : "The resume is written."}</Lead>;
}

function CheckLines({ job, onLines, openJob }: { job: JobFolderSummary; onLines: (open: number) => void; openJob: ReactNode }) {
  const [lines, setLines] = useState<FramingLine[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const lead = useRef<HTMLDivElement>(null);
  const take = (next: FramingLine[]) => { const open = next.filter((line) => !line.kept); setLines(open); onLines(open.length); };
  useEffect(() => { void window.sensei.jobs.framingLines(job.id).then(take, (caught) => setProblem(messageOf(caught, "The lines to check could not be read."))); }, [job.id]);
  async function choose(line: FramingLine, choice: LineChoice, text?: string) {
    if (choice === "keep" || choice === "back") { take(await window.sensei.jobs.framingChoice(job.id, line.text, choice === "keep" ? "keep" : "revert")); if (choice === "back") documentsChanged(); }
    else { await changeLine(job.id, line, choice === "takeOut" ? null : text!); take(await window.sensei.jobs.framingLines(job.id)); }
    requestAnimationFrame(() => lead.current?.querySelector<HTMLElement>(".row-lead")?.focus({ preventScroll: true }));
  }
  if (problem) return <><Problem>{problem}</Problem><div className="row-choices">{openJob}</div></>;
  const line = lines?.[0];
  // The first text stays the same element while the lines are read, so the focus on it holds.
  return <div ref={lead}>
    <Lead>{line ? `${line.artifact === "resume" ? "In your resume" : "In your letter"}${lines!.length > 1 ? `, 1 of ${lines!.length} to check` : ""}` : "Reading the lines to check…"}</Lead>
    {line && <LineCard key={line.text} on draftKey={`jobs:line:${job.id}:${line.text}`} onPick={() => undefined}
      line={{ id: line.text, text: onPaper(line.text), kind: line.revertTo ? "changed" : "new", before: line.revertTo && onPaper(line.revertTo), check: findingWords({ code: "LINE_PAST_FRAMING", message: line.reason, repairHint: "", severity: "warning" }).what }}
      onChoose={(choice, text) => choose(line, choice, text)} />}
    <div className="row-choices">{openJob}</div>
  </div>;
}

/** A new job of the person's own: what the posting asks for, and the decision. */
export function NewJobDetail({ job, decided, state, busy, onDraft, onLater, onNotForMe, after }: {
  job: JobFolderSummary; decided: boolean; state: string; busy: boolean; onDraft: () => void; onLater: () => void; onNotForMe: () => void; after: AfterRow;
}) {
  const [posting, setPosting] = useState<PostingRecord | null>(null);
  useEffect(() => { void window.sensei.jobs.getPosting(job.id).then(setPosting, () => undefined); }, [job.id]);
  if (decided) return <><Lead said>{state}</Lead><Choices after={after} /></>;
  const asks = posting?.requirements.slice(0, 5) ?? [];
  const facts = [normalPayText(job.role?.pay ?? null) ?? job.role?.pay, job.location].filter(Boolean).join(", ");
  return <>
    <Lead>{asks.length ? "What they ask for" : facts || "This posting lists no requirements."}</Lead>
    {asks.length > 0 && <ul className="row-asks">{asks.map((ask) => <li key={ask.id}>{ask.text}</li>)}</ul>}
    {asks.length > 0 && facts && <p className="muted">{facts}</p>}
    <div className="row-choices">
      <button className="btn-quiet" disabled={busy} onClick={onDraft}>{FEATURES.coverLetters ? "Write resume and letter" : "Write the resume"}</button>
      <button className="btn-quiet" disabled={busy} onClick={onLater}>Save for later</button>
      <button className="btn-quiet" disabled={busy} onClick={onNotForMe}>Not for me</button>
      <button className="btn-link" onClick={after.onOpenJob}>Open the job</button>
    </div>
  </>;
}

/** A match of the job search. The app has its facts, not its requirements, so the posting itself is one click away. */
export function MatchDetail({ item, busy, onDraft, onLater, onNotForMe, after }: {
  item: InboxItem; busy: boolean; onDraft: () => void; onLater: () => void; onNotForMe: () => void; after: AfterRow;
}) {
  const posting = <button className="btn-link" onClick={() => void window.sensei.jobSearch.openPosting(item.id)}>Open the posting</button>;
  const facts = [normalPayText(item.pay) ?? item.pay, item.location, item.postedAt ? `posted ${shortDay(item.postedAt) ?? item.postedAt}` : null, item.fit.gaps.length ? `asks for ${item.fit.gaps.slice(0, 5).join(", ")}` : null].filter(Boolean).join(", ");
  if (item.status !== "new") return <><Lead>{item.status === "dismissed" ? "Not for me" : item.status === "saved" ? "Saved" : "Waiting to be written"}</Lead><div className="row-choices">{after.next && <button className="btn-quiet" onClick={after.next.open}>Next: {after.next.name}</button>}{posting}</div></>;
  return <>
    <Lead>{facts ? facts.charAt(0).toUpperCase() + facts.slice(1) : "The posting names no pay or place."}</Lead>
    <div className="row-choices">
      <button className="btn-quiet" disabled={busy} onClick={onDraft}>Write resume and letter</button>
      <button className="btn-quiet" disabled={busy} onClick={onLater}>Save for later</button>
      <button className="btn-quiet" disabled={busy} onClick={onNotForMe}>Not for me</button>
      {posting}
    </div>
  </>;
}
