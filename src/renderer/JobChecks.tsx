// Checks and fit of one job (U137, U200, U229): what the last check found, and the rating with its reasons.
import { useEffect, useState } from "react";
import { findingWords } from "../shared/check-wording";
import { CATEGORY_LABELS, CLASSIFICATION_LABELS, type EvaluationView } from "../shared/evaluation";
import type { ApplicationStatus, ApplicationValidationReport, JobFolderSummary } from "../shared/schemas";
import { effectiveStatus } from "../shared/tracker";
import { checkCountLabel, messageOf, plural } from "./app-shared";
import { DocInline } from "./DocInline";
import { EditableLine, useFieldEdits } from "./EditableLine";
import { Loading, Problem } from "./States";
import { theirWords } from "../shared/whose";

/** Plain titles for the checker's codes (U137): one group per kind, so nobody reads codes or the same line twice. */
const MATCHED_SKILLS = "Skills Agy matched in other words";
const ISSUE_KINDS: Array<[RegExp, string]> = [
  [/GROUNDING|BEYOND_EVIDENCE|PAST_FRAMING/, "Lines your evidence doesn't clearly back"],
  [/PLAN_MISMATCH|DENSITY/, "Resume length differs from your base resume"],
  [/RESUME_TAILORING/, "Little changed from your base resume"],
  [/SINGLE_INSTANCE/, "Lines about one time"],
  [/CONFIDENTIAL_NAME/, "Private client or partner names"],
  [/RESUME_CONTENT_INVALID/, "Resume doesn't match your base resume"],
  [/OLD_CONTACT/, "Old contact details"],
  [/EDITED_BY_USER/, "Parts you changed yourself"],
  [/COVER_/, "Cover letter"],
  [/FIT_|EVALUATION/, "Fit evaluation"],
  [/ATS/, "PDF text for applicant systems"],
  // The draft's own records, each named by what is wrong (U207): a bare "Draft files" with a count said nothing.
  [/MANIFEST_STALE|CANONICAL_BASELINE_STALE/, "Career files changed after drafting"],
  [/RUN_STOPPED/, "Draft run stopped before it finished"],
  [/VALIDATION_BUDGET/, "Agy's check on this draft is used up"],
  // These compare the draft's record IDs (run, snapshot, evidence map), never line text, so only a new draft fixes them.
  [/RUN_|SNAPSHOT_|INPUT_|JOB_ID_|EVIDENCE_MAP_MISMATCH|CANONICAL_BASELINE_(?!MISSING)/, "This draft's records are out of step. Draft it again"],
  // The evidence map is missing: the drafts stay reviewable, their lines just weren't machine-checked.
  [/EVIDENCE_MAP_INCOMPLETE/, "Lines weren't checked against your evidence"],
  [/KEYWORD_REWORDED/, MATCHED_SKILLS],
  [/KEYWORDS_MISSING|SKILL_MISSING/, "Keywords the resume leaves out"],
  [/STALE|MISSING/, "Missing or out-of-date document"],
];
export const issueKind = (code: string) => theirWords(ISSUE_KINDS.find(([pattern]) => pattern.test(code))?.[1] ?? "Other things to check");
const issueWhere = (artifact: string) => /resume/i.test(artifact) ? "Resume" : /cover/i.test(artifact) ? "Cover letter" : /evaluation/i.test(artifact) ? "Evaluation" : null;

/**
 * The last check's findings, grouped by kind (U137, #299): each group is one line with where it is and how many;
 * open it for the affected lines, one per row, with what is wrong and what to do (`findingWords`, #581). Codes are in the
 * tooltip for builders.
 */
