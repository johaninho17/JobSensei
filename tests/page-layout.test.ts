// Page layout checks from the Bento and declutter passes (U78, U79, U82, U89). Moved from the Today Bento tests when
// Today was removed (#193). Fictional data only.
import { keepEdits } from "../src/renderer/SettingsView";
import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { AGY_PARTS, SEARCH_PARTS, profileParts } from "../src/renderer/page-parts";
import { firstAsked, issueKind, staleCopy } from "../src/renderer/JobWorkspace";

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
  it("Setup and Career context are one page: Setup is its first tab, one sidebar item", async () => {
    const [app, context] = await Promise.all(["src/renderer/App.tsx", "src/renderer/SetupAndContext.tsx"].map((path) => readFile(path, "utf8")));
    expect(app).toContain('currentLocation.kind === "context-home" || currentLocation.kind === "setup-home" ? <ContextHome key={`${currentLocation.kind}:${profileVisit}`}');
    expect(app).toContain("setup={setupHomeBlock}");
    // Open Sources and Forward land on Sources, whichever Profile tab was shown last.
    expect(app).toContain('startView={currentLocation.kind === "setup-home" ? currentLocation.view ?? "setup" : "sources"}');
    // A half-typed answer outlives a switch to another tab.
    expect(await readFile("src/renderer/ProfileQuestions.tsx", "utf8")).toContain("useUiState(`profile-question:${question.id}`");
    expect(app).toContain("const setupHomeBlock = <SetupHome embedded ");
    expect(profileParts({ dataAnalysis: true, applicationQuestions: true, candidates: false, interviewProfile: true })[0]).toEqual({ id: "setup", label: "Setup" });
    expect(context).toContain("missing: Partial<Record<ContextView, boolean>> = { setup: !setup,");
    expect(context).toContain('<AppPage className="context-home" title={setup ? "Profile" : "Career context"}');
  });
});

describe("Jobs header and sidebar views (U79, #156)", () => {
  it("statuses move to the sidebar and a header menu; Add jobs is a header button; Sort and Group sit in View", async () => {
    const [jobs, app] = await Promise.all(["src/renderer/JobsHome.tsx", "src/renderer/App.tsx"].map((path) => readFile(path, "utf8")));
    expect(jobs).not.toContain("<SubTabs");
    expect(jobs).toContain('<AppPage className="jobs-home" title="Jobs"');
    // Add job opens the add-job panel (#516); the Recruiter Edition keeps its Add jobs box.
    expect(jobs).toContain('onClick={onAddJob}>Add job</button>');
    expect(jobs).toContain('{addOpen ? "Close" : "Add jobs"}');
    expect(await readFile("src/renderer/JobQueueBox.tsx", "utf8")).toContain("if (!open && !visible.length) return null;");
    expect(jobs).toMatch(/<summary>Display<\/summary>[\s\S]*Layout[\s\S]*Sort jobs[\s\S]*Group jobs/);
    expect(await readFile("src/renderer/SideGroup.tsx", "utf8")).toContain('className="side-sub"');
    expect(app).toContain("jobsTabsWithCounts(jobs)");
    expect(app).toContain("setJobsStatusGroup(view.id); void showPage(\"jobs-home\");");
  });

  it("the setup line can be hidden until its missing steps change, but not while setup blocks adding jobs", async () => {
    const jobs = await readFile("src/renderer/JobsHome.tsx", "utf8");
    expect(jobs).toContain("if (readiness.ready && dismissed === signature) return null;");
    expect(jobs).toContain("{readiness.ready && <button className=\"setup-banner-close\"");
  });
});

