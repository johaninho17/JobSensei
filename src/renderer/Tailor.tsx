// Profile → Tailor (#836): pick a kind of job, see what it is judged by, and get a resume and letter for it.
import { useEffect, useMemo, useRef, useState } from "react";
import { FORMAT_LABEL, JOB_TYPES, findJobTypes, jobType } from "../shared/job-types";
import type { TailorState } from "../shared/schemas";
import { messageOf, toast } from "./app-shared";
import { askConfirm } from "./confirm";
import { DocInline } from "./JobWorkspace";
import { ReadyChip } from "./Documents";
import { Panel, PanelGrid, SectionNav, ViewSwitch } from "./Templates";
import { useUiState } from "./ui-state";

const POLL_MS = 3_000;

export function Tailor({ hasResume, onOpen, onAddResume }: { hasResume: boolean; onOpen: (path: string) => void; onAddResume: () => void }) {
  const [state, setState] = useState<TailorState>({ running: null, made: [] });
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useUiState<string>("tailor:type", JOB_TYPES[0]!.id);
  const [shown, setShown] = useState<"resume" | "cover-letter">("resume");
  const [problem, setProblem] = useState<{ typeId: string; text: string } | null>(null);
  const here = useRef(true);
  const load = () => window.sensei.tailor.state().then((next) => { if (here.current) setState(next); }, () => undefined);
  useEffect(() => {
    here.current = true;
    void load();
    window.addEventListener("sensei-docs-changed", load);
    return () => { here.current = false; window.removeEventListener("sensei-docs-changed", load); };
  }, []);
  // A run started before this page was left ends on its own; the page asks until it has.
  useEffect(() => {
    if (!state.running) return;
    const timer = setInterval(() => void load(), POLL_MS);
    return () => clearInterval(timer);
  }, [state.running]);

  const found = useMemo(() => findJobTypes(query), [query]);
  const type = jobType(picked) ?? JOB_TYPES[0]!;
  const made = state.made.find((set) => set.typeId === type.id) ?? null;
  const running = state.running === type.id;
  const file = made?.files.find((entry) => entry.kind === shown) ?? made?.files[0];

  async function run() {
    if (made?.edited && !await askConfirm({ title: `Replace your edited ${type.title} version?`, body: "You changed it after it was made. Tailoring again writes a new resume and letter over it.", confirmLabel: "Replace it", risk: "loses" })) return;
    setProblem(null);
    setState((now) => ({ ...now, running: type.id }));
    const result = await window.sensei.tailor.run(type.id).catch((caught: unknown) => ({ error: messageOf(caught, "Couldn't tailor it.") }));
    if (result.error) { if (here.current) setProblem({ typeId: type.id, text: result.error }); else toast(result.error); }
    await load();
  }

  return <div className="section-page tailor-page">
    <div className="tailor-list">
      <input type="search" aria-label="Find a job type" placeholder="Find a job type" value={query} onChange={(event) => setQuery(event.target.value)} />
      {found.length ? <SectionNav label="Job types" value={type.id} onChange={setPicked}
        items={found.map((entry) => ({ id: entry.id, label: `${entry.title}${state.made.some((set) => set.typeId === entry.id) ? " ✓" : ""}`, group: query.trim() ? undefined : entry.group }))} />
        : <p className="muted">No job type by that name.</p>}
    </div>
    <div className="section-page-main">
      <header className="tailor-head">
        <div><h2>{type.title}</h2><p className="muted">Also called {type.aka.join(", ")}</p></div>
        {!hasResume ? <button className="btn-primary" onClick={onAddResume}>Add your base resume first</button>
          : running ? <><span role="status">Agy is writing it, about a minute…</span><button className="btn-quiet" onClick={() => void window.sensei.tailor.stop()}>Stop</button></>
          : <button className={made ? "btn-quiet" : "btn-primary"} disabled={Boolean(state.running)} title={state.running ? "Another version is being made" : undefined} onClick={() => void run()}>{made ? "Tailor again" : "Tailor my resume"}</button>}
      </header>
      {problem?.typeId === type.id && <p className="inline-error" role="alert">{problem.text}</p>}
      {made && <Panel title="Your version" className="ready-panel">
        <div className="ready-actions">{made.files.map((entry) => <ReadyChip key={entry.source} kind={entry.kind} source={entry.source} send={entry.pdf} state={entry.state} canMake onOpen={onOpen} onMade={() => void load()} />)}</div>
        <p>{made.named.length === 0 && "Your files don't show this kind of work yet, so little could change. "}Your resume names {made.named.length} of this job's {type.keywords.length} keywords.{made.unnamed.length > 0 && <span className="muted"> Not on it: {made.unnamed.join(", ")}.</span>}</p>
        {made.files.length > 1 && <ViewSwitch label="Your version's documents" value={file!.kind} onChange={setShown} views={[{ id: "resume", label: "Resume" }, { id: "cover-letter", label: "Cover letter" }]} />}
        <DocInline key={`${file!.source}:${made.madeAt}`} path={file!.source} label={shown === "resume" ? "resume" : "cover letter"} />
      </Panel>}
      <PanelGrid>
        <Panel title="What the job is judged by" className="tailor-facts"><ul>{type.duties.map((item) => <li key={item}>{item}</li>)}</ul></Panel>
        <Panel title="What it asks for" className="tailor-facts"><ul>{type.needs.map((item) => <li key={item}>{item}</li>)}</ul><p className="muted">Nice to have: {type.plus.join("; ")}</p></Panel>
      </PanelGrid>
      <PanelGrid>
        <Panel title="Keywords" className="tailor-facts"><p>{type.keywords.join(" · ")}</p><p className="muted">Only the ones your own files show go on your resume.</p></Panel>
        <Panel title="Format" className="tailor-facts"><p>{FORMAT_LABEL[type.format]}. As long as your base resume.</p><p>Lines show first: {type.lead.charAt(0).toLowerCase() + type.lead.slice(1)}.</p></Panel>
      </PanelGrid>
    </div>
  </div>;
}
