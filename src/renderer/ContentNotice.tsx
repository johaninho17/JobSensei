// One line saying what content waits (#424): career files not read yet and mock findings not decided. Recordings are
// read on their own (U203), so they aren't counted. Owner of the count: electron/content-waiting.ts.
import { useEffect, useState } from "react";
import { messageOf } from "./app-shared";
import { readCareerFiles, SignInFirst, type Waits } from "./read-career-files";
import { contentWaitingLine, NO_CONTENT_WAITING, type ContentWaiting } from "../shared/content-waiting";
import { Problem } from "./States";

export function ContentNotice({ onSignIn }: { onSignIn: () => void }) {
  const [waiting, setWaiting] = useState<ContentWaiting>(NO_CONTENT_WAITING);
  const [reading, setReading] = useState(false);
  const [problem, setProblem] = useState("");
  const [waits, setWaits] = useState<Waits | null>(null);
  const load = () => void window.sensei.content.waiting().then(setWaiting).catch(() => undefined);
  useEffect(() => {
    load();
    const stops = [window.sensei.analysis.onChanged(load), window.sensei.mock.onChanged(load)];
    return () => stops.forEach((stop) => stop());
  }, []);
  // Mock findings are not named: What is missing lists them itself.
  const line = contentWaitingLine({ ...waiting, findings: 0 });
  if (!line) return null;
  const readFiles = async () => {
    setReading(true);
    setProblem("");
    try { const read = await readCareerFiles(window.sensei); setWaits(read === "started" ? null : read); } catch (caught) { setProblem(messageOf(caught, "The career files couldn't be read.")); } finally { setReading(false); load(); }
  };
  return <><p className="empty-line content-notice" role="status">
    <span><strong>Waiting for you</strong> · {line}.{waiting.careerFiles > 0 ? " Drafts can't use career files until they're read." : ""}</span>
    <span className="content-notice-actions">
      {waiting.careerFiles > 0 && FEATURES.dataAnalysis && <button className="btn-quiet btn-small" disabled={reading} onClick={() => void readFiles()}>{reading ? "Reading…" : "Read career files"}</button>}
    </span>
  </p>{waits && <SignInFirst state={waits} onSignIn={onSignIn} />}{problem && <Problem>{problem}</Problem>}</>;
}