describe("The job page, compact (U79, #157)", () => {
  it("the job page's next step and check count sit in the header card, and the Fit card doesn't repeat the score", async () => {
    const page = await readFile("src/renderer/JobWorkspace.tsx", "utf8");
    const head = page.slice(page.indexOf('<header className="job-head">'), page.indexOf("</header>", page.indexOf('<header className="job-head">')));
    // #225: the next step is the one primary action, on the title's line, under a breadcrumb.
    expect(head).toMatch(/<div className="job-head-title">\s*<div className="job-head-name">\s*<CompanyMark [^>]*\/>\s*<h1 [^\n]*<\/h1>\s*<\/div>[\s\S]*<div className="job-head-action">/);
    expect(head).toContain('className="job-head-crumbs"');
    // Counts live on the tabs, and the PDFs have no menu here (U208).
    expect(head).not.toMatch(/check-chip|pdf-menu|next-split/);
    expect(page).toContain("aria-hidden=\"true\">+{item.badge.count}</span>");
    expect(page).not.toContain('className="review-line"');
    expect(page).not.toContain('className="next-bar"');
    expect(head.match(/className="btn-primary"/g)).toHaveLength(1);
    expect(page).not.toContain('className="fit-bar"');
  });

  it("the title stays beside the company mark, with or without a next step (#551)", async () => {
    const css = await readFile("src/renderer/layout.css", "utf8");
    const rule = css.match(/^\.job-head-title \{[^}]*\}/m)?.[0] ?? "";
    expect(rule).toContain("display: flex");
    // Spreading the row pushed the title to the far right when there was no button after it.
    expect(rule).not.toMatch(/justify-content:\s*(space-|flex-end|end|right)/);
    expect(css).toMatch(/^\.job-head-action \{ margin-left: auto; \}/m);
    // A long title wraps beside the mark instead of dropping under it; only the button may move to the next line.
    expect(css).toMatch(/^\.job-head-name \{ display: flex; flex: 1 1 20rem; [^}]*min-width: 0; \}/m);
    expect(css).toMatch(/^\.job-head-name h1 \{ min-width: 0; overflow-wrap: anywhere; \}/m);
  });
});

