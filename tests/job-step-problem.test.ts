// A draft that can't be sent says why at the button that was pressed, not under the whole resume (#718).
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { mainAction } from "../src/renderer/job-main-action";
import { DRAFT_ACTION_ID, type JobAction } from "../src/renderer/job-actions";

describe("the job page's draft button", () => {
  it("shows what stops it beside the button", () => {
    const page = readFileSync("src/renderer/JobWorkspace.tsx", "utf8"), app = readFileSync("src/renderer/App.tsx", "utf8");
    const step = page.slice(page.indexOf('<header className="job-head">'), page.indexOf("runMain}>"));
    expect(step).toContain("{draftProblem && <Problem>{draftProblem}</Problem>}");
    expect(app).toContain("draftProblem={draftProblem?.jobId === viewedJob.id ? draftProblem.message : null}");
  });
  it("offers nothing to press while the job waits for Agy", () => {
    expect(readFileSync("src/renderer/JobWorkspace.tsx", "utf8")).toContain('queuePlace && queuePlace.state !== "stopped" ? null : main && ');
  });
});

describe("the main button follows the job", () => {
  const draft = { id: DRAFT_ACTION_ID, label: "Draft", recommended: true } as JobAction;
  const input = { next: undefined, closed: false, ready: true, errors: 0, pdf: "none" as const, letter: true, marksApplied: true, round: undefined };
  it("goes from writing, to checking, to the PDFs, to applied", () => {
    expect(mainAction({ ...input, next: draft, ready: false })?.kind).toBe("agy");
    expect(mainAction({ ...input, errors: 1 })?.kind).toBe("review");
    expect(mainAction(input)).toEqual({ kind: "pdfs", label: "Make PDFs and mark applied" });
    expect(mainAction({ ...input, pdf: "current" })?.kind).toBe("applied");
  });
  it("speaks of one PDF where only a resume goes out, and never offers PDFs of a resume that is gone or a closed job", () => {
    expect(mainAction({ ...input, letter: false, pdf: "stale" })?.label).toBe("Update PDF and mark applied");
    expect(mainAction({ ...input, pdf: null })).toBeNull();
    expect(mainAction({ ...input, closed: true })).toBeNull();
  });
});
