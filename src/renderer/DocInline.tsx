// A file shown in place, with the full document view: read it, or press Edit to change it right here. It is read again
// each time it opens, and a save updates the view, so it never shows stale text.
import { useEffect, useState } from "react";
import type { FilePreview } from "../shared/schemas";
import { messageOf } from "./app-shared";
import { DocumentView } from "./Documents";
import { markdownHtml } from "./markdown";
import { EmptyLine, Loading } from "./States";

export function DocInline({ path, label, missing, readOnly = false, onLeave }: { /** Opens ready to type; called when the person goes back. */ onLeave?: () => void; /** Only its text, without the buttons above it. */ readOnly?: boolean; path: string | null; label: string; /** What to say while the file does not exist yet. */ missing?: string }) {
  const [preview, setPreview] = useState<FilePreview | null>(null);
  const [failed, setFailed] = useState<false | "missing" | "unread">(false);
  useEffect(() => {
    let cancelled = false;
    setPreview(null);
    setFailed(false);
    if (!path) return;
    void window.sensei.files.preview(path).then((next) => { if (!cancelled) setPreview(next); }).catch((caught) => { if (!cancelled) setFailed(/ENOENT|not found|no such file/i.test(messageOf(caught, "")) ? "missing" : "unread"); });
    return () => { cancelled = true; };
  }, [path]);
  if (!path) return <EmptyLine>No {label} yet. Ask Agy to draft the application.</EmptyLine>;
  if (failed === "missing" && missing) return <EmptyLine>{missing}</EmptyLine>;
  if (failed) return <EmptyLine>The {label} could not be read.</EmptyLine>;
  if (!preview || preview.relativePath !== path) return <Loading>Reading the {label}…</Loading>;
  if (readOnly && preview.contentType !== "data-url" && preview.content && /\.md$/i.test(preview.name)) return <article className="job-sheet" dangerouslySetInnerHTML={{ __html: markdownHtml(preview.content) }} />;
  return <div className="doc-inline"><DocumentView key={onLeave ? preview.relativePath : `${preview.relativePath}:${preview.modifiedAt}`} preview={preview} isBaseResume={false} exportHere={false} onLeave={onLeave} onExported={() => undefined} onSaved={async (saved) => setPreview(saved)} /></div>;
}
