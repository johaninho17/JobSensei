// Page layout checks from the Bento and declutter passes (U78, U79, U82, U89). Moved from the Today Bento tests when
// Today was removed (#193). Fictional data only.
import { keepEdits } from "../src/renderer/SettingsView";
import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { issueKind, staleCopy } from "../src/renderer/JobChecks";

describe("job card status dot (U79)", () => {
  it("interviewing leaf, applied pine, a blocker while saved risk, otherwise none", async () => {
    const { jobDotOf: jobEdgeOf } = await import("../src/shared/job-organize");
    const job = (status: string | null, mustHaves: Array<{ requirement: string; status: "met" | "learnable" | "blocker" }> = []) => ({ tracker: status ? { status } : null, hasApplicationMaterials: false, mustHaves }) as unknown as Parameters<typeof jobEdgeOf>[0];
    expect(jobEdgeOf(job("interviewing"))).toBe("leaf");
    expect(jobEdgeOf(job("offer"))).toBe("leaf");
    expect(jobEdgeOf(job("applied"))).toBe("accent");
    expect(jobEdgeOf(job(null, [{ requirement: "License", status: "blocker" }]))).toBe("risk");
    expect(jobEdgeOf(job(null))).toBeNull();
    expect(jobEdgeOf(job("rejected", [{ requirement: "License", status: "blocker" }]))).toBeNull();
  });
});

describe("Profile page (U78)", () => {
  it("Setup and Career context are one page: Setup is its first tab, one page", async () => {
    const [app, context] = await Promise.all(["src/renderer/App.tsx", "src/renderer/SetupAndContext.tsx"].map((path) => readFile(path, "utf8")));
    expect(app).toContain('currentLocation.kind === "context-home" || currentLocation.kind === "setup-home" ? <ContextHome key={`${currentLocation.kind}:${profileVisit}`}');
    expect(app).toContain("setup={setupHomeBlock}");
    // Open Sources and Forward land on Sources, whichever Profile tab was shown last.
    expect(app).toContain('startView={currentLocation.kind === "setup-home" ? "setup" : "sources"}');
    // A half-typed answer outlives a switch to another tab.
    expect(await readFile("src/renderer/ProfileQuestions.tsx", "utf8")).toContain("useUiState(`profile-question:${question.id}`");
    expect(app).toContain("const setupHomeBlock = <SetupHome embedded ");
    expect(context).toContain('...(setup ? [{ id: "setup" as const, label: "Setup" }] : [])');
    expect(context).toContain('<AppPage className="context-home" title={setup ? "Profile" : "Career context"}');
  });
});

describe("Jobs header views (U79, #156; U229)", () => {
  it("the header switch has every status view, the rarer ones under More; Add jobs is a header button; Sort and Group sit in View", async () => {
    const [jobs, app] = await Promise.all(["src/renderer/JobsHome.tsx", "src/renderer/App.tsx"].map((path) => readFile(path, "utf8")));
    expect(jobs).not.toContain("<SubTabs");
    expect(jobs).toContain('<AppPage className="jobs-home" title="Jobs"');
    // Add job opens the add-job panel (#516); the Recruiter Edition keeps its Add jobs box.
    expect(jobs).toContain('onClick={onAddJob}>Add job</button>');
    expect(jobs).toContain('{addOpen ? "Close" : "Add jobs"}');
    expect(jobs).toContain("if (!open && !visible.length) return null;");
    expect(jobs).toMatch(/<summary>Display<\/summary>[\s\S]*Layout[\s\S]*Sort jobs[\s\S]*Group jobs/);
    expect(jobs).toContain('group: "More"');
    expect(jobs).toContain("jobsTabsWithCounts(jobs)");
    expect(app).not.toMatch(/side-sub|app-sidebar/);
  });

  it("the setup line can be hidden until its missing steps change, but not while setup blocks adding jobs", async () => {
    const jobs = await readFile("src/renderer/JobsHome.tsx", "utf8");
    expect(jobs).toContain("if (readiness.ready && dismissed === signature) return null;");
    expect(jobs).toContain("{readiness.ready && <button className=\"setup-banner-close\"");
  });
});

