// Profile → Interview → Story bank (#800): one row per story in `profile/story_bank.md`, opened below its row and changed
// there, one at a time. The file stays the one source: src/shared/story-bank.ts reads it and changes only the lines of
// what the person edited. The career files stay read only; the story bank is the person's own to edit (I12, U174).
import { useEffect, useState } from "react";
import { parseStoryBank, storyBankExtras, type Story, type StoryEdit, type StoryUse } from "../shared/story-bank";
import { Field } from "./Field";
import { NoValue, RowTable } from "./RowTable";
import { EmptyLine, Loading, Problem } from "./States";
import { PropertyList } from "./Templates";
import { messageOf, plural, toast } from "./app-shared";
import { useUnsavedEdits, whenSaved } from "./unsaved";

const FILE = "profile/story_bank.md";
type Bank = Awaited<ReturnType<typeof window.sensei.content.storyBank>>;
type Form = { title: string; when: string; themes: string; cues: string; shows: string; framingLimit: string };

const formOf = (story: Story): Form => ({ title: story.title, when: story.when ?? "", themes: story.themes.join(", "), cues: story.cues.join("\n"), shows: story.shows ?? "", framingLimit: story.framingLimit });
const editOf = (form: Form): StoryEdit => ({ ...form, themes: form.themes.split(","), cues: form.cues.split("\n") });

/** "2 answers", "1 interview prep": how often, by what for. */
export function usedWords(uses: StoryUse[]): string[] {
  const count = (kind: StoryUse["kind"]) => uses.filter((use) => use.kind === kind).length;
  return [count("answer") ? plural(count("answer"), "answer") : "", count("prep") ? plural(count("prep"), "interview prep") : ""].filter(Boolean);
}

export function StoryBank({ onOpenFile }: { onOpenFile: (path: string) => void }) {
  const [bank, setBank] = useState<Bank | null>(null);
  const [problem, setProblem] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);
  const [changing, setChanging] = useState(false);
  const load = () => window.sensei.content.storyBank().then((next) => { setBank(next); setProblem(""); }).catch((caught) => setProblem(messageOf(caught, "The story bank couldn't be read.")));
  useEffect(() => { void load(); }, []);
  // A story added by a recording shows by itself. While one is being changed the list stays as it was: Save then says the file changed.
  useEffect(() => window.sensei.workspace.onChanged((paths) => { if (!changing && (!paths.length || paths.some((path) => path.startsWith("profile")))) void load(); }), [changing]);
  if (problem) return <Problem>{problem}</Problem>;
  if (!bank) return <Loading>Reading the story bank…</Loading>;
  const stories = parseStoryBank(bank.markdown);
  const extras = storyBankExtras(bank.markdown);
  if (!bank.markdown.trim()) return <EmptyLine>No story bank yet. It is made on your first interview prep.</EmptyLine>;
  const uses = (story: Story) => bank.uses[story.id] ?? [];
  const anyUse = stories.some((story) => uses(story).length > 0);
  const show = (id: string) => whenSaved(() => { setChanging(false); setOpenId(openId === id ? null : id); });
  // Two stories with one number are still two rows.
  const rows = stories.map((story, index) => ({ ...story, key: stories.findIndex((other) => other.id === story.id) === index ? story.id : `${story.id}-${index}` }));
  return <section className="list-page">
    <header className="list-page-head">
      <h2>Story bank <span className="muted tabular">{stories.length}</span></h2>
      <details className="jobs-more doc-more"><summary aria-label="File details" title="File details">⋯</summary><div className="jobs-more-menu menu">
        <p className="menu-note">{FILE}</p>
        <button className="menu-item" onClick={() => onOpenFile(FILE)}>Open the whole file</button>
      </div></details>
    </header>
    {rows.length > 0 && <RowTable label="Stories" className={anyUse ? "story-table has-use" : "story-table"} rows={rows} id={(row) => row.key} openId={openId} onOpen={show}
      columns={[
        { head: "Story", cell: (row) => <><strong>{row.title || "No title"}</strong><small>{row.id}</small></> },
        { head: "When", cell: (row) => row.when || <NoValue says="Not said" /> },
        { head: "Themes", low: true, cell: (row) => row.themes.length ? <span className="tag-list">{row.themes.map((theme) => <span key={theme} className="tag">{theme}</span>)}</span> : <NoValue /> },
        ...(anyUse ? [{ head: "Used for", low: true, cell: (row: Story) => uses(row).length ? <span className="stacked">{usedWords(uses(row)).map((line) => <span key={line}>{line}</span>)}</span> : <NoValue says="Not used yet" /> }] : []),
      ]}
      detail={(row) => changing
        ? <StoryForm story={row} expected={bank.markdown} onClose={() => setChanging(false)} onReload={() => { setChanging(false); void load(); }} onSaved={(markdown) => { setBank({ ...bank, markdown }); setChanging(false); toast("Story saved."); }} />
        : <StoryFields story={row} uses={uses(row)} more={extras.byStory[row.id] ?? ""} onChange={() => setChanging(true)} />} />}
    {!rows.length && <EmptyLine>The file holds no story the app can read.</EmptyLine>}
    {extras.rest && <section className="panel list-page-rest" aria-label="Also in this file"><h3>Also in this file</h3><p>{extras.rest}</p></section>}
  </section>;
}

