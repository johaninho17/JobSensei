// A saved mock interview, on the Practice page, a job's Interview tab and the Interviews page alike (#798): its review,
// its transcript, and taking it away again. Data: electron/mock-interview.ts and electron/mock-review.ts.
import { useEffect, useState } from "react";
import type { MockSession } from "../shared/mock-interview";
import type { SenseiApi } from "../shared/schemas";
import { askConfirm } from "./confirm";
import { UndoUpdate } from "./GetBetter";
import { ReviewView } from "./MockInterviewView";
import { Problem } from "./States";

export type SavedMock = { file: string; session: MockSession };
export type MockReviews = Awaited<ReturnType<SenseiApi["mock"]["reviews"]>>;

export const errorText = (reason: unknown) => (reason instanceof Error ? reason.message : String(reason)).replace(/^Error invoking remote method '[^']+': (Error: )?/, "");
const ENDED: Record<MockSession["endedBy"], string> = { gemini: "Completed", user: "Ended by you", time: "Time limit", quota: "Quota reached", error: "Connection failed" };

/** Every saved mock with its review, read again when one is saved, reviewed or deleted. `mocks` is null until the first read. */
export function useMocks() {
  const [mocks, setMocks] = useState<SavedMock[] | null>(null);
  const [reviews, setReviews] = useState<MockReviews>({});
  const load = () => {
    void window.sensei.mock.list().then(setMocks).catch(() => setMocks([]));
    void window.sensei.mock.reviews().then(setReviews).catch(() => setReviews({}));
  };
  useEffect(() => { load(); return window.sensei.mock.onChanged(load); }, []);
  return { mocks, reviews, load };
}

/** What stands where the first thing to do better would, while a mock has no review. */
export function mockState(session: MockSession, entry: MockReviews[string] | undefined): string {
  if (entry?.state === "reviewing") return "Agy is reading it…";
  if (entry?.state === "failed") return "Not reviewed";
  return session.endedBy === "gemini" || session.endedBy === "user" ? "" : ENDED[session.endedBy];
}

export function MockDetail({ file, entry, onToast, onOpenFile, onOpenJob, onPractice, onRemoved }: {
  file: string;
  entry: MockReviews[string] | undefined;
  onToast: (message: string) => void;
  onOpenFile: (path: string) => void;
  onOpenJob?: () => void;
  /** Practices one of its questions again; null while a call is on. */
  onPractice: ((question: string) => void) | null;
  onRemoved: () => void;
}) {
  const review = entry?.review ?? null;
  async function remove() {
    if (!(await askConfirm({ title: "Delete this mock?", body: "It moves to the Trash with its review.", confirmLabel: "Move to Trash", risk: "loses" }))) return;
    try { await window.sensei.mock.remove(file); onToast("Mock moved to the Trash."); onRemoved(); }
    catch (reason) { onToast(errorText(reason)); }
  }
  return <div className="mock-detail">
    {entry?.state === "failed" && <Problem>{entry.message}</Problem>}
    {review && <ReviewView review={review} onToast={onToast} onDecide={(id, accept) => window.sensei.mock.decideEvidence(file, id, accept)} onPractice={onPractice} />}
    <div className="line-choices">
      <button className="btn-quiet btn-small" onClick={() => onOpenFile(`debrief/mocks/${file.replace(/\.json$/, ".md")}`)}>Open the transcript</button>
      {onOpenJob && <button className="btn-quiet btn-small" onClick={onOpenJob}>Open the job</button>}
      {review?.update && <UndoUpdate update={review.update} onUndo={() => window.sensei.mock.undo(file)} />}
      {entry?.state === "failed" && <button className="btn-quiet btn-small" onClick={() => void window.sensei.mock.review(file)}>Try again</button>}
      <button className="btn-link" onClick={() => void remove()}>Delete</button>
    </div>
  </div>;
}
