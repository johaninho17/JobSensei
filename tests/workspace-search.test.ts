import { mkdtemp, mkdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { invalidateSearchIndex, searchWorkspace } from "../electron/search";
import { buildJobActions } from "../src/renderer/job-actions";
import type { InterviewOverview, JobFolderSummary } from "../src/shared/schemas";
import { rendererPagesSource } from "./renderer-source";

async function fixtureWorkspace(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "sensei-search-"));
  for (const path of ["context/structured", "context/fallback-references", "resumes", "cover-letters", "debrief", "jobs/example-labs/.sensei", "jobs/example-labs/interviews/02-technical-challenge"]) {
    await mkdir(join(root, path), { recursive: true });
  }
  await writeFile(join(root, "context/structured/customer-work.md"), "# Customer work\nSupported onboarding and API troubleshooting.", "utf8");
  await writeFile(join(root, "context/fallback-references/hidden.md"), "fallback-only-secret", "utf8");
  await writeFile(join(root, "jobs/example-labs/.sensei/job.json"), JSON.stringify({ company: "Example Labs", title: "Developer Success Engineer" }), "utf8");
  await writeFile(join(root, "jobs/example-labs/.sensei/private.md"), "machine-state-secret", "utf8");
  await writeFile(join(root, "jobs/example-labs/evaluation.md"), "# Evaluation\nExample integration readiness.", "utf8");
  await writeFile(join(root, "jobs/example-labs/interviews/02-technical-challenge/practice_labs.json"), JSON.stringify({ prompt: "Debug webhook retries and idempotency." }), "utf8");
  return root;
}

describe("grouped workspace search", () => {
  it("finds job metadata, career evidence, application files, and interview labs", async () => {
    const root = await fixtureWorkspace();

    const jobs = await searchWorkspace(root, { query: "Example Labs", limit: 50 });
    const career = await searchWorkspace(root, { query: "onboarding", limit: 50 });
    const interview = await searchWorkspace(root, { query: "webhook", limit: 50 });

    expect(jobs.results.some((result) => result.kind === "job" && result.company === "Example Labs")).toBe(true);
    expect(jobs.results.some((result) => result.kind === "application" && result.relativePath === "jobs/example-labs/evaluation.md")).toBe(true);
    expect(career.results).toContainEqual(expect.objectContaining({ kind: "career", relativePath: "context/structured/customer-work.md" }));
    expect(interview.results).toContainEqual(expect.objectContaining({ kind: "interview", relativePath: "jobs/example-labs/interviews/02-technical-challenge/practice_labs.json" }));
    expect(interview.results[0].excerpt).toContain("webhook");
  });

  it("names a job as its page does: a missing company is said, and Edit details counts (#628)", async () => {
    const root = await fixtureWorkspace();
    await mkdir(join(root, "jobs/developpeur-web/.sensei"), { recursive: true });
    await writeFile(join(root, "jobs/developpeur-web/.sensei/job.json"), JSON.stringify({ company: null, title: "Développeur Web" }), "utf8");
    invalidateSearchIndex(root);
    const before = await searchWorkspace(root, { query: "Développeur", limit: 10 });
    expect(before.results.find((result) => result.kind === "job")).toMatchObject({ title: "Company not recorded", subtitle: "Développeur Web" });

    await writeFile(join(root, "jobs/developpeur-web/.sensei/job-overrides.json"), JSON.stringify({ title: "Ingénieur Données", company: "Northwind" }), "utf8");
    invalidateSearchIndex(root);
    const after = await searchWorkspace(root, { query: "Données", limit: 10 });
    expect(after.results.find((result) => result.kind === "job")).toMatchObject({ title: "Northwind", subtitle: "Ingénieur Données" });
  });

  it("excludes hidden machine state and fallback references", async () => {
    const root = await fixtureWorkspace();

    await expect(searchWorkspace(root, { query: "machine-state-secret", limit: 50 })).resolves.toMatchObject({ results: [] });
    await expect(searchWorkspace(root, { query: "fallback-only-secret", limit: 50 })).resolves.toMatchObject({ results: [] });
  });

  it("invalidates cached content deterministically", async () => {
    const root = await fixtureWorkspace();
    const path = join(root, "context/structured/customer-work.md");
    await searchWorkspace(root, { query: "onboarding", limit: 50 });
    await writeFile(path, "# Customer work\nNewly documented escalation support.", "utf8");

    expect((await searchWorkspace(root, { query: "escalation", limit: 50 })).results).toHaveLength(0);
    invalidateSearchIndex(root);
    expect((await searchWorkspace(root, { query: "escalation", limit: 50 })).results).toHaveLength(1);
  });
});

describe("a Job search result (#580)", () => {
  it("names the job, not a file in its folder, and opens the job page", async () => {
    const root = await fixtureWorkspace();
    const { results } = await searchWorkspace(root, { query: "Example Labs", limit: 50 });

    expect(results.find((result) => result.kind === "job")).toMatchObject({ jobId: "example-labs", relativePath: null });
    expect(results.find((result) => result.kind === "application")?.relativePath).toBe("jobs/example-labs/evaluation.md");
    expect(await rendererPagesSource()).toContain('if (result.kind === "job" && result.jobId) { void openJob(result.jobId); return; }');
  });
});

