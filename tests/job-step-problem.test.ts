// A draft that can't be sent says why at the button that was pressed, not under the whole resume (#718).
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { mainAction } from "../src/renderer/job-main-action";
import { DRAFT_ACTION_ID, type JobAction } from "../src/renderer/job-actions";

describe("the job page's draft button", () => {
  it("shows what stops it beside the button", () => {
    const page = readFileSync("src/renderer/JobWorkspace.tsx", "utf8"), app = readFileSync("src/renderer/App.tsx", "utf8");
    const step = page.slice(page.indexOf('<header className="job-head">'), page.indexOf("runMain}>"));
    expect(step).toContain("{draftProblem && <Problem>{draftProblem}{onSignIn");
    expect(app).toContain("draftProblem={draftProblem?.jobId === viewedJob.id ? draftProblem.message : null}");
  });
  it("offers nothing to press while the job waits for Agy", () => {
    expect(readFileSync("src/renderer/JobWorkspace.tsx", "utf8")).toContain('queuePlace && queuePlace.state !== "stopped" ? null : main && ');
  });
});

describe("the main button follows the job", () => {
  const draft = { id: DRAFT_ACTION_ID, label: "Draft now", recommended: true } as JobAction;
  const input = { next: undefined, closed: false, ready: true, resume: true, pdf: "none" as const, marksApplied: true, round: undefined };
  it("goes from writing to the PDFs, and to applied only where PDFs don't mark it", () => {
    expect(mainAction({ ...input, next: draft, ready: false })).toMatchObject({ kind: "agy", label: "Draft now" });
    expect(mainAction(input)).toEqual({ kind: "pdfs", label: "Make PDFs", hint: "Makes the PDFs and marks the job applied." });
    expect(mainAction({ ...input, marksApplied: false })).toEqual({ kind: "pdfs", label: "Make PDFs" });
    expect(mainAction({ ...input, marksApplied: false, pdf: "current" })?.kind).toBe("applied");
  });
  it("a drafted job always has Make PDFs: older career files, unread PDFs or a warning never take its place (#823)", () => {
    for (const change of [{ next: draft }, { pdf: null }, { pdf: "stale" as const }, { pdf: "current" as const }]) expect(mainAction({ ...input, ...change })?.label).toBe("Make PDFs");
    const page = readFileSync("src/renderer/JobWorkspace.tsx", "utf8");
    const make = page.slice(page.indexOf("async function makePdfs()"), page.indexOf("const markApplied"));
    // The button knows nothing of the check, and making them asks only about edits that would be lost.
    expect(page.slice(page.indexOf("const main = mainAction("), page.indexOf("function runMain()"))).not.toMatch(/issue|error|warning/i);
    expect(make).not.toMatch(/issues|askConfirm|errors/);
    expect(mainAction({ ...input, resume: false })).toBeNull();
    expect(mainAction({ ...input, closed: true })).toBeNull();
    // Marked applied with no PDFs yet (#843); once they are made, or before that is known, nothing is offered.
    const applied = { ...input, ready: false, next: undefined };
    expect(mainAction({ ...applied, pdf: "none" })).toEqual({ kind: "pdfs", label: "Make PDFs" });
    expect(mainAction({ ...applied, pdf: "current" })).toBeNull();
    expect(mainAction({ ...applied, pdf: null })).toBeNull();
    expect(mainAction({ ...applied, pdf: "none", closed: true })).toBeNull();
  });
});
