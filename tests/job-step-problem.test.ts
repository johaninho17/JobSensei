// A draft that can't be sent says why at the button that was pressed, not under the whole resume (#718).
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("the job page's Write them", () => {
  it("shows what stops it beside the button", () => {
    const page = readFileSync("src/renderer/JobWorkspace.tsx", "utf8"), app = readFileSync("src/renderer/App.tsx", "utf8");
    const step = page.slice(page.indexOf('className="job-step"'), page.indexOf("</header>"));
    expect(step).toContain("{draftProblem && <Problem>{draftProblem}</Problem>}");
    expect(app).toContain("draftProblem={draftProblem?.jobId === viewedJob.id ? draftProblem.message : null}");
  });
});
