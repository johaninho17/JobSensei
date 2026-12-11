// A real debrief's review on screen (U134, #288): Review to ask for one, its state while Agy works, then the same
// review view mocks use (verdict, score, fixes, answers, evidence to approve), then the stories it found for the story
// bank (U174) and Accept all / Decline all. The catch-up reviews every recording not yet reviewed, only when asked.
// Data: electron/debrief-review.ts.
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
  const decideAll = (accept: boolean) => void window.sensei.content.decideDebriefAll(path, accept)
    .then(({ facts, stories }) => toast(accept ? `Accepted ${facts + stories} item${facts + stories === 1 ? "" : "s"}.` : "Declined; they won't be suggested again."))
    .catch(() => toast("Couldn't save that."));
  const openCount = review.evidence.filter((item) => item.status === "open").length + review.stories.filter((item) => item.status === "open").length;
  if (!review.overall) return <span className="muted debrief-review-state" title={review.kindReason}>Not reviewed: {review.kind === "not-interview" ? "not an interview" : review.kindReason}</span>;
  return <div className="debrief-review">
    {review.kind === "assistant-log" && <p className="muted">An answer assistant's log: only the interviewer's questions were used, so the answers aren't scored.</p>}
    <ReviewView review={{ ...review, overall: review.overall, progress: [] }} passTitle="Before your next interview" onToast={toast} onPractice={null} onDecide={(id, accept) => window.sensei.content.decideDebriefEvidence(path, id, accept)} />
    <StoryProposals path={path} stories={review.stories} />
    {openCount > 1 && <div className="mock-evidence-actions"><button className="btn-quiet btn-small" onClick={() => decideAll(true)}>Accept all</button><button className="btn-link" onClick={() => decideAll(false)}>Decline all</button></div>}
  </div>;
}

type StoryItem = NonNullable<DebriefReviewMap[string]["review"]>["stories"][number];

/** Stories told in the interview that the story bank doesn't have yet (U174): Add to story bank or Not this. */
function StoryProposals({ path, stories }: { path: string; stories: StoryItem[] }) {
  const shown = stories.filter((item) => item.status !== "declined");
  if (!shown.length) return null;
  const decide = (id: string, accept: boolean) => void window.sensei.content.decideDebriefStory(path, id, accept)
    .then(({ storyId }) => toast(accept ? `Added to your story bank as ${storyId}.` : "Not added; it won't be suggested again."))
    .catch(() => toast("Couldn't save that."));
  const undo = (id: string) => void window.sensei.content.undoDebriefStory(path, id).then(() => toast("Taken out of your story bank.")).catch(() => toast("Couldn't undo that."));
  return <details className="review-more" open><summary>Stories for your story bank <span className="muted">{shown.filter((item) => item.status === "open").length}</span></summary>
    <ul className="mock-evidence">{shown.map((item) => <li key={item.id}>
      <p><strong>{item.title}</strong>{item.when ? <span className="muted"> · {item.when}</span> : null}</p>
      <p>{item.situation} {item.did}{item.result ? ` ${item.result}` : ""}</p>
      <p className="muted">Shows: {item.shows}</p>
      {item.status === "accepted"
        ? <div className="mock-evidence-actions"><span className="doc-state">✓ In your story bank as {item.addedAs}</span><button className="btn-link" onClick={() => undo(item.id)}>Undo</button></div>
        : <div className="mock-evidence-actions"><button className="btn-quiet btn-small" onClick={() => decide(item.id, true)}>Add to story bank</button><button className="btn-link" onClick={() => decide(item.id, false)}>Not this</button></div>}
    </li>)}</ul>
  </details>;
}

/**
 * Review all not-yet-reviewed recordings (U174): one click queues them, one at a time and never during a draft; never
 * started on its own (U169). Shows how far it is.
 */
export function ReviewAllButton({ reviews }: { reviews: DebriefReviewMap }) {
  const [progress, setProgress] = useState<{ total: number; done: number } | null>(null);
  useEffect(() => {
    const load = () => void window.sensei.content.catchUp().then(setProgress).catch(() => setProgress(null));
    load();
    return window.sensei.content.onDebriefReviewsChanged(load);
  }, []);
  const waiting = Object.values(reviews).filter((entry) => entry.state === "none" || entry.state === "failed").length;
  const running = progress && progress.done < progress.total;
  if (running) return <p className="muted" role="status">Reviewing recordings: {progress.done} of {progress.total} done.</p>;
  if (!waiting) return null;
  const start = () => void window.sensei.content.reviewAllDebriefs()
    .then(({ queued }) => toast(queued ? `Reviewing ${queued} recording${queued === 1 ? "" : "s"}, one at a time.` : "Nothing left to review."))
    .catch(() => toast("Couldn't start the reviews."));
  return <button className="btn-quiet btn-small" onClick={start} title="Agy reviews each one in the background: scores, facts, and stories for your story bank">Review all not-yet-reviewed recordings ({waiting})</button>;
}
