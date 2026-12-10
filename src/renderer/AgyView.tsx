// The Agy page: what Agy can do for you, as buttons, and how it uses your data. `src/shared/agy-actions.ts` owns the
// list of actions; the text of "How it works" is docs/app/how-agy-uses-it.md (the same owner the Docs page reads).
import { useEffect, useState } from "react";
import type { AgyActivity } from "../shared/schemas";
import { DocArticle } from "./DocArticle";
import howAgy from "../../docs/app/how-agy-uses-it.md?raw";
import { AGY_ACTION_GROUPS, buildAgyActions, type AgyAction, type AgyActionContext } from "../shared/agy-actions";
import type { AgyBehavior } from "../shared/agy-behavior";
import { AgyMemory } from "./AgyMemory";
import { AgyConversations } from "./AgyConversations";
import { Section } from "./Section";
import { AgyModels } from "./AgyModels";
import { AgyBehaviorSettings } from "./AgyBehaviorSettings";
import { SubTabs, SubTabPanel } from "./SubTabs";
import { PageHead } from "./BentoPrimitives";

type AgyTab = "actions" | "activity" | "behavior" | "conversations" | "memory" | "how";
/** Actions · Behavior ▾ (Behavior, Memory) · History ▾ (Activity, Conversations) · How it works (#239). */
const TABS: Array<{ id: AgyTab; label: string; group?: string }> = [{ id: "actions", label: "Actions" }, { id: "behavior", label: "Behavior", group: "Behavior" }, { id: "memory", label: "Memory", group: "Behavior" }, { id: "activity", label: "Activity", group: "History" }, { id: "conversations", label: "Conversations", group: "History" }, { id: "how", label: "How it works" }];

const remembered = (): AgyTab => {
  try { const value = window.localStorage.getItem("sensei-agy-tab"); return TABS.some((tab) => tab.id === value) ? value as AgyTab : "actions"; } catch { return "actions"; }
};

export function AgyView({ context, saved, onSaveBehavior, busyLabel, onRun: runInApp, onShowAgy, onOpenActivity }: { /** Opens what an activity row is about (a job tab or a page). */ onOpenActivity?: (open: AgyActivity["open"]) => void; context: AgyActionContext; /** The settings in the profile (`preferences.agy`). */ saved: AgyBehavior; onSaveBehavior: (next: AgyBehavior) => Promise<void>; /** The job Agy is working on now, if any. */ busyLabel: string | null; onRun: (action: AgyAction) => void; /** Opens the Agy panel. */ onShowAgy: () => void }) {
  const [tab, setTab] = useState<AgyTab>(remembered);
  const actions = buildAgyActions(context);
  // "Open an earlier conversation" is this page's own tab; everything else runs through the app (#110).
  const onRun = (action: AgyAction) => { if (action.run.kind === "app" && action.run.call === "open-conversations") selectTab("conversations"); else runInApp(action); };
  const selectTab = (next: AgyTab) => { setTab(next); try { window.localStorage.setItem("sensei-agy-tab", next); } catch { /* not remembered */ } };
  return <section className="agy-home">
    <PageHead title="Agy" tip="Everything Agy can do for you, in one place: actions you can send, what it did, how it behaves, your conversations, and what it remembers. Actions run in the Agy panel unless the row says Background or In the app; open a row to see exactly what it sends." />
    <SubTabs<AgyTab> idPrefix="agy" label="Agy sections" value={tab} tabs={TABS}
      onChange={selectTab} />
    <SubTabPanel idPrefix="agy" value={tab}>
      {tab === "actions" && <>
        {busyLabel && <p className="agy-busy" role="status">Agy is working on {busyLabel}. A request sent now waits its turn or asks before interrupting.</p>}
        {AGY_ACTION_GROUPS.map((group) => {
          const items = actions.filter((action) => action.group === group);
          if (!items.length) return null;
          return <Section key={group} id={`agy-actions-${group.toLowerCase().replace(/\s+/g, "-")}`} title={group === "This job" && context.job ? `This job: ${context.job.name}` : group} count={items.length}>
            {/* Each action is one row you click; what it does is the tooltip, Run or Open shows on hover (#241). */}
            <ul className="agy-actions">{items.map((action) => <li key={action.id}>
              <button className="agy-action-row" disabled={Boolean(action.unavailable)} title={action.unavailable ?? action.what} onClick={() => onRun(action)}>
                <strong>{action.label}</strong>
                {action.unavailable ? <span className="agy-where">{action.unavailable}</span> : action.where !== "Agy panel" && <span className="agy-where">{action.where}</span>}
                <span className="agy-action-go" aria-hidden="true">{action.run.kind === "app" && action.run.call.startsWith("open") ? "Open" : "Run"} ›</span>
              </button>
            </li>)}</ul>
          </Section>;
        })}
        {!context.job && <p className="muted">Open a job to see its actions here.</p>}
        <AgyModels saved={saved} onSave={onSaveBehavior} />
      </>}
      {tab === "activity" && <ActivityTab onOpen={onOpenActivity} />}
      {tab === "behavior" && <AgyBehaviorSettings saved={saved} onSave={onSaveBehavior} />}
      {tab === "memory" && <AgyMemory />}
      {tab === "conversations" && <AgyConversations onOpened={onShowAgy} />}
      {tab === "how" && <DocArticle text={howAgy} label="How it works sections" />}
    </SubTabPanel>
  </section>;
}

const RESULT_LABEL: Record<AgyActivity["result"], string> = { running: "Running", passed: "Done", warnings: "Done, with things to check", failed: "Failed" };
const duration = (value: number | null) => value === null ? "" : value < 60 ? `${value}s` : `${Math.floor(value / 60)}m ${value % 60}s`;

/** Everything Agy did, in the panel and in the background, in one list (#33; data: electron/agy-activity.ts). */
function ActivityTab({ onOpen }: { onOpen?: (open: AgyActivity["open"]) => void }) {
  const [entries, setEntries] = useState<AgyActivity[] | null>(null);
  const [failed, setFailed] = useState(false);
  const load = () => void window.sensei.app.agyActivity().then(setEntries).catch(() => setFailed(true));
  useEffect(() => { load(); const timer = window.setInterval(load, 15_000); return () => window.clearInterval(timer); }, []);
  if (failed) return <p className="inline-error" role="alert">Couldn't read Agy's activity.</p>;
  if (!entries) return <p className="muted">Reading Agy's activity…</p>;
  if (!entries.length) return <p className="muted">Nothing yet. Runs from the Agy panel and the background (job search, written answers, filing your Today answers) show here.</p>;
  return <ul className="agy-activity">{entries.map((entry) => <li key={entry.id} className={`is-${entry.result}`}>
    <span className="agy-activity-when"><time dateTime={entry.at}>{new Date(entry.at).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}</time><small>{entry.where === "panel" ? "Agy panel" : "Background"}</small></span>
    <span className="agy-activity-what"><strong>{entry.label}</strong><small>{[RESULT_LABEL[entry.result], duration(entry.durationSeconds), entry.detail].filter(Boolean).join(" · ")}</small></span>
    {onOpen && <button className="btn-link" onClick={() => onOpen(entry.open)}>Open</button>}
  </li>)}</ul>;
}

/** Behavior → How Job Search ranks matches (#39); weights in fit points (src/shared/job-search.ts `rankParts`). */
