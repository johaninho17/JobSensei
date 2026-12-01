// A real debrief's review on screen (U134, #288): Review to ask for one, its state while Agy works, then the same
// review view mocks use (verdict, score, fixes, answers, evidence to approve). Data: electron/debrief-review.ts.
import { useEffect, useState } from "react";
import type { SenseiApi } from "../shared/schemas";
import { toast } from "./app-shared";
import { ReviewView } from "./MockInterviewView";

export type DebriefReviewMap = Awaited<ReturnType<SenseiApi["content"]["debriefReviews"]>>;

/** Every reviewable debrief's review state, kept current while reviews run. */
export function useDebriefReviews(): DebriefReviewMap {
  const [reviews, setReviews] = useState<DebriefReviewMap>({});
  useEffect(() => {
    const load = () => void window.sensei.content.debriefReviews().then(setReviews).catch(() => setReviews({}));
    load();
    return window.sensei.content.onDebriefReviewsChanged(load);
  }, []);
  return reviews;
}

export function DebriefReviewBlock({ path, entry }: { path: string; entry: DebriefReviewMap[string] | undefined }) {
  if (!entry) return null;
  const ask = () => void window.sensei.content.reviewDebrief(path).catch(() => toast("Couldn't start the review."));
  if (entry.state === "queued") return <span className="muted debrief-review-state">Waiting to review</span>;
  if (entry.state === "reviewing") return <span className="muted debrief-review-state">Reviewing…</span>;
  if (entry.state === "failed") return <span className="debrief-review-state"><span className="muted">{entry.message}</span> <button className="btn-link" onClick={ask}>Try again</button></span>;
  if (entry.state === "none" || !entry.review) return <button className="btn-link debrief-review-state" onClick={ask} title="Agy scores your answers and names what to fix, like a mock review">Review</button>;
  const review = entry.review;
  if (!review.overall) return <span className="muted debrief-review-state" title={review.kindReason}>Not reviewed: {review.kind === "not-interview" ? "not an interview" : review.kindReason}</span>;
  return <div className="debrief-review">
    {review.kind === "assistant-log" && <p className="muted">An answer assistant's log: only the interviewer's questions were used, so the answers aren't scored.</p>}
    <ReviewView review={{ ...review, overall: review.overall, progress: [] }} passTitle="Before your next interview" onToast={toast} onPractice={null} onDecide={(id, accept) => window.sensei.content.decideDebriefEvidence(path, id, accept)} />
  </div>;
}
