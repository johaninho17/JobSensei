import { mkdir, mkdtemp, readFile, readdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { loadStagedJobDescription, stagePastedJobDescription } from "../electron/jd-fetch";
import { stageFetchedJobDescription } from "../electron/evidence-snapshot";
import { jobIdFor } from "../electron/job-identity";
import { postingKey, samePosting } from "../src/shared/posting-identity";

// #456: a job is its posting, not its company and title.
const body = (place: string) => `## What you'll do\n${"- Help customers connect their data and fix sync issues.\n".repeat(8)}- Work from ${place}.\n## Pay\n- $120,000 per year\n`;
const posting = (url: string, place = "Remote") => `# Support Analyst\n\n**Company:** Northstar Labs  \n**Source:** ${url}\n\n${body(place)}`;
const ASHBY_A = "https://jobs.ashbyhq.com/northstar/0b3a8c2e-1111-4aaa-9bbb-123456789abc";
const ASHBY_B = "https://jobs.ashbyhq.com/northstar/7d1e2f30-2222-4ccc-8ddd-abcdef012345";

async function job(root: string, id: string, markdown: string, status?: string, pdf = false) {
  await mkdir(join(root, "jobs", id, ".sensei"), { recursive: true });
  await writeFile(join(root, "jobs", id, "original_jd.md"), markdown);
  if (status) await writeFile(join(root, "jobs", id, ".sensei", "tracker.json"), JSON.stringify({ status, updatedAt: "2026-08-08T00:00:00.000Z", history: [] }));
  if (pdf) { await mkdir(join(root, "jobs", id, "pdfs")); await writeFile(join(root, "jobs", id, "pdfs", "Resume.pdf"), "%PDF"); }
}

describe("posting identity", () => {
  it("compares board posting IDs, then links, then text", () => {
    expect(postingKey(`${ASHBY_A}/application`)).toBe(postingKey(ASHBY_A));
    expect(postingKey("https://job-boards.greenhouse.io/northstar/jobs/123")).toBe(postingKey("https://northstar.example/careers?gh_jid=123"));
    expect(samePosting({ markdown: posting(ASHBY_A) }, { markdown: posting(ASHBY_B) })).toBe(false);
    expect(samePosting({ markdown: posting(ASHBY_A) }, { markdown: posting(`${ASHBY_A}/application`, "Austin") })).toBe(true);
    // No link on one side: nearly the same text is the same posting; a changed one is not.
    expect(samePosting({ url: null, markdown: body("Remote") }, { markdown: posting(ASHBY_A) })).toBe(true);
    expect(samePosting({ url: null, markdown: body("Remote").replace(/Help customers.*\n/g, "Lead onboarding for new hospital clinics.\n") }, { markdown: posting(ASHBY_A) })).toBe(false);
  });

  it("gives a repost its own job and reuses only the same, still-open posting", async () => {
    const root = await mkdtemp(join(tmpdir(), "sensei-identity-"));
    const base = "northstar-labs-support-analyst";
    expect(await jobIdFor(root, base, { url: ASHBY_A, markdown: posting(ASHBY_A) })).toEqual({ jobId: base, earlierJobId: null });
    await job(root, base, posting(ASHBY_A));
    // Same posting, job still open: the same job.
    expect(await jobIdFor(root, base, { url: ASHBY_A, markdown: posting(ASHBY_A) })).toEqual({ jobId: base, earlierJobId: null });
    // Another posting of the role: its own job, pointing back to the earlier one.
    expect(await jobIdFor(root, base, { url: ASHBY_B, markdown: posting(ASHBY_B) })).toEqual({ jobId: `${base}-2`, earlierJobId: base });
    // The same posting after applying (a status, or PDFs made) is never drafted over.
    await writeFile(join(root, "jobs", base, ".sensei", "tracker.json"), JSON.stringify({ status: "rejected", updatedAt: "2026-10-26T00:00:00.000Z", history: [] }));
    expect((await jobIdFor(root, base, { url: ASHBY_A, markdown: posting(ASHBY_A) })).jobId).toBe(`${base}-2`);
    await job(root, "harbor-analyst", posting(ASHBY_A), undefined, true);
    expect((await jobIdFor(root, "harbor-analyst", { url: ASHBY_A, markdown: posting(ASHBY_A) })).jobId).toBe("harbor-analyst-2");
  });

  it("names a pasted repost's own job when staging, and the snapshot never drafts a different posting into an old folder", async () => {
    const root = await mkdtemp(join(tmpdir(), "sensei-identity-"));
    const base = "northstar-labs-support-analyst";
    await job(root, base, posting(ASHBY_A), "rejected");
    const meta = await stagePastedJobDescription(root, `# Support Analyst\n\nCompany: Northstar Labs\nLocation: Austin\n\n${body("Austin")}`, "paste-repost1");
    expect(meta).toMatchObject({ suggestedJobId: `${base}-2`, earlierJobId: base });
    await loadStagedJobDescription(root, "paste-repost1");
    await stageFetchedJobDescription(root, `${base}-2`);
    expect(await readFile(join(root, "jobs", `${base}-2`, "original_jd.md"), "utf8")).toContain("Austin");
    expect(JSON.parse(await readFile(join(root, "jobs", `${base}-2`, ".sensei", "earlier_posting.json"), "utf8"))).toEqual({ jobId: base });
    // The old job is untouched.
    expect(await readFile(join(root, "jobs", base, "original_jd.md"), "utf8")).toBe(posting(ASHBY_A));
    // A posting staged for a folder that holds a different one stops the run instead of drafting the old posting.
    await job(root, "harbor-analyst", posting(ASHBY_B));
    await writeFile(join(root, ".sensei", "fetched_jd.json"), JSON.stringify({ url: ASHBY_A, fetchedAt: "2026-12-11T00:00:00Z", suggestedJobId: "harbor-analyst" }));
    await writeFile(join(root, ".sensei", "fetched_jd.md"), posting(ASHBY_A));
    await expect(stageFetchedJobDescription(root, "harbor-analyst")).rejects.toThrow(/different posting/);
    expect(await readFile(join(root, "jobs", "harbor-analyst", "original_jd.md"), "utf8")).toBe(posting(ASHBY_B));
    expect((await readdir(join(root, "jobs"))).sort()).toEqual(["harbor-analyst", base, `${base}-2`].sort());
  });
});
