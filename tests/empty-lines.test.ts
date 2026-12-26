// Empty states are one line and their action (#324): no dashed box, no big centered heading, no nested form shown
// before it's asked for.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const source = (name: string) => readFileSync(join(__dirname, "..", "src", "renderer", name), "utf8");

describe("one-line empty states", () => {
  it("the job Interview tab shows one line; the mock form opens on demand", () => {
    const view = source("InterviewView.tsx");
    expect(view).toContain('<div className="empty-line"><span>{invited ? "No likely questions yet." : "No interview yet."}</span>');
    // Before an invite, preparing is offered quietly, matching the strip's "Prep when invited" (U207).
    expect(view).toContain('className={invited ? "btn-primary" : "btn-quiet"}');
    expect(view).toMatch(/const invited = \["interviewing", "offer"\]\.includes\(effectiveStatus\(job\)\)/);
    expect(view).toContain("open === \"mock\" && <MockInterviewView");
  });

  it("Job Search with no matches is one line", () => {
    expect(source("JobSearchView.tsx")).not.toMatch(/dashboard-empty"><h2>\{running/);
  });

  it("the check of your files is one line until there are findings", () => {
    expect(source("DataAnalysis.tsx")).toContain('{open.length > 0 && <ul');
    expect(source("DataAnalysis.tsx")).toContain('<p className="da-check muted">');
  });

  it("empty states have no dashed box", () => {
    const rule = source("layout.css").match(/^\.iv-empty-state \{[^}]*\}/m)?.[0] ?? "";
    expect(rule).not.toMatch(/dashed|padding/);
  });
});

// Check findings (U207): a job with no drafts shows no check counts; findings sit under the chip's own words; a stale
// or undrafted job's checks page makes Draft the one primary button.
describe("check findings on the job page", () => {
  it("hides counts on an undrafted job, groups findings by fix/check, and puts Draft first", () => {
    const view = source("JobWorkspace.tsx");
    expect(view).toContain("const allIssues = job.hasApplicationMaterials && !isArchived(job) ? status?.validation?.issues ?? [] : [];");
    expect(view).toContain("{issues.length > 0 && job.hasApplicationMaterials && <CheckIssues issues={issues} sent={sent} />}");
    expect(view).toContain('<h3 className="check-band">{checkCountLabel(errors.length, 0)}</h3>');
    expect(view).toContain('{status.state === "stale" ? "Draft again" : "Draft application"}');
    expect(view).toContain('className={onDraft ? "btn-quiet" : "btn-primary"}');
  });
});

describe("one next step and an honest drafted count (U207)", () => {
  it("hides the Next line when Draft is the primary button, and the Overview says drafted, not sent", () => {
    const workspace = readFileSync("src/renderer/JobWorkspace.tsx", "utf8");
    expect(workspace).toContain('{!onDraft && !sent && <p className="app-check-next">');
    expect(readFileSync("src/renderer/OverviewView.tsx", "utf8")).toContain('"drafted, not sent"');
  });
});

describe("Compare with base says what its number counts (U207)", () => {
  it("labels the count as changes", () => {
    expect(readFileSync("src/renderer/JobWorkspace.tsx", "utf8")).toContain('plural(compareChanges.changed, "change")');
  });
});

describe("the Agy run card has no count of its own (U207)", () => {
  it("shows the run's state, not a count that can disagree with the job's latest check", () => {
    const panel = readFileSync("src/renderer/TerminalPanel.tsx", "utf8");
    expect(panel).not.toContain("checkCountLabel");
    expect(panel).toContain("{RUN_STATE_LABEL[run.state]}</span>");
    // Said once: when the badge shows the state, the detail line leaves it out.
    expect(panel).toContain('{[toCheck > 0 && run.state !== "passed" ? null : RUN_STATE_LABEL[run.state], duration,');
  });
});

describe("the run card says it is the last run (U207)", () => {
  it("labels a finished run as the workspace's last run, since it can be another job's", () => {
    expect(readFileSync("src/renderer/TerminalPanel.tsx", "utf8")).toContain('{!running && <span className="run-last">Last run ·</span>}');
  });
  it("keeps those words on one line in a narrow panel; only the job's name shortens", () => {
    const css = readFileSync("src/renderer/layout.css", "utf8");
    expect(css).toMatch(/^\.run-status-line > strong, \.run-last \{ flex: 0 0 auto; white-space: nowrap;/m);
    expect(css).toMatch(/^\.run-label \{ flex: 0 1000 auto; min-width: 0; overflow: hidden;/m);
  });
});