describe("Narrow windows (U207)", () => {
  it("the page keeps its column at the app's smallest width: no rule takes the sidebar out of the grid", async () => {
    const css = await readFile("src/renderer/layout.css", "utf8");
    // The grid places children in order, so a fixed sidebar put the page in the sidebar's 0px column.
    expect(css).not.toMatch(/\.app-sidebar \{[^}]*position: fixed/);
    expect(css.match(/--sidebar-w: 0px/g)).toHaveLength(1);
    // The Agy panel too: fixed at half height, it floated over its own empty column.
    expect(await readFile("src/renderer/styles.css", "utf8")).not.toMatch(/\.terminal-panel[^{]*\{[^}]*position: fixed/);
  });
  it("a stacked interview row keeps space under its button", async () => {
    const css = await readFile("src/renderer/layout.css", "utf8");
    expect(css).toMatch(/\.process-list \.job-row \{ padding-block: var\(--space-2\);/);
    expect(css).toMatch(/\.process-list \.job-row \{ grid-template-columns: minmax\(0, 1\.2fr\) minmax\(0, 1fr\) auto; row-gap: var\(--space-2\); \}/);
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

  it("Favorites appears only when a job is starred", async () => {
    const app = await readFile("src/renderer/App.tsx", "utf8");
    expect(app).toContain("{!FEATURES.candidates && favoriteJobs.length > 0 && (() => {");
    expect(app).not.toContain("Star a job (☆) in Jobs to keep it here.");
  });
});

describe("Quieter job page (U82, #166)", () => {
  it("the header keeps status, ring and short location; the settings score is in the Fit card; the rest is in its menu (#221)", async () => {
    const page = await readFile("src/renderer/JobWorkspace.tsx", "utf8");
    const head = page.slice(page.indexOf('<header className="job-head">'), page.indexOf("</header>", page.indexOf('<header className="job-head">')));
    expect(head).not.toContain("<StatusPill");
    expect(head).toContain("locationLine(job.location, job.role?.workMode ?? null)");
    expect(head).not.toContain("Settings <strong");
    const fit = page.slice(page.indexOf("function FitPanel"), page.indexOf("function JobProgress"));
    expect(fit).toContain("Settings {settingsScoreLabel(score)}");
    expect(head).toMatch(/<details className="jobs-more job-head-more">[\s\S]*Added \{formatJobDate[\s\S]*Edit details/);
    expect(page.match(/<PdfTextSizeSelect/g)).toHaveLength(1);
  });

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

  it("done setup steps are one line each, folded under what is missing", async () => {
    const setup = await readFile("src/renderer/SetupAndContext.tsx", "utf8");
    expect(setup).toContain('<details className="setup-text setup-done"><summary>');
    expect(setup.indexOf('className="setup-table"')).toBeLessThan(setup.indexOf('<details className="setup-done-group'));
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
  it("has one tab row: no second tablist for the application's documents", async () => {
    const page = await readFile("src/renderer/JobWorkspace.tsx", "utf8");
    const dashboard = page.slice(page.indexOf("export function JobWorkspaceDashboard"), page.indexOf("type ApplicationView"));
    expect(dashboard.match(/role="tablist"/g)).toHaveLength(1);
    expect(dashboard).not.toContain("<SubTabs<ApplicationView>");
    for (const label of ['"Overview"', '"Resume"', '"Cover letter"', '"Posting"', '"Checks and fit"', '"Files"']) expect(dashboard).toContain(`label: ${label}`);
  });

  it("the main button makes the PDFs; each one's file actions are in its document's menu (U208)", async () => {
    const page = await readFile("src/renderer/JobWorkspace.tsx", "utf8");
    const docs = await readFile("src/renderer/Documents.tsx", "utf8");
    expect(page).not.toContain("function JobPdfExportButton");
    expect(page).toContain('toast(coverLetterMarkdown ? "PDFs saved." : "Resume PDF saved.")');
    expect(docs.slice(docs.indexOf("export function PdfChip"), docs.indexOf("function pdfFileActions"))).toContain("if (!pdf?.pdf) return null;");
    // The chip can only be dragged with a pointer, so it opens the same file actions as the menu (#792).
    expect(docs.match(/pdfFileActions\(\{ \.\.\./g)).toHaveLength(2);
    expect(docs.slice(docs.indexOf("function pdfFileActions"), docs.indexOf("function PdfFileItems"))).toMatch(/revealPdf[\s\S]*copyPdfPath|copyPdfPath[\s\S]*revealPdf/);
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
  it("a flagged line has its reason under it, not a chip or card above the document (U208)", async () => {
    const page = await readFile("src/renderer/JobWorkspace.tsx", "utf8");
    expect(page).not.toContain("framing-review");
    expect(page.match(/lineNotes=\{\{ notes: (?:resume|letter)Notes/g)).toHaveLength(2);
  });

  it("the job page's documents have no second export control, and Saved is a toast", async () => {
    const page = await readFile("src/renderer/JobWorkspace.tsx", "utf8");
    const docs = await readFile("src/renderer/Documents.tsx", "utf8");
    expect(page).toContain("isBaseResume={false} exportHere={false}");
    expect(docs).toContain("canExport && exportHere && <MarkdownExportButton");
    expect(docs).not.toContain('setMessage("Saved locally")');
    expect(docs).not.toContain('state === "saved" ? "Saved"');
  });
});

describe("Show less, reveal on demand: sidebar and saved messages (U89, #187)", () => {
  it("Favorites fold, remembered, and start folded past three", async () => {
    const app = await readFile("src/renderer/App.tsx", "utf8");
    expect(app).toContain("favoritesOpenPick ?? favoriteJobs.length <= 3");
    expect(app).toContain('writeSaved("sensei-side-favorites"');
    expect(app).toContain('className="side-recent-toggle" aria-expanded={favoritesOpen}');
  });

  it("finished saves are a toast, not a label that stays", async () => {
    const shared = await readFile("src/renderer/app-shared.tsx", "utf8");
    expect(shared).toContain("export function toast(message: string");
    for (const file of ["AgyBehaviorSettings", "BrowserSetting", "CandidateProfile", "RecruiterSettings"]) {
      const source = await readFile(`src/renderer/${file}.tsx`, "utf8");
      expect(source, file).toContain("toast(");
      expect(source, file).not.toMatch(/role="status">Saved\.?</);
    }
    const agy = await readFile("src/renderer/AgyBehaviorSettings.tsx", "utf8");
    expect(agy).not.toContain('state === "saved" ? "Saved. Jobs drafted');
  });
});

describe("Job tabs: plain tabs and one More menu (#547, #550; U195, U199)", () => {
  it("documents are plain tabs; Checks and fit and the Posting sit in a More menu with a description each", async () => {
    const page = await readFile("src/renderer/JobWorkspace.tsx", "utf8");
    expect(page).not.toContain("<TabMenu");
    expect(page).toContain("...tabItems.filter((item) => !item.more).map(tabButton)");
    expect(page).toContain('<JobMoreMenu key="more"');
    expect(page).toMatch(/<summary role="tab" id="job-tab-more"[^>]*>More\{waiting/);
    expect(page).toContain('role="menuitemradio" aria-checked={active?.id === item.id}');
  });
  it("the resume and letter offer Compare with base, not the posting beside them", async () => {
    const page = await readFile("src/renderer/JobWorkspace.tsx", "utf8");
    expect(page).toContain('"Compare with base"');
    expect(page).not.toMatch(/side-by-side|Posting side by side|WithPosting/);
  });
});

describe("Overview and Checks say it once (#223)", () => {
  it("Tracking folds to one summary line, the empty Interviews card hides, Checks has no files table, the empty Interview tab is one line", async () => {
    const page = await readFile("src/renderer/JobWorkspace.tsx", "utf8");
    expect(page).toMatch(/<details className="tracker-fold">\s*<summary><h2>Tracking<\/h2>/);
    expect(page).toContain("(interviewLoading || rounds.length > 0) && <section");
    expect(page).not.toContain("<h2>Application files</h2>");
    const interview = await readFile("src/renderer/InterviewView.tsx", "utf8");
    expect(interview).not.toContain("It writes a question bank, prep notes, and company research for this job.");
  });
});

describe("Jobs page: one View menu, and sidebar counts that agree (#224)", () => {
  it("layout sits in View, Select in the more menu, and the sidebar hides a zero Jobs count", async () => {
    const jobs = await readFile("src/renderer/JobsHome.tsx", "utf8");
    const toolbar = jobs.slice(jobs.indexOf("const toolbar = <>"), jobs.indexOf("{facets.company && <CompanyStrip"));
    const view = toolbar.slice(toolbar.indexOf('jobs-view-menu'), toolbar.indexOf("</details>"));
    expect(view).toContain('aria-label="Layout"');
    expect(toolbar).not.toMatch(/className="filter-toggle" aria-pressed=\{selecting\}/);
    expect(toolbar).toContain('"Select jobs"');
    expect(jobs).toMatch(/<button className="btn-link" onClick=\{exitSelect\}>Done<\/button>/);
    const app = await readFile("src/renderer/App.tsx", "utf8");
    expect(app).toContain("liveApplicationCount(jobs) > 0 && <span");
  });
});

describe("Fit is one list, gaps first (U208, changes U107)", () => {
  it("shows blockers, then what to learn, and folds what is met", async () => {
    const page = await readFile("src/renderer/JobWorkspace.tsx", "utf8");
    expect(page).not.toContain("FitTabs");
    expect(page).toMatch(/rows\(of\("blocker"\)[^\n]*rows\(of\("learnable"\)[^\n]*rows\(gaps[^\n]*rows\(met/);
    expect([4, 6, 7, 8].map((rows) => firstAsked(rows, 0))).toEqual([4, 6, 7, 5]);
    expect(firstAsked(12, 6)).toBe(6);
    // The first five stand open; the button names how many there are (#789).
    expect(page).toMatch(/Show all \$\{rows\.length\}|Show all \{rows\.length\}/);
  });
});

describe("Job page alignment (#235)", () => {
  it("fills the width on data pages, holds reading text to the measure, and gives the header controls one height (#520)", async () => {
    const css = await readFile("src/renderer/layout.css", "utf8");
    expect(css).toMatch(/\.job-page \{ min-width: 0; \}/);
    expect(css).toMatch(/\.jobs-home \{ min-width: 0; \}/);
    expect(css).toMatch(/\.doc-inline \{ padding-top: var\(--space-3\); \}/);
    expect(css).toMatch(/\.job-head-meta \.stage-select select \{[^}]*height: 32px/);
  });
});

describe("Page tabs grouped into dropdowns (#239)", () => {
  it("Job Search, Profile and Agy group related tabs, so each row has at most four", async () => {
    const tabs = (parts: Array<{ label: string; group?: string }>) => [...new Set(parts.map((part) => part.group ?? part.label))];
    expect(tabs(SEARCH_PARTS)).toEqual(["Matches", "Search"]);
    expect(tabs(profileParts({ dataAnalysis: true, applicationQuestions: true, candidates: false, interviewProfile: true }))).toEqual(["Setup", "Career files", "Your data", "Interview"]);
    expect(tabs(AGY_PARTS)).toEqual(["Runs", "Actions", "Behavior", "Conversations", "How it works"]);
  });
});

describe("Profile setup says it once (#240)", () => {
  it("folds done steps into one line, keeps to-dos to one line, and merges the two add buttons", async () => {
    const setup = await readFile("src/renderer/SetupAndContext.tsx", "utf8");
    expect(setup).toContain('<details className="setup-done-group panel"><summary>Done');
    expect(setup).toContain('title={item.improves}');
    expect(setup).not.toContain("<small>{item.improves}</small></div>");
    expect(setup).toContain('<details className="jobs-more add-menu"><summary className="btn-quiet">Add ▾</summary>');
  });
});

describe("Navigation says it once (#242)", () => {
  it("the top bar's quick settings drop what the sidebar and its toggle already do, and the note paragraph", async () => {
    const app = await readFile("src/renderer/App.tsx", "utf8");
    const menu = app.slice(app.indexOf("function TopbarMenu("), app.indexOf("function CompanyDialog("));
    expect(menu).not.toMatch(/Hide sidebar|Show sidebar|"Settings…"|topbar-menu-note/);
    expect(menu).toContain('aria-label="Quick settings"');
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

describe("Fit card must-haves (U207)", () => {
  it("counts each must-have once, gaps first", async () => {
    const { mustHaveLine } = await import("../src/renderer/JobWorkspace");
    const statuses = ["met", "met", "met", "met", "learnable", "learnable", "learnable", "learnable"];
    expect(mustHaveLine(statuses.map((status) => ({ status })))).toBe("4 of 8 must-haves to learn");
    expect(mustHaveLine([{ status: "met" }, { status: "blocker" }])).toBe("1 blocker in 2 must-haves");
    expect(mustHaveLine([{ status: "learnable" }, { status: "blocker" }, { status: "met" }])).toBe("1 blocker and 1 to learn, of 3 must-haves");
    expect(mustHaveLine([{ status: "met" }, { status: "met" }])).toBe("All 2 must-haves met");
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
    expect(issueKind("RESUME_KEYWORDS_MISSING")).toBe("Keywords the resume leaves out");
    expect(staleCopy(["jobs/a/original_jd.md"])).toBe("The posting changed after this draft was written. Draft it again to use it.");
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
    expect((await read()).match(/^\.process-list \.process-row \{[^}]*\}/m)?.[0]).toMatch(/minmax\(190px, 1\.5fr\) 128px minmax\(150px, 1\.1fr\) 112px 92px 172px;/);
    // The score cell is drawn in every row, empty or not.
    expect(await readFile("src/renderer/InterviewsHome.tsx", "utf8")).toContain('className="process-mock">{latest !== undefined');
  });
});
