/**
 * Agy page → Actions: the model each task runs on, conversation settings, and usage (#110). Every control saves on
 * change; nothing here opens the Console. Defaults, fallbacks, and the choice live in src/shared/agy-models.ts.
 */
import { useEffect, useState } from "react";
import { AGY_TASKS, TASK_DEFAULTS, agyPlanLabel, hydrogenOnly, modelName, poolLabel, taskDefaultFor, type AgyTask } from "../shared/agy-models";
import { CONTINUE_LIMIT, agyBehaviorSchema, type AgyBehavior } from "../shared/agy-behavior";
import type { AgyUsageView } from "../shared/schemas";
import { Section } from "./Section";
import { toast } from "./app-shared";

type ModelInfo = { id: string; name: string };
const nameOf = (models: ModelInfo[], id: string | null) => (id ? models.find((model) => model.id === id)?.name ?? modelName(id) : "Agy's default");
const tokens = (count: number) => count >= 1_000_000 ? `${(count / 1_000_000).toFixed(1)}M` : count >= 1000 ? `${Math.round(count / 1000)}K` : String(count);
const resetText = (iso: string | null) => {
  if (!iso) return "";
  const hours = Math.max(0, (Date.parse(iso) - Date.now()) / 3_600_000);
  return hours < 1 ? "resets within the hour" : hours < 48 ? `resets in ${Math.round(hours)} h` : `resets in ${Math.round(hours / 24)} days`;
};

export function AgyModels({ saved, onSave }: { saved: AgyBehavior; onSave: (next: AgyBehavior) => Promise<void> }) {
  const [models, setModels] = useState<ModelInfo[]>([]);
  const [usage, setUsage] = useState<AgyUsageView | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [savingTask, setSavingTask] = useState<AgyTask | "continue" | null>(null);
  const load = (fresh = false) => {
    setRefreshing(true);
    void window.sensei.terminal.usage?.(fresh).then(setUsage, () => setUsage(null)).finally(() => setRefreshing(false));
  };
  useEffect(() => { void window.sensei.terminal.models?.().then(setModels, () => setModels([])); load(); }, []);

  const save = async (next: AgyBehavior, what: AgyTask | "continue", message: string) => {
    setSavingTask(what);
    try { await onSave(agyBehaviorSchema.parse(next)); toast(message); load(); } catch { toast("Couldn't save. Try again."); } finally { setSavingTask(null); }
  };
  const setTask = (task: AgyTask, model: string | null) => {
    const label = TASK_DEFAULTS[task].label;
    void save({ ...saved, taskModels: { ...saved.taskModels, [task]: model } }, task, model ? `✓ ${label} now runs on ${nameOf(models, model)}.` : `✓ ${label} is back on its default, ${nameOf(models, taskDefaultFor(task, models.map((entry) => entry.id)).model)}.`);
  };
  // Only tasks this edition runs (the Recruiter Edition has no Job Search, interviews, written answers, analysis, or filing).
  const tasks = AGY_TASKS.filter((task) => task === "search" || task === "ratings" ? FEATURES.jobSearch
    : task === "interviewPrep" || task === "reviews" ? FEATURES.interviews
    : task === "answers" ? FEATURES.applicationQuestions
    : task === "analysis" ? FEATURES.dataAnalysis
    : task === "filing" ? FEATURES.profileQuestions : true);

  return <>
    <Section id="agy-models" title="Models" count={tasks.length}>
      {agyPlanLabel(models.map((model) => model.id)) && <p className="muted">{agyPlanLabel(models.map((model) => model.id))}{hydrogenOnly(models.map((model) => model.id)) ? ", so every task runs on Hydrogen." : "."}</p>}
      <ul className="agy-actions agy-models">{tasks.map((task) => {
        const info = { ...TASK_DEFAULTS[task], ...taskDefaultFor(task, models.map((model) => model.id)) };
        const chosen = saved.taskModels[task];
        const pick = usage?.picks[task];
        const ids = [...new Set([info.model, info.fallback, ...(chosen ? [chosen] : []), ...models.map((model) => model.id)])];
        return <li key={task}>
          <div>
            <strong>{info.label}</strong>
            <p className="muted" title={info.why}>{info.what}</p>
            {pick?.note && <p className="behavior-error" role="status">{pick.note}</p>}
          </div>
          <label className="behavior-field"><span className="sr-only">{info.label} model</span>
            <select value={chosen ?? ""} disabled={savingTask === task} onChange={(event) => setTask(task, event.target.value || null)}>
              <option value="">Default: {nameOf(models, info.model)}</option>
              {ids.filter((id) => id !== info.model || chosen === id).map((id) => <option key={id} value={id}>{nameOf(models, id)}</option>)}
            </select>
          </label>
          {chosen ? <button className="btn-quiet" disabled={savingTask === task} onClick={() => setTask(task, null)}>Reset</button> : null}
        </li>;
      })}</ul>
      {!models.length && <p className="muted">Agy's model list isn't available right now; the defaults still apply.</p>}
      {!FEATURES.candidates && <label className="search-check">
        <input type="checkbox" checked={saved.continueAcrossJobs} disabled={savingTask === "continue"} onChange={(event) => void save({ ...saved, continueAcrossJobs: event.target.checked }, "continue", event.target.checked ? "✓ Queued jobs continue one conversation." : "✓ Each queued job starts a new conversation.")} />
        Continue one conversation across queued jobs (faster; cleared every {CONTINUE_LIMIT} jobs)
      </label>}
    </Section>
    <Section id="agy-usage" title="Usage">
      {usage?.limits.length ? <ul className="agy-quota">{usage.limits.map((limit) => <li key={`${limit.pool}-${limit.window}`}>
        <span>{poolLabel(limit.pool)} · {limit.window === "weekly" ? "this week" : "five hours"}</span>
        <meter min={0} max={100} low={15} high={40} optimum={100} value={limit.remaining} aria-label={`${limit.remaining}% left`} />
        <span className="tabular">{limit.remaining}% left{limit.resetsAt ? `, ${resetText(limit.resetsAt)}` : ""}</span>
      </li>)}</ul> : <p className="empty-line">Quota isn't available right now.</p>}
      {usage && usage.tasks.some((row) => row.runs) && <table className="agy-usage-table">
        <thead><tr><th>Last 7 days</th><th>Runs</th><th>Tokens</th><th>Fallbacks</th><th>Last model</th></tr></thead>
        <tbody>{usage.tasks.filter((row) => row.runs).map((row) => <tr key={row.task}>
          <td>{TASK_DEFAULTS[row.task].label}</td><td className="tabular">{row.runs}{row.failed ? ` (${row.failed} failed)` : ""}</td>
          <td className="tabular">{tokens(row.totalTokens)}</td><td className="tabular">{row.fallbacks}</td><td>{nameOf(models, row.lastModel)}</td>
        </tr>)}</tbody>
      </table>}
      <button className="btn-quiet" disabled={refreshing} onClick={() => load(true)}>{refreshing ? "Reading…" : "Refresh"}</button>
    </Section>
  </>;
}
