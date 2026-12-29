import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { matchJob } from "../electron/content-refresh";

// #282: a job's debriefs (linked by file name) show on its Interview tab, this round's first.
describe("a job's debriefs", () => {
  it("the scan links a debrief to its job by the file name", () => {
    expect(matchJob("debrief/northwind-hiring-manager-notes-2026-11-28.md", ["northwind-solutions-engineer", "acme-support"])).toBe("northwind-solutions-engineer");
  });
  it("the round's Debrief tab and a job without rounds list them, mocks left out", () => {
    const view = readFileSync("src/renderer/InterviewView.tsx", "utf8");
    expect(view).toContain("<JobDebriefs job={job} round={round} onOpenFile={onOpenFile} />");
    expect(view).toContain("<JobDebriefs job={job} round={null} onOpenFile={onOpenFile} />");
    expect(view).toContain("recording.jobId === job.id");
    expect(view).toContain("This round");
  });
});