describe("Job Actions", () => {
  const job: JobFolderSummary = {
    id: "example-labs",
    relativePath: "jobs/example-labs",
    name: "example-labs",
    title: "Developer Success Engineer",
    company: "Example Labs",
    modifiedAt: "2026-07-30T00:00:00.000Z",
    artifactCount: 4,
  };

  it("recommends the interviewer-reported next round and never includes Enter", () => {
    const overview: InterviewOverview = {
      schemaVersion: 2,
      jobId: job.id,
      company: "Example Labs",
      role: job.title,
      currentRoundId: "01-recruiter-screen",
      rounds: [{
        id: "01-recruiter-screen",
        sequence: 1,
        stage: "recruiter_screen",
        label: "Recruiter screen",
        interviewer: null,
        format: null,
        assessmentMode: null,
        scheduledDate: null,
        status: "debriefed",
        legacy: false,
        artifactPaths: { research: null, prep: null, questionBank: null, challengeBrief: null, practiceLabs: null, debriefAnalysis: "jobs/example-labs/interviews/01-recruiter-screen/debrief_analysis.md" },
        debriefSourcePaths: [],
      }],
      knownProcess: [{ stage: "technical_challenge", label: "Implementation challenge", interviewer: null, format: null, sourceType: "reported_by_interviewer" }],
      isLegacy: false,
    };

    const actions = buildJobActions(job, overview, null);
    const recommended = actions.find((action) => action.recommended);

    expect(recommended?.prompt).toMatch(/^Prepare Example Labs .*technical challenge \(job: [a-z0-9-]+\)$/);
    expect(actions.some((action) => action.id === "team-panel-interview" && action.label === "Prepare team panel interview" && /^Prepare Example Labs.* team panel interview \(job: [a-z0-9-]+\)$/.test(action.prompt) && action.group === "Interview")).toBe(true);
    expect(actions.every((action) => !/[\r\n]/.test(action.prompt))).toBe(true);
  });

  it("recommends team panel preparation when advancing to the final stage", () => {
    const job: JobFolderSummary = {
      id: "example-labs",
      relativePath: "jobs/example-labs",
      name: "example-labs",
      title: "Forward Deployed Engineer",
      company: "Example Labs",
      createdAt: "2026-07-28T00:00:00.000Z",
      modifiedAt: "2026-07-28T00:00:00.000Z",
      artifactCount: 3,
      applicationStage: "interview",
      rating: 4.8,
      ratingDecision: "Strong Match",
      ratingConfidence: "high",
      ratingHighlights: [],
      ratingGaps: [],
      location: "San Francisco, CA",
      interviewRoundLabel: "Practical Evaluation",
      hasApplicationMaterials: true,
    };
    const overview: InterviewOverview = {
      schemaVersion: 2,
      jobId: "example-labs",
      company: "Example Labs",
      role: "Forward Deployed Engineer",
      currentRoundId: "03-practical-evaluation",
      rounds: [
        {
          id: "01-recruiter-screen",
          sequence: 1,
          title: "Recruiter screen",
          stage: "recruiter_screen",
          status: "debriefed",
          legacy: false,
          artifactPaths: { research: null, prep: null, questionBank: null, challengeBrief: null, practiceLabs: null, debriefAnalysis: null },
          debriefSourcePaths: [],
        },
        {
          id: "02-hiring-manager",
          sequence: 2,
          title: "Hiring manager",
          stage: "hiring_manager",
          status: "debriefed",
          legacy: false,
          artifactPaths: { research: null, prep: null, questionBank: null, challengeBrief: null, practiceLabs: null, debriefAnalysis: null },
          debriefSourcePaths: [],
        },
        {
          id: "03-practical-evaluation",
          sequence: 3,
          title: "Practical evaluation",
          stage: "practical_evaluation",
          status: "debriefed",
          legacy: false,
          artifactPaths: { research: null, prep: null, questionBank: null, challengeBrief: null, practiceLabs: null, debriefAnalysis: "jobs/example-labs/interviews/03-practical-evaluation/debrief_analysis.md" },
          debriefSourcePaths: [],
        },
      ],
      knownProcess: [
        { stage: "recruiter_screen", label: "Recruiter screen", interviewer: null, format: null, sourceType: "reported" },
        { stage: "hiring_manager", label: "Hiring manager", interviewer: null, format: null, sourceType: "reported" },
        { stage: "practical_evaluation", label: "Practical evaluation", interviewer: null, format: null, sourceType: "reported" },
        { stage: "final_panel", label: "Executive & Team Panel", interviewer: null, format: null, sourceType: "reported" },
      ],
      isLegacy: false,
    };

    const actions = buildJobActions(job, overview, null);
    const recommended = actions.find((action) => action.recommended);

    expect(recommended?.label).toBe("Prepare team panel interview");
    expect(recommended?.prompt).toMatch(/^Prepare Example Labs.* team panel interview \(job: [a-z0-9-]+\)$/);
  });

  it("keeps Job Actions unavailable without an unambiguous job", () => {
    expect(buildJobActions(null, null, null)).toEqual([]);
  });

  it("keeps the trimmed top bar: search, job chip, terminal toggle, one settings menu", async () => {
    const app = await rendererPagesSource(process.cwd());
    const header = app.slice(app.indexOf('<header className="topbar">'), app.indexOf("</header>", app.indexOf('<header className="topbar">')));

    expect(header).toContain('className="search-trigger"');
    expect(header).toContain("<TopbarMenu");
    expect(header).not.toContain(">Rescan</button>");
    expect(app).not.toContain('className="statusbar"');
    expect(app).not.toContain("Codex / antigravity terminal");
    expect(app).toContain("window.sensei.terminal.insertPrompt");
  });
});