describe("The job page (U229)", () => {
  const read = (name: string) => readFile(`src/renderer/${name}`, "utf8");
  it("has one next step, one row of tabs, and one place for everything rare", async () => {
    const page = await read("JobWorkspace.tsx");
    expect(page.match(/<NextStep\b/g)).toHaveLength(1);
    expect(page.match(/<SubTabs\b/g)).toHaveLength(1);
    expect(page.match(/<MoreMenu label="More for this job"/g)).toHaveLength(1);
    expect(page).not.toContain("btn-primary");
    for (const label of ["Checks and fit", "Details and notes", "Files", "Edit details", "Make the PDFs", "Open the earlier posting", "Rename folder to match", "Archive"]) expect(page).toContain(`"${label}"`);
  });
  it("says where the job is only from a posting or the person's own correction (17f)", async () => {
    const page = await read("JobWorkspace.tsx");
    expect(page).toContain('has("location") || has("workMode") ? locationLine(job.location, job.role?.workMode ?? null) : null');
    expect(page).toContain('has("pay") ? normalPayText(job.role?.pay) : null');
  });
  it("a long title wraps beside the status instead of pushing it away", async () => {
    const css = await read("job.css");
    expect(css).toMatch(/^\.job-title-row h1 \{ min-width: 0;[^}]*overflow-wrap: anywhere; \}/m);
    expect(css).toMatch(/^\.job-top-actions \{[^}]*flex: none/m);
  });
});

