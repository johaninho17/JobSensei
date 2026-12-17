// A round's prep and the job's company research drawn from the JSON Agy writes (#307, ledger U140): Bento panels,
// rows, and real tables, never a document sheet and never Markdown parsed by heading. The round page falls back to
// the Markdown only when the user edited a file by hand (electron/interview-render.ts `interviewDocData`).
import { NO_REQUIREMENTS_LINE, type DebriefAnalysis, type Prep, type Research } from "../shared/interview-docs";
import type { QuestionBank } from "../shared/question-bank";
import { EditableLine, useFieldEdits } from "./EditableLine";

type Fact = Research["roleDecoded"][number];

function FactLine({ fact }: { fact: Fact }) {
  const source = fact.source && /^https?:\/\//.test(fact.source) ? <a href={fact.source} target="_blank" rel="noreferrer">source</a> : fact.source ?? null;
  return <li>
    <span>{fact.text}</span>
    {(fact.date || source || fact.inferred) && <small className="ivd-meta muted">{[fact.date, fact.inferred ? "inferred" : null].filter(Boolean).join(" · ")}{source && <>{fact.date || fact.inferred ? " · " : ""}{source}</>}</small>}
  </li>;
}

function Facts({ title, facts }: { title: string; facts: Fact[] }) {
  if (!facts.length) return null;
  return <section className="overview-panel ivd-panel"><h2>{title}</h2><ul className="ivd-list">{facts.map((fact, index) => <FactLine key={index} fact={fact} />)}</ul></section>;
}

const FIT_LABEL: Record<Research["requirementMatch"][number]["fit"], string> = { met: "Met", learnable: "To learn", gap: "Gap" };

export function ResearchPanels({ jobId, research }: { jobId: string; research: Research }) {
  const { edits, save } = useFieldEdits(jobId);
  return <div className="ivd">
    <Facts title="The role, decoded" facts={research.roleDecoded} />
    <section className="overview-panel ivd-panel">
      <h2>Their requirements and you</h2>
      {research.requirementMatch.length ? <ul className="eval-rows">{research.requirementMatch.map((row, index) => <li key={index}>
        <span className="eval-req">{row.requirement}<span className="eval-note muted">{row.cue}</span></span>
        <span />
        <span className={`eval-chip is-${row.fit}`}>{FIT_LABEL[row.fit]}</span>
      </li>)}</ul> : <p className="ivd-text muted">{NO_REQUIREMENTS_LINE}</p>}
    </section>
    <section className="overview-panel ivd-panel">
      <h2>Pay</h2>
      <p className="ivd-text"><EditableLine label="Pay" fieldKey="research.pay" agy={research.pay} edits={edits} onSave={save} /></p>
    </section>
    {research.wordsToKnow.length > 0 && <section className="overview-panel ivd-panel">
      <h2>Words to know</h2>
      <dl className="ivd-terms">{research.wordsToKnow.map((word) => <div key={word.term}><dt>{word.link ? <a href={word.link} target="_blank" rel="noreferrer">{word.term}</a> : word.term}</dt><dd>{word.definition}</dd></div>)}</dl>
    </section>}
    <Facts title="What they sell" facts={research.whatTheySell} />
    <Facts title="Recent news" facts={research.recentNews} />
    <section className="overview-panel ivd-panel"><h2>Competitors</h2><p className="ivd-text"><EditableLine label="Competitors" fieldKey="research.competitors" agy={research.competitors} edits={edits} onSave={save} multiline /></p></section>
    <Facts title="Their interview process" facts={research.interviewProcess} />
  </div>;
}

/** Prep beyond the key points and reminders (the round page draws those): what to learn, the stage sections, stories. */
export function PrepPanels({ prep }: { prep: Prep }) {
  return <>
    <section className="overview-panel ivd-panel"><h2>Learn before the interview</h2><ul className="ivd-list">{prep.learnBeforeInterview.map((item) => <li key={item}>{item}</li>)}</ul></section>
    {prep.sections.map((section) => <section key={section.heading} className="overview-panel ivd-panel">
      <h2>{section.heading}</h2>
      {section.points.length > 0 && <ul className="ivd-list">{section.points.map((point) => <li key={point}>{point}</li>)}</ul>}
      {section.tables.map((table, index) => <div key={index} className="ivd-table-wrap">
        {table.title && <h3>{table.title}</h3>}
        <table className="ivd-table"><thead><tr>{table.columns.map((column) => <th key={column}>{column}</th>)}</tr></thead>
          <tbody>{table.rows.map((row, rowIndex) => <tr key={rowIndex}>{row.map((value, cell) => <td key={cell}>{value}</td>)}</tr>)}</tbody></table>
      </div>)}
    </section>)}
    <section className="overview-panel ivd-panel">
      <h2>Which story to use</h2>
      <dl className="ivd-terms">{prep.storyMap.map((row) => <div key={row.question}><dt>{row.question}</dt><dd>{row.story}</dd></div>)}</dl>
    </section>
  </>;
}

