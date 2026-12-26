// A recording's reading on screen (U203, U204): the app reads every recording on its own. Each recording shows its state
// while Agy works, then what to do better and how the answers went, with one button that takes out what it added.
// Data: electron/debrief-review.ts and electron/get-better.ts.
import { useEffect, useState } from "react";
import type { SenseiApi } from "../shared/schemas";
import { toast } from "./app-shared";
import { UndoUpdate } from "./GetBetter";
import { ReviewView } from "./MockInterviewView";

export type DebriefReviewMap = Awaited<ReturnType<SenseiApi["content"]["debriefReviews"]>>;

/** Every reviewable recording's state, kept current while recordings are read. */
export function useDebriefReviews(): DebriefReviewMap {
  const [reviews, setReviews] = useState<DebriefReviewMap>({});
  useEffect(() => {
    const load = () => void window.sensei.content.debriefReviews().then(setReviews).catch(() => setReviews({}));
    load();
    return window.sensei.content.onDebriefReviewsChanged(load);
  }, []);
  return reviews;
}

export function RecordingStatus({ path, entry }: { path: string; entry: DebriefReviewMap[string] | undefined }) {
  if (!entry) return null;
  const again = () => void window.sensei.content.reviewDebrief(path).catch(() => toast("Couldn't start it again."));
  if (entry.state === "queued" || entry.state === "none") return <span className="muted debrief-review-state">Waiting to be read</span>;
  if (entry.state === "reviewing") return <span className="muted debrief-review-state" role="status">Reading…</span>;
  if (entry.state === "failed") return <span className="debrief-review-state"><span className="muted">{entry.message}</span> <button className="btn-link" onClick={again}>Try again</button></span>;
  const review = entry.review;
  if (!review) return null;
  if (!review.overall && !review.update) return <span className="muted debrief-review-state" title={review.kindReason}>Not read: {review.kind === "not-interview" ? "not an interview" : review.kindReason}</span>;
  return <div className="debrief-review">
    {review.kind === "assistant-log" && <p className="muted">An answer assistant's log: only the interviewer's questions were used, so the answers aren't scored.</p>}
    {review.overall && <ReviewView review={{ ...review, evidence: [], overall: review.overall }} onToast={toast} onPractice={null} onDecide={async () => undefined} />}
    {review.update && <div className="line-choices"><UndoUpdate update={review.update} onUndo={() => window.sensei.content.undoRecording(path)} /></div>}
  </div>;
}