/** One reason, said once: the same message with the line-specific names taken out is one reason. */
function reasons(items: ApplicationValidationReport["issues"]): Map<string, ApplicationValidationReport["issues"]> {
  const out = new Map<string, ApplicationValidationReport["issues"]>();
  for (const item of items) { const { what } = findingWords(item); out.set(what, [...(out.get(what) ?? []), item]); }
  return out;
}
const plainLine = (text: string) => text.replace(/\*\*|__|`/g, "").replace(/\s+/g, " ").trim();

/** The stale notice names the career files that changed (U207), so the user knows why a redraft is worth it. */
export function staleCopy(changed: string[]): string {
  const names = [...new Set(changed.map((path) => path.split("/").pop() ?? path))];
  if (!names.length) return theirWords("Your career files changed after this draft was written. Draft it again to use them.");
  const list = names.length > 3 ? `${names.slice(0, 3).join(", ")} and ${names.length - 3} more` : names.join(", ");
  return `${list} changed after this draft was written. Draft it again to use ${names.length === 1 ? "it" : "them"}.`;
}

const matchedSkills = (issues: ApplicationValidationReport["issues"]) => issues.filter((issue) => issueKind(issue.code) === MATCHED_SKILLS);

/** A passed check's line. A skill that rests on Agy's reading alone is named first, so nobody sends it unseen (#574). */
export function validatedCopy(issues: ApplicationValidationReport["issues"], sent = false): string {
  // Once applied there is nothing left to do before sending (U208): the findings stay, as notes.
  if (sent) return issues.length ? `Checked. ${plural(issues.filter((issue) => issue.severity !== "error").length || issues.length, "note")} from the last check.` : "Checked.";
  const count = matchedSkills(issues).length;
  // The same count as the header and the findings below (#581).
  if (issues.length > count) return `Checked, with ${checkCountLabel(0, issues.length)} before you send it${count ? `, first the ${plural(count, "skill")} Agy matched in other words` : ""}.`;
  return count ? `Checked. Before you send it, look at the ${plural(count, "skill")} Agy matched in other words, below.` : "Checked. The check found nothing to look at.";
}

/** What became of the posting's keywords: ones not counted, and skills taken off the resume (#574). */
export function KeywordNotes({ notes }: { notes: string[] }) {
  if (!notes.length) return null;
  return <section className="keyword-notes" aria-label="The posting's keywords"><h3 className="check-band">The posting's keywords</h3><ul>{notes.map((note) => <li key={note}>{note}</li>)}</ul></section>;
}

/** The check's findings under the chip's own words (U207): "N to fix" (errors), then "N to check" (warnings). */
export function CheckIssues({ issues, sent = false }: { issues: ApplicationValidationReport["issues"]; sent?: boolean }) {
  const errors = issues.filter((issue) => issue.severity === "error");
  const warnings = issues.filter((issue) => issue.severity !== "error");
  return <div className="check-issues" aria-label="Findings from the last check">
    {errors.length > 0 && <><h3 className="check-band">{checkCountLabel(errors.length, 0)}</h3><CheckGroups issues={errors} /></>}
    {warnings.length > 0 && <><h3 className="check-band">{sent ? plural(warnings.length, "note") : checkCountLabel(0, warnings.length)}</h3><CheckGroups issues={warnings} /></>}
  </div>;
}

function CheckGroups({ issues }: { issues: ApplicationValidationReport["issues"] }) {
  const groups = new Map<string, ApplicationValidationReport["issues"]>();
  // Matched skills come first and open: the user decides on each one (#574).
  for (const issue of [...matchedSkills(issues), ...issues.filter((item) => !matchedSkills(issues).includes(item))]) groups.set(issueKind(issue.code), [...(groups.get(issueKind(issue.code)) ?? []), issue]);
  return <>
    {[...groups.entries()].map(([title, items]) => {
      const error = items.some((item) => item.severity === "error");
      const where = [...new Set(items.map((item) => issueWhere(item.artifact)).filter(Boolean))].join(" · ");
      return <details key={title} className={`check-group ${error ? "is-error" : "is-warning"}${title === MATCHED_SKILLS ? " is-matched" : ""}`} open={title === MATCHED_SKILLS}>
        <summary title={[...new Set(items.map((item) => item.code))].join(", ")}><span className="check-dot" aria-hidden="true" /><span className="check-title">{title}</span>{where && <span className="check-where">{where}</span>}<span className="check-count tabular">{items.length}</span></summary>
        <ul>{[...reasons(items).entries()].map(([message, lines]) => <li key={message}>
          <span className="check-reason">{message}</span>
          {lines.some((line) => line.explanation?.sentence) && <ul className="check-lines">{lines.filter((line) => line.explanation?.sentence).map((line, index) => { const text = plainLine(line.explanation!.sentence!); return <li key={index} title={text}>{text}</li>; })}</ul>}
          <small>{findingWords(lines.find((line) => line.severity === "error") ?? lines[0]!).todo}</small>
        </li>)}</ul>
      </details>;
    })}
  </>;
}

const MATCH_TONE: Record<string, string> = { direct: "met", strong_transferable: "met", adjacent_transferable: "learnable", unclear: "learnable", gap: "gap" };
const MUST_LABEL: Record<string, string> = { met: "Met", learnable: "To learn", blocker: "Blocker" };
const gateLine = (gate: string) => gate.startsWith("manual review") ? "Has a blocker" : gate === "accepted" ? "At or above your bar" : "Below your bar";

/**
 * The fit evaluation drawn from data (#306): the score, Agy's three lines when it wrote them, and one row per
 * requirement and must-have. No document sheet (U140); evaluation.md is for export only.
 */
export function EvaluationPanel({ jobId, view, stretch }: { jobId: string; view: EvaluationView; stretch: JobFolderSummary["stretch"] }) {
  // Agy leaves a line it can't support empty; the user fills or corrects it in place (#309).
  const { edits, save } = useFieldEdits(jobId);
  const lines = [["Strength", "topStrength", view.topStrength], ["Main gap", "mainGap", view.mainGap], ["Recommendation", "recommendation", view.recommendation]] as const;
  return <div className="eval">
    <section className="panel eval-head">
      <p className="eval-score"><strong className="tabular">{view.score.toFixed(1)}</strong><span className="muted"> / 5</span></p>
      <p className="eval-meta">{view.confidence[0]!.toUpperCase()}{view.confidence.slice(1)} confidence · {gateLine(view.gateStatus)}{view.learnablePenalty > 0 ? ` · −${view.learnablePenalty.toFixed(2)} for things to learn` : ""}</p>
      <dl className="eval-lines">{lines.map(([label, key, text]) => <div key={key}><dt>{label}</dt><dd><EditableLine label={label} fieldKey={`evaluation.${key}`} agy={text} edits={edits} onSave={save} multiline /></dd></div>)}</dl>
      {stretch && <StretchSummary stretch={stretch} />}
    </section>
    <section className="panel">
      <h2>Requirements</h2>
      <ul className="eval-rows">{view.requirements.map((row, index) => <li key={`${index}-${row.requirement}`}>
        <span className="eval-req">{row.requirement}</span>
        <span className="eval-area muted">{CATEGORY_LABELS[row.category] ?? row.category} · <span className="tabular">{row.weight}%</span></span>
        <span className={`eval-chip is-${MATCH_TONE[row.classification] ?? "gap"}`} title={row.hasEvidence ? "Backed by a record" : "No record cited"}>{CLASSIFICATION_LABELS[row.classification] ?? row.classification}</span>
      </li>)}</ul>
    </section>
    {view.mustHaves.length > 0 && <section className="panel">
      <h2>Must-haves</h2>
      <ul className="eval-rows">{view.mustHaves.map((row, index) => <li key={`${index}-${row.requirement}`}>
        <span className="eval-req">{row.requirement}{row.note && <span className="eval-note muted">{row.note}</span>}</span>
        <span className={`eval-chip is-${row.status === "blocker" ? "gap" : row.status}`}>{MUST_LABEL[row.status]}</span>
      </li>)}</ul>
    </section>}
  </div>;
}

const STRETCH_LABEL = { low: "low", medium: "medium", high: "high" } as const;
const STRETCH_LEVEL = ["As evidence", "Reworded", "Framed stronger", "Not supported"] as const;

/** How far the drafts reach past the evidence: shown beside fit, never part of it. */
function StretchSummary({ stretch }: { stretch: NonNullable<JobFolderSummary["stretch"]> }) {
  return <details className={`stretch-summary is-${stretch.level}`}>
    <summary title={theirWords("How far the resume and letter reach past your evidence. Open for the lines.")}>Stretch {STRETCH_LABEL[stretch.level]}, {stretch.tailoredPercent}% of the resume tailored</summary>
    <p className="muted">{theirWords("How far the resume and letter reach past your evidence.")} {stretch.counts.unsupported} not supported, {stretch.counts.framed} framed stronger, {stretch.counts.reworded} reworded, {stretch.counts.asEvidence} as the evidence says.</p>
    {stretch.top.length > 0 && <ul className="stretch-lines">{stretch.top.map((line) => <li key={line.text}><span className="stretch-tag">{STRETCH_LEVEL[line.level]}</span> {line.text.replace(/[*_`]/g, "")}<span className="muted"> ({line.artifact === "resume" ? "resume" : "letter"}) {line.reason}</span></li>)}</ul>}
  </details>;
}

