import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { linkRecordings, scanRecordings } from "../electron/content-refresh";
import { renameJobFolder, rewriteJobId, targetJobId } from "../electron/job-rename";
import { importRecordingText } from "../electron/recording-import";

// Renaming a job's folder to match its details (#115). Fictional candidate (Alex Morgan) only.
const OLD = "acme-support-engineer";

async function workspace() {
  const root = await mkdtemp(join(tmpdir(), "sensei-rename-"));
  const write = async (path: string, content: string | Buffer) => { await mkdir(join(root, path, ".."), { recursive: true }); await writeFile(join(root, path), content); };
  await write("profile/candidate.json", JSON.stringify({ schemaVersion: 1, identity: { fullName: "Alex Morgan", artifactPrefix: "Alex_Morgan" }, sources: { baseResumePath: null }, career: {}, preferences: { resume: {}, coverLetter: {} }, truth: {}, updatedAt: "2026-11-10T00:00:00.000Z" }));
  await write(`jobs/${OLD}/.sensei/job.json`, JSON.stringify({ jobId: OLD, company: "Acme", title: "Support Engineer" }));
  await write(`jobs/${OLD}/.sensei/job-overrides.json`, JSON.stringify({ schemaVersion: 1, company: "Northstar Labs" }));
  await write(`jobs/${OLD}/Alex_Morgan_Acme_Resume.md`, "# Alex Morgan\n");
  await write(`jobs/${OLD}/.sensei/application_draft.json`, JSON.stringify({ jobId: OLD, resumeName: "Alex_Morgan_Acme_Resume.md" }));
  await write(`jobs/${OLD}/interviews/interview.json`, JSON.stringify({ jobId: OLD, artifactPaths: [`jobs/${OLD}/interviews/01-recruiter-screen/prep.md`] }));
  await write(`jobs/${OLD}/.sensei/evidence_snapshot.json`, gzipSync(JSON.stringify({ jobId: OLD, evidenceRows: [{ evidenceId: `job:${OLD}:original-jd`, sourcePath: `jobs/${OLD}/original_jd.md` }] })));
  await write("profile/answer_bank.json", JSON.stringify({ schemaVersion: 1, answers: [{ id: "a1", jobId: OLD, question: "Q", answer: "A" }] }));
  await write(".sensei/job_queue.json", JSON.stringify({ autoRun: false, items: [] }));
  return { root, write };
}