function StoryFields({ story, uses, more, onChange }: { story: Story; uses: StoryUse[]; more: string; onChange: () => void }) {
  const lines = (items: string[]) => items.length ? <ul className="plain-list">{items.map((item, index) => <li key={index}>{item}</li>)}</ul> : null;
  return <>
    <PropertyList rows={[
      { label: "When", value: story.when },
      { label: "Themes", value: story.themes.join(", ") },
      { label: "Cues", value: lines(story.cues) },
      { label: "Shows", value: story.shows },
      { label: "Framing limit", value: story.framingLimit },
      { label: "Evidence", value: lines(story.evidenceIds) },
      ...(uses.length ? [{ label: "Used for", value: lines(uses.map((use) => `${use.kind === "answer" ? "Answer" : "Interview prep"} · ${use.job}`)) }] : []),
      ...(more ? [{ label: "Also written", value: <span className="as-written">{more}</span> }] : []),
    ]} />
    <div className="row-table-actions"><button className="btn-quiet btn-small" onClick={onChange}>Change</button></div>
  </>;
}

function StoryForm({ story, expected, onClose, onReload, onSaved }: { story: Story; /** The file this story was read from. */ expected: string; onClose: () => void; onReload: () => void; onSaved: (markdown: string) => void }) {
  const [start] = useState(() => formOf(story));
  const [form, setForm] = useState(start);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState("");
  const [stale, setStale] = useState(false);
  const dirty = (Object.keys(form) as Array<keyof Form>).some((key) => form[key] !== start[key]);
  useUnsavedEdits(dirty, onClose);
  const put = (key: keyof Form) => (event: { target: { value: string } }) => setForm({ ...form, [key]: event.target.value });
  async function save() {
    if (saving) return;
    if (!dirty) { onClose(); return; }
    setSaving(true);
    setProblem("");
    try {
      onSaved(await window.sensei.content.saveStory(story.id, editOf(form), expected));
    } catch (caught) {
      const message = messageOf(caught, "Couldn't save the story.");
      setProblem(message);
      setStale(/changed on disk|isn't there any more/.test(message));
      setSaving(false);
    }
  }
  return <form className="row-table-form" onSubmit={(event) => { event.preventDefault(); void save(); }}
    onKeyDown={(event) => { if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") { event.preventDefault(); void save(); } }}>
    <Field label="Story">{(props) => <input {...props} autoFocus value={form.title} onChange={put("title")} />}</Field>
    <Field label="When">{(props) => <input {...props} value={form.when} onChange={put("when")} placeholder="Spring 2024" />}</Field>
    <Field label="Themes" note="Commas between them">{(props) => <input {...props} value={form.themes} onChange={put("themes")} />}</Field>
    <Field label="Cues" note="One per line">{(props) => <textarea {...props} rows={Math.max(4, story.cues.length + 1)} value={form.cues} onChange={put("cues")} />}</Field>
    <Field label="Shows">{(props) => <input {...props} value={form.shows} onChange={put("shows")} />}</Field>
    <Field label="Framing limit">{(props) => <textarea {...props} rows={2} value={form.framingLimit} onChange={put("framingLimit")} />}</Field>
    {story.evidenceIds.length > 0 && <PropertyList rows={[{ label: "Evidence", value: story.evidenceIds.join(", ") }]} />}
    {problem && <Problem>{problem}</Problem>}
    <div className="row-table-actions">
      <button type="submit" className="btn-primary btn-small" disabled={saving}>{saving ? "Saving…" : "Save"}</button>
      <button type="button" className="btn-quiet btn-small" onClick={onClose}>Cancel</button>
      {stale && <button type="button" className="btn-quiet btn-small" onClick={() => whenSaved(onReload)}>Read the file again</button>}
    </div>
  </form>;
}