describe("Narrow windows (U207)", () => {
  it("the frame has no sidebar left, and the page's column never depends on another part being there (U229)", async () => {
    const css = `${await readFile("src/renderer/layout.css", "utf8")}${await readFile("src/renderer/frame.css", "utf8")}`;
    expect(css).not.toMatch(/app-sidebar|--sidebar-w/);
    // Each part names its place in the grid, so one that leaves moves no other.
    for (const part of [".frame-head", ".shell-main", ".shell .panel-resizer.is-right", ".shell .terminal-panel"]) expect(css, part).toContain(`${part} { grid-area:`);
    expect(await readFile("src/renderer/styles.css", "utf8")).not.toMatch(/\.terminal-panel[^{]*\{[^}]*position: fixed/);
  });
  it("a stacked interview row keeps space under its button", async () => {
    const css = await readFile("src/renderer/layout.css", "utf8");
    expect(css).toMatch(/\.process-list \.process-row \{ flex-wrap: wrap; padding-block: var\(--space-2\) var\(--space-3\); \}/);
  });
});

describe("One page header (U82, #165)", () => {
  it("every page uses the AppPage template (#551, U202), and no page keeps a help paragraph under its title", async () => {
    const { readdir } = await import("node:fs/promises");
    const files = (await readdir("src/renderer")).filter((file) => file.endsWith(".tsx"));
    for (const file of files) expect(await readFile(`src/renderer/${file}`, "utf8"), file).not.toContain('className="page-head');
    for (const file of ["JobsHome", "JobSearchView", "InterviewsHome", "SetupAndContext", "AgyView", "DocsView", "OverviewView", "MockInterviewView", "Pipeline", "Postings", "Reports", "Candidates", "CandidateProfile"]) expect(await readFile(`src/renderer/${file}.tsx`, "utf8"), file).toContain("<AppPage");
    expect(await readFile("src/renderer/layout.css", "utf8")).not.toContain(".page-head p {");
  });

  it("Favorites are the first thing the search offers, only when a job is starred", async () => {
    const app = await readFile("src/renderer/App.tsx", "utf8");
    const actions = app.slice(app.indexOf("const paletteActions"));
    expect(actions.indexOf("favoriteJobs.map(")).toBeLessThan(actions.indexOf("PLACES.flatMap("));
    expect(app).not.toContain("Star a job (☆) in Jobs to keep it here.");
  });
});

describe("Quieter job page (U82, #166)", () => {
  it("the job header's place line comes from posting-fields (#209)", async () => {
    const page = await readFile("src/renderer/JobWorkspace.tsx", "utf8");
    expect(page).not.toContain("function shortLocation");
  });

  it("documents keep file details in their ⋯ menu, not a line or a lone ? (#324)", async () => {
    const docs = await readFile("src/renderer/Documents.tsx", "utf8");
    expect(docs).toContain('<details className="jobs-more doc-more"><summary aria-label="File details"');
    expect(docs).not.toContain('<InfoTip label="File details">');
    expect(docs).not.toContain("Local artifact");
  });
});


describe("Lists that repeat themselves (U82, #167)", () => {
  it("Agy action rows show the label; the row is the button (#241) and 'Agy panel' is not repeated per row", async () => {
    const agy = await readFile("src/renderer/AgyView.tsx", "utf8");
    expect(agy).toMatch(/<button className="agy-action-row"[^>]*title=\{action\.unavailable \?\? action\.what\}[^>]*onClick=\{\(\) => onRun\(action\)\}>/);
    expect(agy).not.toContain('<button className="btn-quiet" disabled={Boolean(action.unavailable)} onClick={() => onRun(action)}>');
    expect(agy).toContain('action.where !== "Agy panel"');
    expect(agy).not.toContain("<p>{action.unavailable ?? action.what}</p>");
  });

  it("done setup steps are one line and a fully done group starts folded", async () => {
    const setup = await readFile("src/renderer/SetupAndContext.tsx", "utf8");
    expect(setup).toContain('item.state === "done" ? <details className="setup-text setup-done">');
    expect(setup).toContain("defaultOpen={done < items.length}");
  });

  it("Job Search keeps the Quick fit note as a tip and has no notices or per-match explanations (#201)", async () => {
    const search = await readFile("src/renderer/JobSearchView.tsx", "utf8");
    const css = await readFile("src/renderer/layout.css", "utf8");
    expect(search).toContain('<InfoTip label="About fit scores">');
    expect(search).not.toContain("find-note");
    expect(css).not.toContain(".find-callout");
    for (const gone of ["find-callout", "find-why", "find-tab-note", "Quick check:", "Ranked by", "To learn:"]) expect(search, gone).not.toContain(gone);
    expect(css.match(/\.find-actions \{[^}]*\}/)?.[0]).toContain("flex-wrap: nowrap");
  });

  it("Settings is a page: a section list, one section at a time, each setting a row (#561)", async () => {
    const page = await readFile("src/renderer/SettingsView.tsx", "utf8");
    const css = await readFile("src/renderer/layout.css", "utf8") + await readFile("src/renderer/styles.css", "utf8");
    const app = await readFile("src/renderer/App.tsx", "utf8");
    expect(page).toContain('<SectionNav label="Settings sections"');
    expect(page).not.toContain('role="dialog"');
    expect(page).toMatch(/function openSection[\s\S]*?scrollTo\(\{ top: 0 \}\)/);
    expect(app).toContain('currentLocation.kind === "settings-home" ? <SettingsView');
    expect(css).not.toMatch(/\.settings-(?:overlay|modal|header|nav|body|footer|group|close-btn|save-btn)\b/);
    for (const file of ["BrowserSetting", "BackupSetting", "GeminiKeySetting"]) expect(await readFile(`src/renderer/${file}.tsx`, "utf8"), file).toContain("return <SettingsRow");
  });

  it("unsaved edits are never dropped in silence: the same page asks nothing, and closing the window asks (#561)", async () => {
    const app = await readFile("src/renderer/App.tsx", "utf8");
    const show = app.slice(app.indexOf("async function showPage("), app.indexOf("pushLocation({ kind });"));
    expect(show.indexOf("currentLocation.kind === kind")).toBeLessThan(show.indexOf("leaveEdits()"));
    const main = await readFile("electron/main.ts", "utf8");
    expect(main).toContain('contents.on("will-prevent-unload"');
    expect(main).not.toMatch(/on\("before-quit"[^\n]*terminal\.stop/);
  });

  it("a workspace read never wipes what is being typed in Settings (#561)", () => {
    const saved = { min: 200, names: "Orbit", identity: { email: "" } };
    const draft = { ...saved, names: "Orbit, Falcon" };
    expect(keepEdits(draft, saved, { min: 220, names: "Orbit", identity: { email: "alex@example.com" } })).toEqual({ min: 220, names: "Orbit, Falcon", identity: { email: "alex@example.com" } });
    expect(keepEdits(saved, saved, { ...saved, names: "" })).toEqual({ ...saved, names: "" });
  });
});

describe("Show less, reveal on demand: job page (U89, #184)", () => {
  it("the main button makes the PDFs; each one's file actions are in its document's menu (U208)", async () => {
    const page = await readFile("src/renderer/JobWorkspace.tsx", "utf8");
    const docs = await readFile("src/renderer/Documents.tsx", "utf8");
    expect(page).not.toContain("function JobPdfExportButton");
    expect(page).toContain('toast(letterPath ? "PDFs saved." : "Resume PDF saved.")');
    expect(docs.slice(docs.indexOf("export function PdfChip"), docs.indexOf("export function PdfFileItems"))).toContain("if (!pdf?.pdf) return null;");
    expect(docs.slice(docs.indexOf("function PdfFileItems"))).toContain("copyPdfPath");
  });
});

describe("Show less, reveal on demand: Agy panel (U89, #186)", () => {
  it("a finished run is one line that opens; a failed run opens by itself", async () => {
    const panel = await readFile("src/renderer/TerminalPanel.tsx", "utf8");
    const bar = panel.slice(panel.indexOf("function RunStatusBar"), panel.indexOf("export function TerminalPanel"));
    expect(bar).toContain('<details className={`run-status is-${run.state}`} aria-label="Latest run" open={run.state === "failed"}>');
    expect(bar).toContain('<summary className="run-status-line">');
    expect(bar).not.toContain("Top ${run.issues.length} issues");
  });

  it("a run has one status line (#212, #488), Clear and Restart sit in a menu, and one suggestion chip shows", async () => {
    const panel = await readFile("src/renderer/TerminalPanel.tsx", "utf8");
    expect(panel).toContain('className="chat-agy-head"');
    expect(panel).not.toContain("chat-timer-badge");
    expect(panel).toContain('<details className="jobs-more terminal-more" hidden={aboutLine !== null}>');
    expect(panel).not.toContain('aria-label="Hide terminal panel" onClick={onClose}>Hide</button>');
    expect(panel).toContain("jobActions.filter((action) => action.recommended).slice(0, 1)");
  });
});

describe("Show less, reveal on demand: documents (U89, #185)", () => {
  it("the job page's documents have no second export control, and Saved is a toast", async () => {
    const page = await readFile("src/renderer/JobWorkspace.tsx", "utf8");
    const docs = await readFile("src/renderer/Documents.tsx", "utf8");
    expect(await readFile("src/renderer/DocInline.tsx", "utf8")).toContain("exportHere={false}");
    expect(docs).toContain("canExport && exportHere && <MarkdownExportButton");
    expect(docs).not.toContain('setMessage("Saved locally")');
    expect(docs).not.toContain('state === "saved" ? "Saved"');
  });
});

describe("Show less, reveal on demand: saved messages (U89, #187)", () => {
  it("finished saves are a toast, not a label that stays", async () => {
    const shared = await readFile("src/renderer/app-shared.tsx", "utf8");
    expect(shared).toContain("export function toast(message: string)");
    for (const file of ["AgyBehaviorSettings", "BrowserSetting", "CandidateProfile", "RecruiterSettings"]) {
      const source = await readFile(`src/renderer/${file}.tsx`, "utf8");
      expect(source, file).toContain("toast(");
      expect(source, file).not.toMatch(/role="status">Saved\.?</);
    }
    const agy = await readFile("src/renderer/AgyBehaviorSettings.tsx", "utf8");
    expect(agy).not.toContain('state === "saved" ? "Saved. Jobs drafted');
  });
});

describe("Jobs page: one View menu, and counts that agree (#224)", () => {
  it("layout sits in View, Select in the more menu, and the live applications are counted in one place", async () => {
    const jobs = await readFile("src/renderer/JobsHome.tsx", "utf8");
    const toolbar = jobs.slice(jobs.indexOf("const toolbar = <>"), jobs.indexOf("{facets.company && <CompanyStrip"));
    const view = toolbar.slice(toolbar.indexOf('jobs-view-menu'), toolbar.indexOf("</details>"));
    expect(view).toContain('aria-label="Layout"');
    expect(toolbar).not.toMatch(/className="filter-toggle" aria-pressed=\{selecting\}/);
    expect(toolbar).toContain('"Select jobs"');
    expect(jobs).toMatch(/<button className="btn-link" onClick=\{exitSelect\}>Done<\/button>/);
    expect(jobs.match(/liveApplicationCount\(/g)).toHaveLength(1);
    expect(await readFile("src/renderer/App.tsx", "utf8")).not.toContain("liveApplicationCount(");
  });
});

describe("Job page alignment (#235)", () => {
  it("fills the width on data pages, holds reading text to the measure, and gives the header controls one height (#520)", async () => {
    const css = await readFile("src/renderer/layout.css", "utf8");
    expect(css).toMatch(/\.jobs-home \{ min-width: 0; \}/);
    expect(css).toMatch(/\.doc-inline \{ padding-top: var\(--space-3\); \}/);
  });
});

describe("Page tabs grouped into dropdowns (#239)", () => {
  it("Job Search, Profile and Agy group related tabs, so each row has at most four", async () => {
    const search = await readFile("src/renderer/JobSearchView.tsx", "utf8");
    expect(search.match(/group: "Matches"/g)).toHaveLength(4);
    expect(search.match(/group: "Search"/g)).toHaveLength(2);
    const profile = await readFile("src/renderer/SetupAndContext.tsx", "utf8");
    expect(profile).toContain('group: "Career files"');
    expect(profile).toContain('group: "Interview"');
    const agy = await readFile("src/renderer/AgyView.tsx", "utf8");
    expect(agy.match(/group: "Behavior"/g)).toHaveLength(2);
    expect(agy).toContain('{ id: "conversations", label: "Conversations" }');
  });
});

describe("Profile setup says it once (#240)", () => {
  it("folds done steps into one line, keeps to-dos to one line, and merges the two add buttons", async () => {
    const setup = await readFile("src/renderer/SetupAndContext.tsx", "utf8");
    expect(setup).toContain('<details className="setup-done-group"><summary>{done} done</summary>');
    expect(setup).toContain('title={item.improves}');
    expect(setup).not.toContain("<small>{item.improves}</small></div>");
    expect(setup).toContain('<details className="jobs-more add-menu"><summary className="btn-quiet">Add ▾</summary>');
  });
});

describe("Navigation says it once (#242)", () => {
  it("the top bar's quick settings drop what the bar already does, and the note paragraph", async () => {
    const app = await readFile("src/renderer/App.tsx", "utf8");
    const menu = app.slice(app.indexOf("const quick: MenuChoice[]"), app.indexOf("];", app.indexOf("const quick: MenuChoice[]")));
    expect(menu).toContain('label: "Keyboard shortcuts"');
    expect(menu).not.toMatch(/sidebar|"Settings|Add a job|topbar-menu-note/);
    expect(await readFile("src/renderer/TopBar.tsx", "utf8")).toContain('label="Quick settings"');
  });
});

describe("Settings says it once (#243)", () => {
  it("no voice knobs (#567), section help is a tip, and the X is the only close", async () => {
    const settings = await readFile("src/renderer/SettingsView.tsx", "utf8");
    for (const knob of ["tonePreset", "customGuidance", "antiSlopStrictness", "narrativeDepth", "interactiveQuestions"]) expect(settings, knob).not.toContain(knob);
    expect(settings.match(/className="settings-group-desc"/g)?.length ?? 0).toBeLessThanOrEqual(1);
    expect(settings).not.toContain('className="settings-cancel-btn" onClick={onClose}>Close</button>');
  });
});

describe("Job Search match card (#345)", () => {
  it("shows the found day on the right above one row of same-height buttons, Draft filled", async () => {
    const search = await readFile("src/renderer/JobSearchView.tsx", "utf8");
    const css = await readFile("src/renderer/layout.css", "utf8");
    expect(search).toMatch(/<div className="find-side">\s*\{shortDay\(item\.foundAt\)[^\n]*find-found[^\n]*Found \{shortDay\(item\.foundAt\)\}/);
    expect(search).toContain("`Posted ${shortDay(item.postedAt) ?? item.postedAt}`");
    const actions = search.slice(search.indexOf('<div className="find-actions">'), search.indexOf("</div>\n      </div>}"));
    expect(actions).toContain('<button className="btn-primary" title="Agy writes the resume and letter; nothing is sent" disabled={busy} onClick={() => void queue([item.id])}>Draft</button>');
    expect(actions).not.toMatch(/btn-link|btn-small/);
    expect(css).toMatch(/\.find-actions \.btn-primary, \.find-actions \.btn-quiet \{[^}]*min-height: 32px/);
  });
});

// U207: the check groups name what is wrong, and the Overview count says drafted, not ready.
describe("check group names and the Overview drafted count", () => {
  it("names each draft-record finding by what is wrong, never a bare Draft files", () => {
    expect(issueKind("MANIFEST_STALE")).toBe("Career files changed after drafting");
    expect(issueKind("RUN_INPUT_MISMATCH")).toBe("This draft's records are out of step. Draft it again");
    expect(issueKind("EVIDENCE_MAP_MISMATCH")).toBe("This draft's records are out of step. Draft it again");
    expect(issueKind("EVIDENCE_MAP_INCOMPLETE")).toBe("Lines weren't checked against your evidence");
    expect(issueKind("RESUME_GROUNDING_INVALID")).toBe("Lines your evidence doesn't clearly back");
    expect(issueKind("RESUME_MISSING")).toBe("Missing or out-of-date document");
    expect(issueKind("RESUME_KEYWORD_REWORDED")).toBe("Skills Agy matched in other words");
    expect(issueKind("RESUME_KEYWORDS_MISSING")).toBe("Keywords the resume leaves out");
    expect(issueKind("ATS_PDF_STALE")).toBe("PDF text for applicant systems");
  });
});

describe("the stale notice names what changed (U207)", () => {
  it("names the changed career files, and falls back when none are known", () => {
    expect(staleCopy(["context/structured/career-evidence.md"])).toBe("career-evidence.md changed after this draft was written. Draft it again to use it.");
    expect(staleCopy(["a/one.md", "b/two.md", "c/three.md", "d/four.md"])).toBe("one.md, two.md, three.md and 1 more changed after this draft was written. Draft it again to use them.");
    expect(staleCopy([])).toBe("Your career files changed after this draft was written. Draft it again to use them.");
  });
});

describe("pages keep one edge and one column line (#563)", () => {
  const read = () => readFile("src/renderer/layout.css", "utf8");
  it("gives every tab of an interview round the full width and the same panels", async () => {
    const css = await read();
    expect(css).not.toMatch(/\.iv-prep \{[^}]*max-width/);
    expect(css).not.toMatch(/\.iv-debrief \{[^}]*max-width/);
    const view = await readFile("src/renderer/InterviewView.tsx", "utf8");
    expect(view).toContain('<div className="qa-side panel">');
    expect(view).toContain('<article className="qa-answer panel">');
  });
  it("sets the width of the columns after the names, so a score in one row never moves them", async () => {
    expect((await read()).match(/^\.process-main \{[^}]*\}/m)?.[0]).toMatch(/minmax\(160px, 1\.4fr\) minmax\(140px, 1fr\) 104px 84px;/);
    // The score cell is drawn in every row, empty or not.
    expect(await readFile("src/renderer/InterviewsHome.tsx", "utf8")).toContain('<span className="process-mock">{latest !== undefined');
  });
});
