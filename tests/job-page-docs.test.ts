import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// #21: the posting, the evaluation, and job files open inside the job page, so its header stays visible.
describe("job documents open inside the job page (#21)", () => {
  const source = (name: string) => readFileSync(`src/renderer/${name}.tsx`, "utf8");
  it("the posting is beside the documents, and the evaluation opens in place", () => {
    expect(source("JobWorkspace")).toContain("<FullPosting jobId={job.id}");
    expect(source("JobWorkspace")).not.toMatch(/onSelect\((?:postingPath|evaluation)/);
  });
  it("Files previews a file below its list, with a way to the full view", () => {
    const page = source("JobDetails");
    const files = page.slice(page.indexOf("export function JobFiles"));
    expect(files).toContain("whenSaved(() => setOpenPath(path))");
    expect(files).toContain("<DocInline path={open}");
    expect(files).toContain("Open full view");
  });
});