/** What the last check found, a new check, and how well the job fits: one page to look things up, never the next step. */
export function JobChecks({ job, status, loading, evaluationPath, onStatus }: { job: JobFolderSummary; status: ApplicationStatus | null; loading: boolean; /** evaluation.md, for a job rated before the app kept its rating as data. */ evaluationPath: string | null; onStatus: (status: ApplicationStatus) => void }) {
  const [checking, setChecking] = useState(false);
  const [problem, setProblem] = useState("");
  const [said, setSaid] = useState("");
  useEffect(() => { setProblem(""); setSaid(""); }, [job.id]);
  async function check() {
    setChecking(true); setProblem(""); setSaid("");
    try {
      const report = await window.sensei.jobs.validateApplication(job.id);
      onStatus(await window.sensei.jobs.getApplicationStatus(job.id));
      setSaid(report.issues.length ? `Checked just now: ${plural(report.issues.length, "finding")}.` : "Checked just now: nothing found.");
    } catch (caught) { setProblem(messageOf(caught, "The check could not run.")); }
    finally { setChecking(false); }
  }
  if (loading && !status) return <Loading>Reading the last check…</Loading>;
  const issues = status?.validation?.issues ?? [];
  const sent = effectiveStatus(job) !== "saved";
  const missing = status?.validation?.ats?.missingFields ?? [];
  const copy: Record<ApplicationStatus["state"], string> = {
    not_started: "Nothing is written yet, so there is nothing to check.",
    snapshot_ready: "Nothing is written yet, so there is nothing to check.",
    matched: "Rated. Nothing is written yet, so there is nothing to check.",
    drafted: "Not checked since it was written.",
    validated: validatedCopy(issues, sent),
    stale: staleCopy(status?.changedSources ?? []),
    invalid: "The last check found something to fix.",
  };
  return <div className="job-checks">
    <section className="panel" aria-label="Checks">
      <div className="job-checks-head"><p>{status ? copy[status.state] : "The last check could not be read."}</p>
        {job.hasApplicationMaterials && <button className="btn-quiet" disabled={checking} onClick={() => void check()}>{checking ? "Checking…" : "Check again"}</button>}</div>
      {said && <p role="status">{said}</p>}
      {problem && <Problem>{problem}</Problem>}
      {issues.length > 0 && job.hasApplicationMaterials && <CheckIssues issues={issues} sent={sent} />}
      {job.hasApplicationMaterials && <KeywordNotes notes={status?.validation?.keywordNotes ?? []} />}
      {missing.length > 0 && <p>An application system may not find these in the PDF: {missing.join(", ")}.</p>}
    </section>
    {(status?.evaluation || evaluationPath) && <section aria-label="Fit">
      <h2>{FEATURES.candidates ? "How they fit" : "How you fit"}</h2>
      {status?.evaluation ? <EvaluationPanel jobId={job.id} view={status.evaluation} stretch={job.stretch} /> : <DocInline path={evaluationPath} label="evaluation" />}
    </section>}
  </div>;
}
