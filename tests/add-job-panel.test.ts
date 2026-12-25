import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { loadStagedJobDescription, readStagedPosting, saveStagedJob, setStagedFacts, stagePastedJobDescription, withHeaderFacts } from "../electron/jd-fetch";
import { postingRecordFor } from "../electron/posting-record";
import { addedToast, draftWarnings, knownBefore } from "../src/renderer/AddJobPanel";
import { listJobFolders } from "../electron/job-folders";
import { rememberJob } from "../src/shared/application-history";
import { advanceQueue, newQueueItem } from "../src/shared/job-queue";
import type { StagedReading } from "../src/shared/schemas";

// The add-job panel (#516, U183). Fictional postings only (Northstar Labs).

const POSTING = `Solutions Engineer

About Northstar Labs
Northstar Labs builds route planning software for regional freight carriers and their dispatch teams across the country.

What you will do
- Run discovery calls with customer teams and map their dispatch workflows.
- Build demos on the Northstar platform for each prospect.
- Partner with sales on technical evaluations and pilots.

What we look for
- 3+ years in a customer-facing technical role.
- Working knowledge of REST APIs and SQL.
- Clear writing for customers and internal teams.
`;

const reading = (patch: Partial<StagedReading["reading"]> = {}, meta: Partial<StagedReading["meta"]> = {}): StagedReading => ({
  meta: { url: "pasted", title: "Solutions Engineer", company: "Northstar Labs", location: null, suggestedJobId: null, ...meta },
  reading: { title: "Solutions Engineer", company: "Northstar Labs", location: null, workSetup: null, pay: null, requirements: 6, duties: 5, characters: 2400, sections: [], ...patch },
});
const fields = { title: "Solutions Engineer", company: "Northstar Labs", location: "", workSetup: "", pay: "" };

