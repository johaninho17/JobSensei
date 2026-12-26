// What happened with a job, on its Interview tab: the real interviews, how each went, and how it ended.
import { useEffect, useRef, useState } from "react";
import { jobLabel } from "../shared/job-company";
import { RECORDED_LABELS, dayWords } from "../shared/interview-progress";
import { INTERVIEW_ROUNDS, OUTCOME_RESULTS, type InterviewEvent, type InterviewRoundKind, type JobFolderSummary, type JobOutcome, type JobTrackerUpdate } from "../shared/schemas";
import { effectiveStatus } from "../shared/tracker";
import { plural } from "./app-shared";
import type { JobAction } from "./job-actions";

const RESULT_LABELS: Record<NonNullable<JobOutcome["result"]>, string> = { rejected: "Rejected", withdrew: "I withdrew", no_reply: "No reply", offer: "Offer", accepted: "Accepted", declined: "Declined the offer" };

/**
 * What happened with a job, for learning: the real interviews (prep alone never counts) and, once closed, how it ended
 * and why. Saved in the tracker (`interviews`, `outcome`); an older "Outcome: …" note is read once and moved over.
 */
export function DebriefPanel({ job, prepared, closed, onUpdateTracker, onInsertPrompt }: { job: JobFolderSummary; /** Rounds with prep, from the same list the interview pages show. */ prepared: number; closed: boolean; onUpdateTracker: (update: JobTrackerUpdate) => Promise<unknown>; onInsertPrompt: (action: Pick<JobAction, "prompt" | "label">) => void }) {
  const notes = job.tracker?.notes ?? "";
  const interviews = job.tracker?.interviews ?? [];
  const legacyReason = /^Outcome: (.*)$/m.exec(notes)?.[1] ?? "";
  const outcome = job.tracker?.outcome ?? null;
  const savedReason = outcome?.reason || legacyReason;
  const [reason, setReason] = useState(savedReason);
  const nextRound = INTERVIEW_ROUNDS.find((round) => round !== "other" && !interviews.some((event) => event.round === round)) ?? "other";
  const [round, setRound] = useState<InterviewRoundKind>(nextRound);
  const [date, setDate] = useState("");
  useEffect(() => { setReason(savedReason); }, [job.id, savedReason]);
  useEffect(() => { setRound(nextRound); setDate(""); }, [job.id, interviews.length]);
  const furthestOf = (events: InterviewEvent[]): JobOutcome["stageReached"] => events.map((event) => event.round).filter((value) => value !== "other").sort((x, y) => INTERVIEW_ROUNDS.indexOf(y) - INTERVIEW_ROUNDS.indexOf(x))[0] ?? (events.length ? "other" : "applied");
  const furthest = furthestOf(interviews);
  const status = effectiveStatus(job);
  const defaultResult: JobOutcome["result"] = status === "withdrawn" ? "withdrew" : status === "rejected" ? "rejected" : status === "offer" ? "offer" : null;
  function saveOutcome(change: Partial<JobOutcome>) {
    const next: JobOutcome = { stageReached: furthest, result: outcome?.result ?? defaultResult, reason: savedReason, date: outcome?.date ?? null, ...change };
    const update: JobTrackerUpdate = { outcome: next };
    if (legacyReason) update.notes = notes.replace(/^Outcome: .*$\n?/m, "").trim();
    void onUpdateTracker(update);
  }
  // Leaving a note saves it, and the same click may add or remove an interview: each change starts from the last one.
  const latest = useRef(interviews);
  useEffect(() => { latest.current = job.tracker?.interviews ?? []; }, [job.id, job.tracker?.interviews]);
  function saveInterviews(events: InterviewEvent[], added = false) {
    latest.current = events;
    void onUpdateTracker({ interviews: events, ...(added && outcome ? { outcome: { ...outcome, stageReached: furthestOf(events) } } : {}) });
  }
  const addInterview = () => saveInterviews([...latest.current, { round, date: date || null, note: "", source: "user" }], true);
  const named = jobLabel(job, " ");
  return <section className="debrief-panel" aria-labelledby="debrief-title">
    <h2 id="debrief-title">What happened? <small>{interviews.length ? `${plural(interviews.length, "interview")} recorded` : prepared ? `Prep for ${plural(prepared, "round")}; record the interviews you actually had` : "Record any interviews you had"}</small></h2>
    {interviews.length > 0 && <ul className="interview-events">{interviews.map((event, index) => <li key={`${event.round}-${index}`}>
      <span>{RECORDED_LABELS[event.round]}</span>{event.date && <span className="muted">{dayWords(event.date)}</span>}
      <button className="btn-link" aria-label={`Remove the ${RECORDED_LABELS[event.round].toLowerCase()} interview`} onClick={() => saveInterviews(latest.current.filter((_, other) => other !== index))}>Remove</button>
      <InterviewNote round={RECORDED_LABELS[event.round]} saved={event.note} onSave={(note) => saveInterviews(latest.current.map((other, at) => at === index ? { ...other, note } : other))} />
    </li>)}</ul>}
    <div className="interview-add">
      <label><span>Interview</span><select value={round} onChange={(event) => setRound(event.target.value as InterviewRoundKind)}>{INTERVIEW_ROUNDS.map((value) => <option key={value} value={value}>{RECORDED_LABELS[value]}</option>)}</select></label>
      <label><span>Date (optional)</span><input type="date" value={date} onChange={(event) => setDate(event.target.value)} /></label>
      <button className="btn-quiet" onClick={addInterview}>Add interview</button>
    </div>
    {closed && <div className="outcome-fields">
      <label><span>Result</span><select value={outcome?.result ?? defaultResult ?? ""} onChange={(event) => saveOutcome({ result: (event.target.value || null) as JobOutcome["result"] })}>
        <option value="">Not set</option>{OUTCOME_RESULTS.map((value) => <option key={value} value={value}>{RESULT_LABELS[value]}</option>)}
      </select></label>
      <label className="outcome-reason"><span>Why it ended, in your words</span><input value={reason} placeholder="e.g. wanted deeper Kubernetes experience" onChange={(event) => setReason(event.target.value)} onBlur={() => { if (reason.trim() !== savedReason || legacyReason) saveOutcome({ reason: reason.trim() }); }} onKeyDown={(event) => { if (event.key === "Enter") (event.target as HTMLInputElement).blur(); }} /></label>
    </div>}
    {interviews.length > 0 && <button className="btn-link" onClick={() => onInsertPrompt({ prompt: `${named} debrief (job: ${job.id})`, label: "Debrief this interview" })}>Ask Agy to debrief</button>}
  </section>;
}

/** How one interview went, in the user's words (#594): saved with that interview when the box is left. */
function InterviewNote({ round, saved, onSave }: { round: string; saved: string; onSave: (note: string) => void }) {
  const [note, setNote] = useState(saved);
  useEffect(() => { setNote(saved); }, [saved]);
  return <textarea className="interview-note" rows={2} maxLength={500} value={note} placeholder="How it went (optional)" aria-label={`How the ${round.toLowerCase()} interview went`}
    onChange={(event) => setNote(event.target.value)} onBlur={() => { if (note.trim() !== saved) onSave(note.trim()); }} />;
}
