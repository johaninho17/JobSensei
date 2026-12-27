// Jobs page organizing controls: filters, saved views, the company strip, and the tag editor.
// The logic lives in src/shared/job-organize.ts; these only draw it.
import { useRef, useState, type ReactNode, type SyntheticEvent } from "react";
import { SETTINGS_BANDS } from "../shared/agy-behavior";
import { FIT_BANDS, JOB_SETTINGS_BANDS, WORK_MODES, companySummary, facetOptions, facetsActive, jobViewsSchema, normalizeTags, NO_FACETS, type JobFacets, type JobView } from "../shared/job-organize";
import type { JobFolderSummary } from "../shared/schemas";
import { readSaved, writeSaved } from "./ui-state";

const VIEWS_KEY = "sensei-job-views";
export function storedJobViews(): JobView[] {
  try { const parsed = jobViewsSchema.safeParse(JSON.parse(readSaved(VIEWS_KEY) ?? "[]")); return parsed.success ? parsed.data : []; } catch { return []; }
}
export function storeJobViews(views: JobView[]) { writeSaved(VIEWS_KEY, JSON.stringify(views)); }

const WORK_LABEL = { remote: "Remote", hybrid: "Hybrid", onsite: "On-site", unknown: "Not stated" } as const;
const FIT_LABEL = { high: "4.0 and up", mid: "3.0 to 3.9", low: "Below 3.0", unrated: "Not rated" } as const;
// Band names come from their owner, src/shared/agy-behavior.ts.
const SETTINGS_LABEL: Record<string, string> = { ...Object.fromEntries(SETTINGS_BANDS.map((band) => [band.band, band.label])), none: "No drafts" };

function toggle<T>(list: T[], value: T): T[] { return list.includes(value) ? list.filter((item) => item !== value) : [...list, value]; }

