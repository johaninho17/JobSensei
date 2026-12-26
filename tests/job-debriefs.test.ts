import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { isOfRound } from "../src/renderer/Recordings";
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
    expect(readFileSync("src/renderer/Recordings.tsx", "utf8")).toContain('recording.jobId === job.id && recording.kind !== "practice"');
    expect(isOfRound("debrief/northwind-hiring-manager-notes.md", { id: "02-hiring-manager", label: "Hiring manager" })).toBe(true);
    expect(isOfRound("debrief/northwind-recruiter.md", { id: "02-hiring-manager", label: "Hiring manager" })).toBe(false);
  });
});
