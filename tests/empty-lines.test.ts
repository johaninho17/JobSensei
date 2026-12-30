// Empty states are one line and their action (#324): no dashed box, no big centered heading, no nested form shown
// before it's asked for.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { RUN_STOPPED } from "../src/shared/job-queue";
import { runFailed } from "../src/renderer/TerminalPanel";
import { describe, expect, it } from "vitest";

const source = (name: string) => readFileSync(join(__dirname, "..", "src", "renderer", name), "utf8");

describe("one-line empty states", () => {
  it("the job Interview tab shows one line; the mock form opens on demand", () => {
    const view = source("InterviewView.tsx");
    expect(view).toContain('<div className="empty-line"><span>{invited ? "No interview rounds yet." : "No interview rounds yet. Prepare once you\'re invited."}</span>');
    // Before an invite, preparing is offered quietly, matching the strip's "Prep when invited" (U207).
    expect(view).toContain('className={invited ? "btn-primary" : "btn-quiet"}');
    expect(view).toMatch(/const invited = \["interviewing", "offer"\]\.includes\(effectiveStatus\(job\)\)/);
    expect(view).toContain("mockOpen && <MockInterviewView");
  });

  it("Job Search with no matches is one line", () => {
    expect(source("JobSearchView.tsx")).not.toMatch(/dashboard-empty"><h2>\{running/);
  });

  it("Your data is one line until there are findings", () => {
    expect(source("DataAnalysis.tsx")).toContain('className="empty-line data-analysis-line"');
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
    expect(view).toContain('{status.state === "stale" ? "Draft again" : "Draft now"}');
    expect(view).toContain('{!sent && <button className="btn-quiet" disabled={validating}');
  });
});

describe("one next step and an honest drafted count (U207)", () => {
  it("has no written Next line on the Evaluation page (#827), and the Overview says drafted, not sent", () => {
    const workspace = readFileSync("src/renderer/JobWorkspace.tsx", "utf8");
    expect(workspace).not.toMatch(/app-check-next|Review and export submission PDFs/);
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
    // A finished draft reads as done whatever its check found (#823); only an unread posting is a failure.
    expect(panel).not.toMatch(/Needs fixes|Passed with warnings|run\.fitScore|run\.gate/);
    expect(runFailed({ kind: "application", state: "failed", issues: [{ code: "COVER_LENGTH" }] } as never)).toBe(false);
    expect(runFailed({ kind: "application", state: "failed", issues: [{ code: RUN_STOPPED }] } as never)).toBe(true);
    expect(runFailed({ kind: "fetch", state: "failed" } as never)).toBe(true);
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
