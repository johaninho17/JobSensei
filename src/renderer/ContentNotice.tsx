// One line saying what content waits to be read (#424): recordings, career files, review findings. Nothing is read
// on its own; the buttons open the place that reads it. Owner of the count: electron/content-waiting.ts.
import { useEffect, useState } from "react";
import { contentWaitingLine, NO_CONTENT_WAITING, type ContentWaiting } from "../shared/content-waiting";

export function ContentNotice({ onOpenRecordings }: { onOpenRecordings?: () => void }) {
  const [waiting, setWaiting] = useState<ContentWaiting>(NO_CONTENT_WAITING);
  const [reading, setReading] = useState(false);
  const load = () => void window.sensei.content.waiting().then(setWaiting).catch(() => undefined);
  useEffect(() => {
    load();
    const stops = [window.sensei.analysis.onChanged(load), window.sensei.mock.onChanged(load)];
    return () => stops.forEach((stop) => stop());
  }, []);
  const line = contentWaitingLine(waiting);
  if (!line) return null;
  const since = waiting.oldestRecording ? new Date(waiting.oldestRecording).toLocaleDateString(undefined, { month: "short", day: "numeric" }) : null;
  const readFiles = async () => { setReading(true); try { await window.sensei.analysis.run(); } finally { setReading(false); load(); } };
  return <p className="empty-line content-notice" role="status">
    <span><strong>Not read yet</strong> · {line}{since && waiting.recordings ? `; the oldest recording is from ${since}` : ""}. Drafts can't use them until they're read.</span>
    <span className="content-notice-actions">
      {(waiting.recordings > 0 || waiting.findings > 0) && onOpenRecordings && <button className="btn-quiet btn-small" onClick={onOpenRecordings}>Open recordings</button>}
      {waiting.careerFiles > 0 && FEATURES.dataAnalysis && <button className="btn-quiet btn-small" disabled={reading} onClick={() => void readFiles()}>{reading ? "Reading…" : "Read career files"}</button>}
    </span>
  </p>;
}