describe("rename a job folder to match its details (#115)", () => {
  it("names the target after the corrected company and title, unique among jobs", async () => {
    const { root, write } = await workspace();
    expect(await targetJobId(root, OLD)).toBe("northstar-labs-support-engineer");
    await write("jobs/northstar-labs-support-engineer/.sensei/job.json", "{}");
    expect(await targetJobId(root, OLD)).toBe("northstar-labs-support-engineer-2");
  });

  it("moves the folder, renames the resume, and rewrites every stored reference", async () => {
    const { root } = await workspace();
    const result = await renameJobFolder(root, OLD);
    const NEW = "northstar-labs-support-engineer";
    expect(result).toMatchObject({ oldId: OLD, newId: NEW, renamedFiles: [{ from: "Alex_Morgan_Acme_Resume.md", to: "Alex_Morgan_Northstar_Labs_Resume.md" }] });
    expect(existsSync(join(root, "jobs", OLD))).toBe(false);
    const job = join(root, "jobs", NEW);
    expect(existsSync(join(job, "Alex_Morgan_Northstar_Labs_Resume.md"))).toBe(true);
    expect(JSON.parse(await readFile(join(job, ".sensei/application_draft.json"), "utf8"))).toEqual({ jobId: NEW, resumeName: "Alex_Morgan_Northstar_Labs_Resume.md" });
    expect(JSON.parse(await readFile(join(job, "interviews/interview.json"), "utf8")).artifactPaths).toEqual([`jobs/${NEW}/interviews/01-recruiter-screen/prep.md`]);
    const snapshot = JSON.parse(gunzipSync(await readFile(join(job, ".sensei/evidence_snapshot.json"))).toString());
    expect(snapshot.evidenceRows[0]).toEqual({ evidenceId: `job:${NEW}:original-jd`, sourcePath: `jobs/${NEW}/original_jd.md` });
    expect(JSON.parse(await readFile(join(root, "profile/answer_bank.json"), "utf8")).answers[0].jobId).toBe(NEW);
    expect(await readFile(join(root, ".sensei/activity.jsonl"), "utf8")).toMatch(/"type":"job_renamed","oldId":"acme-support-engineer","newId":"northstar-labs-support-engineer"/);
  });

  it("keeps a recording linked to the job, linked later or chosen when it was added (#730)", async () => {
    const { root, write } = await workspace();
    await write("debrief/call.md", "A call.");
    await linkRecordings(root, ["debrief/call.md"], OLD);
    await importRecordingText(root, "Notes chosen for this job when added.", "interview", OLD, new Date(2026, 11, 20));
    await renameJobFolder(root, OLD);
    const linked = await scanRecordings(root, ["northstar-labs-support-engineer"]);
    expect(linked.map((recording) => recording.jobId)).toEqual(["northstar-labs-support-engineer", "northstar-labs-support-engineer"]);
  });

  it("keeps a recording linked only by its file name, and never links one that was only suggested (#740, U230)", async () => {
    const { root, write } = await workspace();
    await write("debrief/acme-recruiter.md", "A call about the queue.");
    await write("debrief/tuesday.md", "Meeting Title: Acme support engineer interview\n\nAcme asked about the queue.");
    await write("debrief/lunch.md", "Lunch.");
    await renameJobFolder(root, OLD);
    const NEW = "northstar-labs-support-engineer";
    const after = await scanRecordings(root, [{ id: NEW, company: "Northstar Labs", title: "Support Engineer" }]);
    expect(Object.fromEntries(after.map((recording) => [recording.path, recording.jobId]))).toEqual({ "debrief/acme-recruiter.md": NEW, "debrief/lunch.md": null, "debrief/tuesday.md": null });
  });

  it("puts every stored reference back when the folder can't be moved", async () => {
    const { root, write } = await workspace();
    await write("debrief/call.md", "A call.");
    await write("debrief/acme-recruiter.md", "Another call.");
    await linkRecordings(root, ["debrief/call.md"], OLD);
    const read = () => Promise.all([".sensei/content-sources.json", "profile/answer_bank.json", `jobs/${OLD}/.sensei/application_draft.json`, `jobs/${OLD}/Alex_Morgan_Acme_Resume.md`].map((path) => readFile(join(root, path), "utf8")));
    const before = await read();
    // The log can't be written: its place is taken by a folder, so the last step fails after the move.
    await mkdir(join(root, ".sensei/activity.jsonl"), { recursive: true });
    // What to do, in plain words, never the system's own error.
    await expect(renameJobFolder(root, OLD)).rejects.toThrow(/^The folder couldn't be renamed\. Close .* try again\.$/);
    expect(await read()).toEqual(before);
    expect(existsSync(join(root, "jobs/northstar-labs-support-engineer"))).toBe(false);
  });

  it("refuses a queued job and leaves everything as it was", async () => {
    const { root, write } = await workspace();
    await write(".sensei/job_queue.json", JSON.stringify({ autoRun: false, items: [{ id: "item-123456", kind: "link", url: "https://example.com/job", status: "queued", jobId: OLD, addedAt: "2026-11-10T00:00:00.000Z" }] }));
    await expect(renameJobFolder(root, OLD)).rejects.toThrow(/in the queue/);
    expect(existsSync(join(root, "jobs", OLD, "Alex_Morgan_Acme_Resume.md"))).toBe(true);
  });

  it("does nothing when the folder already matches, and never touches other IDs that only contain the old one", async () => {
    const { root, write } = await workspace();
    await write(`jobs/${OLD}/.sensei/job-overrides.json`, JSON.stringify({ schemaVersion: 1 }));
    expect(await renameJobFolder(root, OLD)).toBeNull();
    expect(rewriteJobId(`"${OLD}-2" jobs/${OLD}-2/x jobs/${OLD}/y`, OLD, "new")).toBe(`"${OLD}-2" jobs/${OLD}-2/x jobs/new/y`);
  });
});