describe("the add-job panel", () => {
  it("writes the confirmed facts into the posting header, before Source, and removes an emptied one", () => {
    const markdown = "# Job Description\n\n**Company:** Old Name  \n**Location:** Austin  \n**Source:** pasted\n\nBody text.\n";
    const updated = withHeaderFacts(markdown, { title: "Solutions Engineer", company: "Northstar Labs", location: "", workSetup: "Hybrid", pay: "$90,000–$110,000/year" });
    expect(updated).toBe("# Solutions Engineer\n\n**Company:** Northstar Labs  \n**Work setup:** Hybrid  \n**Compensation:** $90,000–$110,000/year  \n**Source:** pasted\n\nBody text.\n");
  });

  it("saves the corrected fields so the reader, and so the snapshot and Agy, read them", async () => {
    const root = await mkdtemp(join(tmpdir(), "sensei-add-job-"));
    const staged = await stagePastedJobDescription(root, POSTING, "paste-panel001");
    expect(staged.company).toBe("Northstar Labs");
    const saved = await setStagedFacts(root, "paste-panel001", { title: "Senior Solutions Engineer", company: "Northstar Labs", location: "Austin, TX", workSetup: "Hybrid", pay: "" });
    expect(saved).toMatchObject({ title: "Senior Solutions Engineer", company: "Northstar Labs", location: "Austin, TX", unsure: [] });
    expect(saved.suggestedJobId).toMatch(/^northstar-labs-senior-solutions-engineer/);
    const { markdown } = await readStagedPosting(root, "paste-panel001");
    const record = postingRecordFor(markdown);
    expect(record).toMatchObject({ title: "Senior Solutions Engineer", company: "Northstar Labs", location: "Austin, TX" });
    expect(record.workSetup?.mode).toBe("hybrid");
    expect(record.requirements.length).toBeGreaterThan(0);
  });

  it("shows the reader's checks as warnings: no title, title is the company, no requirements, a short posting", () => {
    expect(draftWarnings(fields, reading())).toEqual([]);
    expect(draftWarnings({ ...fields, title: "" }, reading())).toEqual(["No title was read. Enter the role's title."]);
    expect(draftWarnings({ ...fields, title: "Northstar Labs" }, reading())).toEqual(["The title is the company name. Enter the role's title."]);
    expect(draftWarnings(fields, reading({ requirements: 0, duties: 0 }))[0]).toMatch(/No requirements or duties/);
    expect(draftWarnings(fields, reading({ characters: 900, duties: 0 }))[0]).toMatch(/short/);
    expect(draftWarnings(fields, reading({ characters: 900 }))).toEqual([]);
    expect(draftWarnings({ ...fields, company: "" }, reading())).toEqual(["No company was read. Enter the employer's name."]);
  });

  it("is the one way in: the Agy chat and a paste on the window open it instead of queueing (U183)", async () => {
    const [chat, app] = await Promise.all(["src/renderer/TerminalPanel.tsx", "src/renderer/App.tsx"].map((path) => readFile(path, "utf8")));
    expect(chat).toMatch(/if \(onAddJob && \/\^https\?/);
    expect(chat).toMatch(/onAddJob\(\{ kind: "paste", text: pasteToSend\.content/);
    expect(app).toMatch(/if \(!FEATURES\.candidates\) \{ openAddJob\(/);
    expect(app).toContain("onAddJob={FEATURES.candidates ? null : openAddJob}");
  });
});

describe("the company from an About heading (#516)", () => {
  it("reads the employer from \"About <Name>\" when the posting uses the name, and skips About the role/team", async () => {
    const { aboutHeadingCompany, parseJobDescriptionMetadata } = await import("../electron/job-description");
    expect(aboutHeadingCompany(POSTING)).toBe("Northstar Labs");
    expect(parseJobDescriptionMetadata(POSTING).company).toBe("Northstar Labs");
    expect(aboutHeadingCompany("Support Analyst\n\nAbout the team\nThe team helps customers.\n\nAbout you\nYou like data.")).toBe(null);
    expect(aboutHeadingCompany("About Brightway\nA heading with no other mention.")).toBe(null);
  });
});

// Save job (UX audit, U207): a posting becomes a Saved job at once, without Agy, and the toast never promises a run.
describe("Save job without Agy", () => {
  it("makes the job folder with the posting and its reading, and lists it as Saved", async () => {
    const root = await mkdtemp(join(tmpdir(), "sensei-save-job-"));
    await stagePastedJobDescription(root, POSTING, "paste-save0001");
    await setStagedFacts(root, "paste-save0001", { title: "Solutions Engineer", company: "Northstar Labs", location: "Austin, TX" });
    const { jobId, alreadySaved } = await saveStagedJob(root, "paste-save0001");
    expect(alreadySaved).toBe(false);
    const posting = await readFile(join(root, "jobs", jobId, "original_jd.md"), "utf8");
    expect(posting).toContain("**Location:** Austin, TX");
    await expect(readFile(join(root, "jobs", jobId, ".sensei", "posting.json"), "utf8")).resolves.toContain("Solutions Engineer");
    const [job] = await listJobFolders(root);
    expect(job).toMatchObject({ id: jobId, company: "Northstar Labs", title: "Solutions Engineer" });
    expect(job.status ?? "saved").toBe("saved");
    // Saving the same posting again keeps the one job.
    expect(await saveStagedJob(root, "paste-save0001")).toEqual({ jobId, alreadySaved: true });
    expect(await listJobFolders(root)).toHaveLength(1);
  });

  it("drafts a waiting job from its folder, so an edit made while it waited is kept (#578)", async () => {
    const root = await mkdtemp(join(tmpdir(), "sensei-save-wait-"));
    await stagePastedJobDescription(root, POSTING, "paste-wait0001");
    await setStagedFacts(root, "paste-wait0001", { title: "Solutions Engineer", company: "Northstar Labs" });
    const { jobId } = await saveStagedJob(root, "paste-wait0001");
    const file = join(root, "jobs", jobId, "original_jd.md");
    await writeFile(file, `${await readFile(file, "utf8")}\nAdded by hand while waiting.\n`);
    const loaded = await loadStagedJobDescription(root, "paste-wait0001");
    expect(loaded.markdown).toContain("Added by hand while waiting.");
    expect(loaded.meta.suggestedJobId).toBe(jobId);
  });

  it("says a job is already in Jobs, by name, instead of saying it was saved", () => {
    const one = [{ jobId: "northstar-labs-solutions-engineer", label: "Northstar Labs, Solutions Engineer" }];
    expect(addedToast(0, 0, "saved", true, one)).toBe("Northstar Labs, Solutions Engineer is already in Jobs. Nothing was added.");
    expect(addedToast(0, 0, "saved", true, [...one, ...one])).toBe("These 2 jobs are already in Jobs. Nothing was added.");
    expect(addedToast(2, 0, "saved", true, one)).toBe("2 jobs saved to Jobs. Not sent to Agy. Northstar Labs, Solutions Engineer was already there.");
    expect(addedToast(1, 0, "saved", true, [...one, ...one])).toBe("Job saved to Jobs. Not sent to Agy. 2 were already there.");
  });

  it("says where the job went and never says Agy starts while the queue is paused", () => {
    expect(addedToast(1, 0, "queued", true, [], true)).toBe("Job saved to Jobs. Agy starts once you sign in.");
    expect(addedToast(1, 0, "saved", false)).toBe("Job saved to Jobs. Not sent to Agy.");
    expect(addedToast(2, 0, "queued", false)).toBe("2 jobs saved to Jobs and waiting for Agy. The queue is paused; start it from Jobs.");
    expect(addedToast(1, 0, "queued", true)).toBe("Job saved to Jobs and waiting for Agy. Agy starts as soon as it is free.");
    expect(addedToast(1, 2, "queued", true)).toBe("Job saved to Jobs and waiting for Agy. 2 jobs ahead.");
  });
});

// Proposal 5 (U207): a job queued from Add job is saved at once, and obeys a paused queue (never sent as `manual`).
describe("Queue from Add job", () => {
  it("saves the job after queueing it, and queues it without the manual flag", () => {
    const panel = readFileSync("src/renderer/AddJobPanel.tsx", "utf8");
    expect(panel).toMatch(/if \(!save\) ahead = await onQueueJob\(\{[^}]*\}, false\);\n\s*const saved = await window\.sensei\.jobs\.saveStaged\(draft\.id\);/);
    expect(panel).toContain('"Save and draft with Agy"');
  });

  it("calls a waiting job Paused while the queue is paused", () => {
    expect(readFileSync("src/renderer/JobsHome.tsx", "utf8")).toContain('item.status === "queued" && !queue.autoRun && !item.manual ? "Paused"');
  });

  // The pause switch lived in the form, so a box left ticked while adding one job resumed the whole queue.
  it("never changes a paused queue: the form has no pause switch and only says the queue is paused", () => {
    const panel = readFileSync("src/renderer/AddJobPanel.tsx", "utf8");
    expect(panel).not.toMatch(/\.\.\.queue,\s*autoRun/);
    expect(panel).not.toContain("onSaveQueue");
    expect(panel).toContain("The queue is paused. Drafts start when you start the queue from Jobs.");
  });

  // The switch lived only in the Recruiter Edition's add form, so the regular app had no way to pause (U207).
  it("shows the queue's switch beside the queue in both editions, outside any form", () => {
    const home = readFileSync("src/renderer/JobsHome.tsx", "utf8");
    const box = home.slice(home.indexOf("function JobQueueBox"));
    const form = box.slice(box.indexOf("{open && <form"), box.indexOf("</form>}"));
    expect(form).not.toContain("autoRun");
    expect(box).toContain('{!queue.autoRun ? "Queue paused" : waitsForAgy ? "Queue waiting" : "Queue running"}');
    expect(box).toContain('{queue.autoRun ? "Pause the queue"');
  });

  it("sends nothing when a job joins a paused queue with other jobs waiting", () => {
    const now = new Date("2026-12-19T12:00:00Z");
    const waiting = [newQueueItem({ kind: "link", url: "https://example.com/northstar/1" }, now), newQueueItem({ kind: "link", url: "https://example.com/northstar/2" }, now)];
    const added = newQueueItem({ kind: "paste", label: "Northstar Labs" }, now, false);
    const result = advanceQueue({ autoRun: false, items: [...waiting, added] }, null, now.getTime());
    expect(result.send).toBeNull();
    expect(result.queue.autoRun).toBe(false);
  });
});

describe("a posting the user already has or applied to (#675)", () => {
  const url = "https://jobs.example.com/northstar/123";
  async function savedJob() {
    const root = await mkdtemp(join(tmpdir(), "known-before-"));
    await stagePastedJobDescription(root, POSTING, "paste-known1");
    await setStagedFacts(root, "paste-known1", { title: "Solutions Engineer", company: "Northstar Labs" });
    await saveStagedJob(root, "paste-known1");
    return (await listJobFolders(root))[0]!;
  }
  it("says it on the card, with the job's name and status, and follows the fields", async () => {
    const job = await savedJob();
    const incoming = { url: null, company: "Northstar Labs", title: "Solutions Engineer" };
    expect(knownBefore([job], [], incoming)).toMatch(/^You already have this role: Northstar Labs, Solutions Engineer \(saved/);
    expect(knownBefore([job], [], { ...incoming, title: "Account Manager" })).toBeNull();
    expect(knownBefore([job], [], { ...incoming, company: "" })).toBeNull();
    const applied = { ...job, tracker: { schemaVersion: 1, status: "applied", appliedAt: "2026-10-03", notes: "", tags: [], interviews: [], history: [], updatedAt: "2026-10-03T12:00:00.000Z" } } as typeof job;
    expect(knownBefore([applied], [], incoming)).toMatch(/^You applied to this role before: Northstar Labs, Solutions Engineer \(applied Oct 3/);
    // A copy saved later never hides the application, live or deleted.
    expect(knownBefore([job, applied], [], incoming)).toMatch(/^You applied to this role before/);
    expect(knownBefore([job], [rememberJob(applied)], incoming)).toMatch(/^You applied to this role before/);
    // A deleted job's application counts too, and another link to the same role is an earlier posting.
    expect(knownBefore([], [rememberJob(applied)], incoming)).toMatch(/^You applied to this role before/);
    expect(knownBefore([applied], [], { ...incoming, url })).toMatch(/^You applied to an earlier posting of this role before/);
  });
});