/** The Filters menu: company, work setup, fit, interviews, and tags, each with how many jobs it has. */
export function JobFilters({ jobs, query, onQuery, facets, onChange, only, children }: { jobs: JobFolderSummary[]; query: string; onQuery: (next: string) => void; facets: JobFacets; onChange: (next: JobFacets) => void; /** Favorites and other sets of jobs; its first choice is all of them. */ only: { value: string; choices: Array<{ value: string; label: string }>; onChange: (next: string) => void }; /** The saved views. */ children?: ReactNode }) {
  const options = facetOptions(jobs);
  const active = facetsActive(facets) + (query.trim() ? 1 : 0) + (only.value === only.choices[0]!.value ? 0 : 1);
  const words = useRef<HTMLInputElement>(null);
  // Opened to type at once: the words are its first field.
  const focusWords = (event: SyntheticEvent<HTMLDetailsElement>) => { if (event.currentTarget.open) words.current?.focus(); };
  return <details className="jobs-filters" onToggle={focusWords}>
    <summary className="btn-quiet" aria-label={`Filters${active ? `, ${active} on` : ""}`}>Filters{active > 0 && <span>{active}</span>}</summary>
    <div className="jobs-filters-menu menu menu-panel">
      <label className="jobs-filter-row"><span>Words</span>
        <input ref={words} type="text" spellCheck={false} value={query} placeholder="Company, title, place or notes" onChange={(event) => onQuery(event.target.value)}
          onKeyDown={(event) => { if (event.key !== "Enter") return; const menu = event.currentTarget.closest("details")!; menu.open = false; menu.querySelector("summary")!.focus(); }} />
      </label>
      <label className="jobs-filter-row"><span>Only</span>
        <select value={only.value} onChange={(event) => only.onChange(event.target.value)}>{only.choices.map((choice) => <option key={choice.value} value={choice.value}>{choice.label}</option>)}</select>
      </label>
      <label className="jobs-filter-row"><span>Company</span>
        <select value={facets.company ?? ""} onChange={(event) => onChange({ ...facets, company: event.target.value || null })}>
          <option value="">Any company</option>
          {options.companies.map((company) => <option key={company.name} value={company.name}>{company.name}{company.count > 1 ? ` (${company.count})` : ""}</option>)}
        </select>
      </label>
      {/* Where and when (#518). */}
      <label className="jobs-filter-row"><span>Location</span>
        <select value={facets.place ?? ""} onChange={(event) => onChange({ ...facets, place: event.target.value || null })}>
          <option value="">Anywhere</option>
          {options.places.map((place) => <option key={place.name} value={place.name}>{place.name} ({place.count})</option>)}
        </select>
      </label>
      <label className="jobs-filter-row"><span>Added</span>
        <select value={facets.added ?? "any"} onChange={(event) => onChange({ ...facets, added: event.target.value as JobFacets["added"] })}>
          <option value="any">Any time</option><option value="7">Last 7 days</option><option value="30">Last 30 days</option><option value="90">Last 90 days</option>
        </select>
      </label>
      <div className="jobs-filter-row"><span>Work setup</span><div className="pill-group">{WORK_MODES.filter((mode) => options.work[mode] > 0 || facets.work.includes(mode)).map((mode) => <button key={mode} type="button" className="pill" aria-pressed={facets.work.includes(mode)} onClick={() => onChange({ ...facets, work: toggle(facets.work, mode) })}>{WORK_LABEL[mode]} <small>{options.work[mode]}</small></button>)}</div></div>
      <div className="jobs-filter-row"><span>Fit</span><div className="pill-group">{FIT_BANDS.filter((band) => options.fit[band] > 0 || facets.fit.includes(band)).map((band) => <button key={band} type="button" className="pill" aria-pressed={facets.fit.includes(band)} onClick={() => onChange({ ...facets, fit: toggle(facets.fit, band) })}>{FIT_LABEL[band]} <small>{options.fit[band]}</small></button>)}</div></div>
      <div className="jobs-filter-row"><span>Agy settings</span><div className="pill-group">{JOB_SETTINGS_BANDS.filter((band) => options.settings[band] > 0 || (facets.settings ?? []).includes(band)).map((band) => <button key={band} type="button" className="pill" aria-pressed={(facets.settings ?? []).includes(band)} onClick={() => onChange({ ...facets, settings: toggle(facets.settings ?? [], band) })}>{SETTINGS_LABEL[band]} <small>{options.settings[band]}</small></button>)}</div></div>
      {FEATURES.interviews && <label className="jobs-filter-row"><span>Interview</span>
        <select value={facets.interview} onChange={(event) => onChange({ ...facets, interview: event.target.value as JobFacets["interview"] })}>
          <option value="any">Any</option><option value="yes">Went to interview</option><option value="no">No interview</option>
        </select>
      </label>}
      {(options.tags.length > 0 || facets.tags.length > 0) && <div className="jobs-filter-row"><span>Tags</span><div className="pill-group">{options.tags.map((tag) => <button key={tag.name} type="button" className="pill" aria-pressed={facets.tags.some((own) => own.toLowerCase() === tag.name.toLowerCase())} onClick={() => onChange({ ...facets, tags: facets.tags.some((own) => own.toLowerCase() === tag.name.toLowerCase()) ? facets.tags.filter((own) => own.toLowerCase() !== tag.name.toLowerCase()) : [...facets.tags, tag.name] })}>{tag.name} <small>{tag.count}</small></button>)}</div></div>}
      {options.tags.length === 0 && <p className="muted jobs-filter-hint">Add tags in a job's ⋯ menu, Details and notes, to filter by them here.</p>}
      {active > 0 && <button type="button" className="btn-link" onClick={() => { onChange(NO_FACETS); onQuery(""); only.onChange(only.choices[0]!.value); }}>Clear filters</button>}
      {children}
    </div>
  </details>;
}

/** Saved views: one click brings back a status tab, search, filters, grouping, and sort. */
export function SavedViews({ views, current, onApply, onChange }: { views: JobView[]; current: Omit<JobView, "name">; onApply: (view: JobView) => void; onChange: (views: JobView[]) => void }) {
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState("");
  const same = (view: JobView) => JSON.stringify({ ...view, name: undefined }) === JSON.stringify({ ...current, name: undefined });
  const worthSaving = current.query.trim() !== "" || facetsActive(current.facets) > 0 || current.group !== "none";
  if (!views.length && !worthSaving) return null;
  function save() {
    const trimmed = name.trim().slice(0, 40);
    if (!trimmed) return;
    onChange([...views.filter((view) => view.name.toLowerCase() !== trimmed.toLowerCase()), { ...current, name: trimmed }].slice(-20));
    setNaming(false);
    setName("");
  }
  return <div className="saved-views" role="group" aria-label="Saved views">
    {views.length > 0 && <span className="muted">Views</span>}
    {views.map((view) => <span key={view.name} className="saved-view" data-current={same(view) || undefined}>
      <button type="button" onClick={() => onApply(view)} aria-pressed={same(view)}>{view.name}</button>
      <button type="button" className="saved-view-remove" aria-label={`Remove the view ${view.name}`} onClick={() => onChange(views.filter((other) => other.name !== view.name))}>×</button>
    </span>)}
    {worthSaving && !views.some(same) && (naming
      ? <form className="saved-view-form" onSubmit={(event) => { event.preventDefault(); save(); }}><input autoFocus value={name} onChange={(event) => setName(event.target.value)} placeholder="Name this view" aria-label="View name" maxLength={40} /><button type="submit" className="btn-quiet btn-small" disabled={!name.trim()}>Save</button><button type="button" className="btn-link" onClick={() => setNaming(false)}>Cancel</button></form>
      : <button type="button" className="btn-link" onClick={() => setNaming(true)}>Save this view</button>)}
  </div>;
}

/** Shown while one company is filtered: everything the user has with that company. */
export function CompanyStrip({ jobs, company, onOpenJob, onClear }: { jobs: JobFolderSummary[]; company: string; onOpenJob: (jobId: string, tab?: "interview") => void; onClear: () => void }) {
  const summary = companySummary(jobs, company);
  if (!summary.jobs) return null;
  return <div className="company-strip">
    <strong>{summary.name}</strong>
    <span>{summary.jobs} job{summary.jobs === 1 ? "" : "s"}: {summary.statuses.map((entry) => `${entry.count} ${entry.label.toLowerCase()}`).join(", ")}</span>
    {summary.averageFit !== null && <span>average fit {summary.averageFit.toFixed(1)}</span>}
    <span>{summary.interviewed ? `${summary.interviewed} went to interview` : "no interviews yet"}</span>
    {summary.researchJobId && <button type="button" className="btn-link" onClick={() => onOpenJob(summary.researchJobId!, "interview")}>Company research and prep</button>}
    <button type="button" className="btn-link" onClick={onClear}>Show all companies</button>
  </div>;
}

/** Tags on one job (Details and notes). Enter or comma adds; × removes. */
export function TagEditor({ tags, suggestions, onChange }: { tags: string[]; suggestions: string[]; onChange: (tags: string[]) => void }) {
  const [text, setText] = useState("");
  const add = (value: string) => { const next = normalizeTags([...tags, ...value.split(",")]); if (next.length !== tags.length) onChange(next); setText(""); };
  const unused = suggestions.filter((tag) => !tags.some((own) => own.toLowerCase() === tag.toLowerCase())).slice(0, 6);
  return <div className="tag-editor">
    <span className="tag-editor-label">Tags</span>
    <div className="tag-list">
      {tags.map((tag) => <span key={tag} className="tag-chip">{tag}<button type="button" aria-label={`Remove the tag ${tag}`} onClick={() => onChange(tags.filter((own) => own !== tag))}>×</button></span>)}
      <input value={text} onChange={(event) => setText(event.target.value)} placeholder={tags.length ? "Add a tag" : "Add a tag, e.g. referral"} aria-label="Add a tag" maxLength={30}
        onKeyDown={(event) => { if ((event.key === "Enter" || event.key === ",") && text.trim()) { event.preventDefault(); add(text); } }} onBlur={() => { if (text.trim()) add(text); }} />
    </div>
    {unused.length > 0 && <div className="tag-suggestions">{unused.map((tag) => <button key={tag} type="button" className="btn-link" onClick={() => add(tag)}>+ {tag}</button>)}</div>}
  </div>;
}