describe("design system (Phase 3)", () => {
  it("has one owner for color tokens and no all-caps UI labels", async () => {
    const [styles, tokens, app, settings] = await Promise.all(["styles.css", "tokens.css", "App.tsx", "SettingsView.tsx"].map((file) => readFile(join(process.cwd(), "src/renderer", file), "utf8")));

    expect(tokens).toMatch(/--canvas:[\s\S]*--brass:[\s\S]*:root\[data-theme="light"\]/);
    expect(styles).not.toMatch(/--(?:canvas|ink|brass|leaf|sensei-[a-z-]+):/);
    expect(styles).not.toContain("text-transform: uppercase");
    expect(styles.match(/#[0-9a-fA-F]{6}\b/g)?.length ?? 0).toBeLessThanOrEqual(8);
    for (const source of [app, settings]) expect(source).not.toMatch(/>[A-Z][A-Z &/-]{5,}</);
  });

  it("keeps one navigation model and one interview view", async () => {
    const app = await rendererPagesSource(process.cwd());
    const sidebar = app.slice(app.indexOf('className="app-sidebar"'), app.indexOf("</nav>", app.indexOf('className="app-sidebar"')));
    // Setup and Career context are one Profile item (U78): it opens setup-home, the Profile page's first tab.
    for (const page of ["jobs-home", "interviews-home", "setup-home"]) expect(sidebar).toContain(`showPage("${page}")`);
    expect(sidebar).not.toContain('showPage("context-home")');
    expect(app.match(/<InterviewView /g)?.length).toBe(2); // job tab and pop-out window
    expect(app).not.toMatch(/function InterviewDashboard|function InterviewGuide/);
    expect(app).toContain('readSaved("sensei-theme-v2") === "dark" ? "dark" : "light"');
  });

  it("lets the user track status from the job page and the board", async () => {
    const app = await rendererPagesSource(process.cwd());
    expect(app).toContain('<StageSelect job={job} label="Application status" onChange={setStatus} />');
    // Status views (Active by default) as sidebar sub-items and the header menu (U79); Archived splits jobs that reached interviews.
    expect(app).toMatch(/export const JOB_TABS[\s\S]*id: "active"[\s\S]*id: "archived"/);
    expect(app).toContain('label="Jobs by status"');
    expect(app).toContain("Reached interviews");
    expect(app).toMatch(/function JobMenu[\s\S]*statusChoices\(job\)\.map[\s\S]*role="menuitemradio"[\s\S]*handlers\.onSetStatus\(status\)/);
    expect(app).toContain('useUiState<JobsView>("sensei-jobs-view", "list", { saved: oneOf(["list", "board"] as const) })');
  });

  it("has toasts with undo, a shortcuts list, and a palette without all-caps tags", async () => {
    const [app, palette] = await Promise.all(["App.tsx", "SearchPalette.tsx"].map((file) => readFile(join(process.cwd(), "src/renderer", file), "utf8")));
    expect(app).toMatch(/function ToastRegion[\s\S]*role="status" aria-live="polite"[\s\S]*Undo/);
    expect(app).toMatch(/updateTracker\(jobId, update\.status \? undoMove\(job, tracker, current\) : \{ archivedAt: job\.tracker\?\.archivedAt \?\? null \}, \{ quiet: true, undoOf: update\.status && tracker\.status \}\)/);
    expect(app).toContain("function ShortcutsPanel");
    expect(palette).not.toMatch(/"(?:JOB|CTX|INT|APP|ACT|ESC)"|>(?:JOB|CTX|INT|APP|ACT|ESC)</);
    expect(palette).toContain("rememberRecent(entry.action.id)");
  });

  it("keeps the console dark in both themes, while the Agy panel and chat follow the theme (#237)", async () => {
    const tokens = await readFile(join(process.cwd(), "src/renderer/tokens.css"), "utf8");
    expect(tokens).toMatch(/\.terminal-host, \.console-note \{[^}]*--canvas: var\(--term-bg\)/);
    expect(tokens).not.toMatch(/\.terminal-panel \{[^}]*--canvas: var\(--term-bg\)/);
  });
});
