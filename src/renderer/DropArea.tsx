import { useRef, useState, type ReactNode } from "react";

/**
 * The one place files are added (#532): a dashed area that says you can drop files on it and offers a button that
 * opens the file picker, with the types it takes. Every page that adds files uses it; a drop here is handled here,
 * never by the window-wide drop router (U149), because `preventDefault` marks it handled.
 */
export function DropArea({ onFiles, onChoose, chooseLabel = "Choose files", types, busy = false, label, prompt, hint, className, children }: {
  /** Paths of the files dropped. */
  onFiles: (paths: string[]) => void;
  /** Opens the system file picker. */
  onChoose: () => void;
  chooseLabel?: string;
  /** What it takes, e.g. "PDF, Word, web page or text". */
  types: string;
  busy?: boolean;
  /** Names the area for screen readers. */
  label: string;
  /** A page whose one task is this file: these words instead of "Drop files here", above a main button. */
  prompt?: string;
  /** One short line under the types, when the area needs it. */
  hint?: ReactNode;
  className?: string;
  /** Controls drawn above the drop line (a kind switch, a paste box). */
  children?: ReactNode;
}) {
  const [over, setOver] = useState(false);
  const depth = useRef(0);
  const hasFiles = (event: React.DragEvent) => event.dataTransfer.types.includes("Files");
  return <div role="group" aria-label={label} className={`drop-area${over ? " is-over" : ""}${className ? ` ${className}` : ""}`}
    onDragEnter={(event) => { if (!hasFiles(event)) return; depth.current += 1; setOver(true); }}
    onDragOver={(event) => { if (hasFiles(event)) event.preventDefault(); }}
    onDragLeave={(event) => { if (!hasFiles(event)) return; depth.current = Math.max(0, depth.current - 1); if (!depth.current) setOver(false); }}
    onDrop={(event) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      depth.current = 0;
      setOver(false);
      const paths = [...event.dataTransfer.files].map((file) => window.sensei.files.pathForFile(file)).filter(Boolean);
      if (paths.length) onFiles(paths);
    }}>
    {children}
    <div className="drop-area-line">
      <span className="drop-area-icon" aria-hidden="true">↥</span>
      <span className="drop-area-text"><strong>{over ? "Drop to add" : prompt ?? "Drop files here"}</strong>{prompt ? " " : " or "}<button type="button" className={prompt ? "btn-primary" : "btn-quiet"} disabled={busy} onClick={onChoose}>{busy ? "Reading…" : chooseLabel}</button></span>
      <small className="drop-area-types">{types}</small>
      {hint && <small className="drop-area-hint">{hint}</small>}
    </div>
  </div>;
}
