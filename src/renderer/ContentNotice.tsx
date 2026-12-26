// One line saying what content waits (#424): career files not read yet and mock findings not decided. Recordings are
// read on their own (U203), so they aren't counted. Owner of the count: electron/content-waiting.ts.
import { useEffect, useState } from "react";
import { messageOf } from "./app-shared";
import { contentWaitingLine, NO_CONTENT_WAITING, type ContentWaiting } from "../shared/content-waiting";
import { Problem } from "./States";

/** `onOpenFindings` opens Mock Interview, where mock findings are approved (U207: it used to open Recordings). */
export function ContentNotice({ onOpenFindings }: { onOpenFindings?: () => void }) {
  const [waiting, setWaiting] = useState<ContentWaiting>(NO_CONTENT_WAITING);
  const [reading, setReading] = useState(false);
  const [problem, setProblem] = useState("");
  const load = () => void window.sensei.content.waiting().then(setWaiting).catch(() => undefined);
  useEffect(() => {
    load();
    const stops = [window.sensei.analysis.onChanged(load), window.sensei.mock.onChanged(load)];
    return () => stops.forEach((stop) => stop());
  }, []);
  // Without a way to them, mock findings are not named: What is missing lists them itself.
  const line = contentWaitingLine(onOpenFindings ? waiting : { ...waiting, findings: 0 });
  if (!line) return null;
  const readFiles = async () => {
    setReading(true);
    setProblem("");
    try { await window.sensei.analysis.run(); } catch (caught) { setProblem(messageOf(caught, "The career files couldn't be read.")); } finally { setReading(false); load(); }
  };
  return <><p className="empty-line content-notice" role="status">
    <span><strong>Waiting for you</strong> · {line}.{waiting.careerFiles > 0 ? " Drafts can't use career files until they're read." : ""}</span>
    <span className="content-notice-actions">
      {waiting.findings > 0 && onOpenFindings && <button className="btn-quiet btn-small" onClick={onOpenFindings}>Review</button>}
      {waiting.careerFiles > 0 && FEATURES.dataAnalysis && <button className="btn-quiet btn-small" disabled={reading} onClick={() => void readFiles()}>{reading ? "Reading…" : "Read career files"}</button>}
    </span>
  </p>{problem && <Problem>{problem}</Problem>}</>;
}
