import { mkdtemp, mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { listJobFolders } from "../electron/job-folders";
import { normalPayText } from "../src/shared/pay";

const workspaceWith = async (posting: string) => {
  const root = await mkdtemp(join(tmpdir(), "sensei-saved-"));
  await mkdir(join(root, "jobs", "northstar-analyst"), { recursive: true });
  await writeFile(join(root, "jobs", "northstar-analyst", "original_jd.md"), posting);
  return root;
};

// A saved, not yet drafted job has only its posting (#592).
describe("a saved job's place and pay", () => {
  it("shows the location the posting states", async () => {
    const root = await workspaceWith("# Support Analyst\n\nCompany: Northstar Labs\nLocation: Tacoma, WA\n\nAnswer customer questions.\nPay: $21.50 an hour\n");
    const [job] = await listJobFolders(root);
    expect(job!.location).toBe("Tacoma, WA");
    expect(job!.role?.pay).toContain("$21.50");
  });

  it("else shows the place the search showed", async () => {
    const root = await workspaceWith("# Support Analyst\n\nAnswer customer questions.\n");
    await mkdir(join(root, ".sensei", "job-search"), { recursive: true });
    await writeFile(join(root, ".sensei", "job-search", "state.json"), JSON.stringify({ items: [{ jobId: "northstar-analyst", location: "Washington, DC" }] }));
    expect((await listJobFolders(root))[0]!.location).toBe("Washington, DC");
  });

  it("keeps cents in hourly pay only", () => {
    expect(normalPayText("$21.50/hour")).toBe("$21.50 an hour");
    expect(normalPayText("$20 - $24.75 an hour")).toBe("$20 – $24.75 an hour");
    expect(normalPayText("$90,000.50 a year")).toBe("$90,001 a year");
  });
});