/** A round's debrief (#308): what was asked, what the prep missed, signals, and what changes next. Scores and stories
 * live in each recording's review, shown below these panels. */
export function DebriefPanels({ jobId, roundId, debrief }: { jobId: string; roundId: string; debrief: DebriefAnalysis }) {
  const { edits, save } = useFieldEdits(jobId);
  const missed = debrief.questionsAsked.filter((asked) => !asked.inPrep).length;
  return <div className="ivd">
    {debrief.questionsAsked.length > 0 && <section className="overview-panel ivd-panel">
      <h2>Questions asked{missed ? <small className="muted"> · {missed} not in prep</small> : null}</h2>
      <ul className="eval-rows">{debrief.questionsAsked.map((asked, index) => <li key={index}>
        <span className="eval-req">{asked.question}{asked.followUps.length > 0 && <span className="eval-note muted">{asked.followUps.join(" · ")}</span>}</span>
        <span />
        <span className={`eval-chip ${asked.inPrep ? "is-met" : "is-gap"}`}>{asked.inPrep ? "In prep" : "Missed"}</span>
      </li>)}</ul>
    </section>}
    {debrief.interviewerSignals.length > 0 && <section className="overview-panel ivd-panel"><h2>What they signalled</h2><ul className="ivd-list">{debrief.interviewerSignals.map((signal) => <li key={signal}>{signal}</li>)}</ul></section>}
    <section className="overview-panel ivd-panel">
      <h2>Next steps</h2>
      <p className="ivd-text"><EditableLine label="Next steps" fieldKey={`debrief.${roundId}.nextSteps`} agy={debrief.nextSteps} edits={edits} onSave={save} multiline /></p>
      {debrief.reportedRounds.length > 0 && <ul className="ivd-list">{debrief.reportedRounds.map((round) => <li key={round.label}>{[round.label, round.interviewer, round.format].filter(Boolean).join(" · ")}</li>)}</ul>}
    </section>
    {debrief.nextRoundChanges.length > 0 && <section className="overview-panel ivd-panel"><h2>For the next round</h2><ul className="ivd-list">{debrief.nextRoundChanges.map((change) => <li key={change}>{change}</li>)}</ul></section>}
  </div>;
}

/** The round's three key points and pre-call reminders, for places that show prep without the round page's strip. */
export function PrepFocus({ prep }: { prep: Prep }) {
  return <>
    <section className="overview-panel ivd-panel"><h2>3 things to get across</h2><ol className="ivd-list">{prep.keyPoints.map((point) => <li key={point.text} title={point.ids.join(", ") || undefined}>{point.text}</li>)}</ol></section>
    {prep.beforeYouStart.length > 0 && <section className="overview-panel ivd-panel"><h2>Before you start</h2><ul className="ivd-list">{prep.beforeYouStart.map((item) => <li key={item}>{item}</li>)}</ul></section>}
  </>;
}

/** The round's questions as a short list (#320): each question with the point to land on, no scripted answers. */
export function QuestionList({ bank }: { bank: QuestionBank }) {
  return <>
    <section className="overview-panel ivd-panel"><h2>Likely questions</h2>
      <ol className="ivd-list">{bank.primary.map((card) => <li key={card.question}><span>{card.question}</span><small className="ivd-meta muted">Land on: {card.landOn}</small></li>)}</ol>
    </section>
    {bank.gaps.length > 0 && <section className="overview-panel ivd-panel"><h2>Gaps they may probe</h2>
      <ol className="ivd-list">{bank.gaps.map((card) => <li key={card.question}><span>{card.question}</span><small className="ivd-meta muted">Land on: {card.landOn}</small></li>)}</ol>
    </section>}
    {bank.questionsToAsk.length > 0 && <section className="overview-panel ivd-panel"><h2>Questions to ask them</h2><ul className="ivd-list">{bank.questionsToAsk.map((question) => <li key={question}>{question}</li>)}</ul></section>}
  </>;
}
