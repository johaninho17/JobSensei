import { useEffect, useState, type ReactNode } from "react";
import type { PostingBlock, PostingRecord, PostingSection, PostingSectionKind } from "../shared/posting";

// The posting drawn from its reading (#501): every job, pasted, fetched or from a file, shows its own headings and
// words the same way, with real lists and label-value facts. original_jd.md stays the source; Edit opens it.

/** Sections about the company, not the job: shown folded so the role reads first. */
const FOLDED = new Set<PostingSectionKind>(["company", "benefits", "legal"]);

/** The job a posting path belongs to ("jobs/<id>/original_jd.md"). */
export const postingJobId = (path: string) => /(?:^|\/)jobs\/([^/]+)\//.exec(path)?.[1] ?? null;

/** The reading for a job; undefined while loading, null when there is none. */
export function usePostingReading(path: string | null, version = 0): PostingRecord | null | undefined {
  const [record, setRecord] = useState<PostingRecord | null | undefined>(undefined);
  useEffect(() => {
    let cancelled = false;
    setRecord(undefined);
    const jobId = path ? postingJobId(path) : null;
    if (!jobId) { setRecord(null); return; }
    void window.sensei.jobs.getPosting(jobId).then((next) => { if (!cancelled) setRecord(next); }, () => { if (!cancelled) setRecord(null); });
    return () => { cancelled = true; };
  }, [path, version]);
  return record;
}

/** Text with its markdown links as links; nothing else is markup. */
function withLinks(text: string): ReactNode {
  const parts: ReactNode[] = [];
  const link = /\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g;
  let at = 0;
  for (const match of text.matchAll(link)) {
    parts.push(text.slice(at, match.index));
    parts.push(<a key={match.index} href={match[2]} target="_blank" rel="noreferrer">{match[1]}</a>);
    at = match.index! + match[0].length;
  }
  parts.push(text.slice(at));
  return parts;
}

function Block({ block }: { block: PostingBlock }) {
  if (block.type === "paragraph") return <p>{withLinks(block.text)}</p>;
  if (block.type === "list") return <ul>{block.items.map((item, index) => <li key={index}>{withLinks(item)}</li>)}</ul>;
  return <dl className="doc-facts">{block.items.map((fact, index) => <div key={index}><dt>{fact.label}</dt><dd>{withLinks(fact.value)}</dd></div>)}</dl>;
}

function Section({ section }: { section: PostingSection }) {
  const blocks = section.blocks.map((block, index) => <Block key={index} block={block} />);
  const Heading = section.sub ? "h4" : "h3";
  if (section.heading && FOLDED.has(section.kind)) {
    return <details className="posting-section is-folded"><summary><Heading>{section.heading}</Heading></summary>{blocks}</details>;
  }
  return <section className={`posting-section${section.sub ? " is-sub" : ""}`}>{section.heading && <Heading>{section.heading}</Heading>}{blocks}</section>;
}

export function PostingSections({ sections }: { sections: PostingSection[] }) {
  return <>{sections.map((section, index) => <Section key={index} section={section} />)}</>;
}
