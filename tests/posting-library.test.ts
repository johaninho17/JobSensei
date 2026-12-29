// Recruiter plan R5: one posting for several candidates. Fictional candidates and postings only.
import { readFileSync } from "node:fs";
import { mkdtemp, readFile, rm, stat, writeFile, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { matchCandidate, yearlyPay } from "../src/shared/candidate-match";
import { pasteProblem } from "../src/shared/paste-limits";
import { readProposals } from "../electron/proposals";
import { EMPTY_CANDIDATE_TARGETS, type CandidateTargets } from "../src/shared/schemas";
import { addCandidate, candidatePath } from "../electron/candidates";
import { readJobQueue } from "../electron/job-queue";
import { listLibrary, nextQueuedCandidate, sendPosting, stageLibraryPaste, suggestCandidates } from "../electron/posting-library";

const temps: string[] = [];
afterEach(async () => { await Promise.all(temps.splice(0).map((dir) => rm(dir, { recursive: true, force: true }))); });
const exists = (path: string) => stat(path).then(() => true, () => false);
const targets = (value: Partial<CandidateTargets>): CandidateTargets => ({ ...EMPTY_CANDIDATE_TARGETS, ...value });

const posting = {
  title: "Senior Support Engineer", company: "Northstar Labs", location: "Denver, CO", url: "https://jobs.example.com/northstar/123",
  pay: { text: "$90,000–$110,000/year", min: 90_000, max: 110_000, currency: "USD", period: "year" as const, line: "" },
  workSetup: { mode: "hybrid" as const, daysInOffice: 3, text: "Hybrid" }, seniority: "senior" as const,
  workAuthorization: "We are unable to sponsor visas for this role.",
};

const read = (path: string) => readFileSync(path, "utf8");

describe("who a posting suits (matchCandidate)", () => {
  it("suggests a candidate whose targets fit, with a reason for each", () => {
    const match = matchCandidate(posting, targets({ roles: ["Support Engineer"], workModes: ["hybrid", "remote"], locations: ["Denver"], level: "senior", salaryFloor: 85_000 }));
    expect(match.suggested).toBe(true);
    expect(match.reasons.map((reason) => reason.text)).toEqual(['Title matches "Support Engineer"', "Hybrid fits", "In Denver", "Level fits (senior)", "Pays up to $110,000, above their $85,000 floor"]);
  });

  it("says why a candidate isn't suggested", () => {
    const match = matchCandidate(posting, targets({ roles: ["Account Executive"], workModes: ["remote"], salaryFloor: 130_000 }));
    expect(match.suggested).toBe(false);
    expect(match.reasons.filter((reason) => !reason.good).map((reason) => reason.text)).toEqual([
      "Not one of their roles (Account Executive)", "Hybrid; they want remote", "Pays up to $110,000; their floor is $130,000",
    ]);
  });

  it("rules out a candidate who needs sponsorship when the posting won't sponsor", () => {
    const match = matchCandidate(posting, targets({ roles: ["Support Engineer"], needsSponsorship: true }));
    expect(match).toMatchObject({ suggested: false, blocker: "Needs sponsorship; this posting won't sponsor" });
  });

  it("warns when the candidate already has the posting, by link or by company and title", () => {
    expect(matchCandidate(posting, targets({ roles: ["Support Engineer"] }), [{ jobId: "northstar-support", url: "https://jobs.example.com/northstar/123?src=x", company: null, title: null }]).duplicate).toBe("Already has this job (northstar-support)");
    expect(matchCandidate(posting, targets({}), [{ jobId: null, url: null, company: "Northstar Labs", title: "Senior Support Engineer" }]).duplicate).toBe("Already queued for this posting");
  });

  it("never suggests a candidate with no targets, and says how to add them", () => {
    const match = matchCandidate(posting, EMPTY_CANDIDATE_TARGETS);
    expect(match.suggested).toBe(false);
    expect(match.reasons.at(-1)?.text).toBe("No brief yet");
    // The latest job is told, never scored: a fitting one doesn't tick anyone.
    const known = matchCandidate(posting, EMPTY_CANDIDATE_TARGETS, [], null, "Support Engineer");
    expect(known).toMatchObject({ suggested: false, score: match.score });
    expect(known.reasons.at(-1)?.text).toBe("Latest job: Support Engineer. No brief yet.");
  });

  it("turns hourly and monthly pay into yearly pay", () => {
    expect(yearlyPay({ ...posting.pay, min: 40, max: 50, period: "hour" })).toEqual({ min: 83_200, max: 104_000 });
    expect(yearlyPay({ ...posting.pay, min: 8_000, max: null, period: "month" })).toEqual({ min: 96_000, max: null });
  });
});

const JD = `# Support Engineer\n\n**Company:** Northstar Labs  \n**Location:** Denver, CO\n\nNorthstar Labs is hiring a Support Engineer to help customers set up integrations and solve problems quickly.\n\n## Requirements\n- 3+ years in technical support\n- Experience with REST APIs\n- Clear written communication\n\n## What you'll do\n- Answer customer tickets about integrations and data imports, and follow each issue through to a fix.\n- Write short guides for common setup problems so customers can solve them on their own.\n- Work with engineers to reproduce bugs and explain their impact to customers in plain words.\n- Join onboarding calls for new accounts and help them connect their first data source.\n`;

async function recruiterRoot() {
  const root = await mkdtemp(join(tmpdir(), "sensei-library-"));
  temps.push(root);
  const alex = await addCandidate(root, "Alex Morgan", { suffix: "7k2f", seed: false });
  const jordan = await addCandidate(root, "Jordan Lee", { suffix: "q9w3", seed: false });
  const profile = (name: string, value: Partial<CandidateTargets>) => ({ schemaVersion: 1, identity: { fullName: name, artifactPrefix: name.replace(" ", "_") }, sources: { baseResumePath: null }, career: {}, preferences: { resume: {}, coverLetter: {}, targets: targets(value) }, truth: {}, updatedAt: "2026-11-10T00:00:00.000Z" });
  for (const [entry, value] of [[alex, { roles: ["Support Engineer"] }], [jordan, { roles: ["Account Executive"] }]] as const) {
    const folder = await candidatePath(root, entry.id);
    await mkdir(join(folder, "profile"), { recursive: true });
    await writeFile(join(folder, "profile", "candidate.json"), JSON.stringify(profile(entry.displayName, value)));
    await mkdir(join(folder, ".sensei", "app"), { recursive: true });
    await writeFile(join(folder, ".sensei", "app", "settings.json"), JSON.stringify({ baseResumePath: "resumes/base.md" }));
  }
  return { root, alex, jordan };
}

describe("posting library (recruiter plan R5)", () => {
  it("ranks candidates for a saved posting, best match first", async () => {
    const { root } = await recruiterRoot();
    await stageLibraryPaste(root, JD, "paste-abc123");
    const rows = await suggestCandidates(root, "paste-abc123");
    expect(rows.map((row) => [row.name, row.suggested])).toEqual([["Alex Morgan", true], ["Jordan Lee", false]]);
  });

  it.each([["oldest first", false], ["newest first", true]])("names the newest job of a candidate with no brief, on a resume listing the %s (#686)", async (_order, newestFirst) => {
    const { root, jordan } = await recruiterRoot();
    const folder = await candidatePath(root, jordan.id);
    const profilePath = join(folder, "profile", "candidate.json");
    const profile = JSON.parse(await readFile(profilePath, "utf8"));
    profile.preferences.targets = EMPTY_CANDIDATE_TARGETS;
    await writeFile(profilePath, JSON.stringify(profile));
    const jobs = ["Line Cook, Harbor Diner, 2012 - 2015\n\n- Ran the grill.\n", "Kitchen Manager, Elm Street Cafe, 2016 - 2023\n\n- Led a team of six.\n"];
    if (newestFirst) jobs.reverse();
    await mkdir(join(folder, "resumes"), { recursive: true });
    await writeFile(join(folder, "resumes", "base.md"), `# Jordan Lee\nBoise, ID | jordan@example.com\n\n## Experience\n\n${jobs.join("\n")}\n## Skills\n\nPrep, ordering\n\n## Education\n\nHigh School Diploma, 2011\n`);
    await stageLibraryPaste(root, JD, "paste-abc123");
    const row = (await suggestCandidates(root, "paste-abc123")).find((item) => item.id === jordan.id)!;
    expect(row.suggested).toBe(false);
    expect(row.reasons.map((reason) => reason.text)).toContain("Latest job: Kitchen Manager. No brief yet.");
  });

  it("copies the posting into each chosen candidate's own folder and queue; the open candidate's item goes back to the window", async () => {
    const { root, alex, jordan } = await recruiterRoot();
    await stageLibraryPaste(root, JD, "paste-abc123");
    const sent = await sendPosting(root, "paste-abc123", [alex.id, jordan.id], alex.id);
    expect(sent.queued).toEqual([jordan.id]);
    expect(sent.active?.label).toBe("Northstar Labs, Support Engineer");
    const alexFolder = await candidatePath(root, alex.id);
    const jordanFolder = await candidatePath(root, jordan.id);
    expect(await exists(join(alexFolder, ".sensei", "staged-jds", `${sent.active!.pasteId}.md`))).toBe(true);
    expect((await readJobQueue(alexFolder)).items).toEqual([]);
    const jordanQueue = await readJobQueue(jordanFolder);
    expect(jordanQueue.items).toHaveLength(1);
    // Each has the job at once, without Agy, and the draft goes into it (#673).
    for (const [folder, jobId] of [[alexFolder, sent.active!.jobId], [jordanFolder, jordanQueue.items[0]!.jobId]] as const) {
      expect(jobId).toBeTruthy();
      expect(await readFile(join(folder, "jobs", jobId!, "original_jd.md"), "utf8")).toContain("Support Engineer");
    }
    const { loadStagedJobDescription } = await import("../electron/jd-fetch");
    expect((await loadStagedJobDescription(jordanFolder, jordanQueue.items[0]!.id)).meta.suggestedJobId).toBe(jordanQueue.items[0]!.jobId);
    expect(await readFile(join(jordanFolder, ".sensei", "staged-jds", `${jordanQueue.items[0]!.id}.md`), "utf8")).toContain("Support Engineer");
  });

  it("warns about a duplicate once the posting is queued, and points the queue at the candidate with work waiting", async () => {
    const { root, alex, jordan } = await recruiterRoot();
    await stageLibraryPaste(root, JD, "paste-abc123");
    await sendPosting(root, "paste-abc123", [jordan.id], alex.id);
    expect((await suggestCandidates(root, "paste-abc123")).find((row) => row.id === jordan.id)?.duplicate).toMatch(/^Already has this job/);
    expect(await nextQueuedCandidate(root, alex.id)).toEqual({ id: jordan.id, name: "Jordan Lee", waiting: 1 });
    expect(await nextQueuedCandidate(root, jordan.id)).toBeNull();
  });

  it("a different job at the same company with the same title gets its own folder (#673)", async () => {
    const { root, alex, jordan } = await recruiterRoot();
    const folder = await candidatePath(root, jordan.id);
    await mkdir(join(folder, "jobs", "northstar-labs-support-engineer", ".sensei"), { recursive: true });
    const other = "# Support Engineer\n\n**Company:** Northstar Labs\n\n## Duties\n- Night shift hardware repairs in the Boise warehouse, lifting and soldering boards.\n";
    await writeFile(join(folder, "jobs", "northstar-labs-support-engineer", "original_jd.md"), other);
    await stageLibraryPaste(root, JD, "paste-abc123");
    await sendPosting(root, "paste-abc123", [jordan.id], alex.id);
    const jobId = (await readJobQueue(folder)).items[0]!.jobId!;
    expect(jobId).not.toBe("northstar-labs-support-engineer");
    expect(await readFile(join(folder, "jobs", "northstar-labs-support-engineer", "original_jd.md"), "utf8")).toBe(other);
  });

  it("flags a candidate with no base resume instead of queuing a run that would fail", async () => {
    const { root, jordan } = await recruiterRoot();
    await rm(join(await candidatePath(root, jordan.id), ".sensei", "app", "settings.json"));
    await stageLibraryPaste(root, JD, "paste-abc123");
    expect((await suggestCandidates(root, "paste-abc123")).find((row) => row.id === jordan.id)).toMatchObject({ suggested: false, blocker: "No base resume yet (open them, then Base resume)" });
  });

  it("the same posting can't wait for one candidate's answer twice (#751)", async () => {
    const { root, alex, jordan } = await recruiterRoot();
    const profile = join(await candidatePath(root, jordan.id), "profile", "candidate.json");
    const saved = JSON.parse(await readFile(profile, "utf8")) as { preferences: { targets: CandidateTargets } };
    saved.preferences.targets = { ...saved.preferences.targets, approval: true };
    await writeFile(profile, JSON.stringify(saved));
    const pasted = `Warehouse work at the north depot.\n\n${"You will load pallets, count stock and keep the loading bay clear for the next truck. ".repeat(4)}`;
    await stageLibraryPaste(root, pasted, "paste-abc123");
    await sendPosting(root, "paste-abc123", [jordan.id], alex.id);
    await stageLibraryPaste(root, pasted, "paste-def456");
    expect((await suggestCandidates(root, "paste-def456")).find((row) => row.id === jordan.id)).toMatchObject({ waiting: true, suggested: false, duplicate: "Waiting for their answer on this posting" });
    expect((await sendPosting(root, "paste-def456", [jordan.id], alex.id)).proposed).toEqual([jordan.id]);
    const folder = await candidatePath(root, jordan.id);
    expect(await readProposals(folder)).toHaveLength(1);
    await stageLibraryPaste(root, pasted.replace("north depot", "south depot"), "paste-ghi789");
    expect((await suggestCandidates(root, "paste-ghi789")).find((row) => row.id === jordan.id)?.waiting).toBeFalsy();
    await sendPosting(root, "paste-ghi789", [jordan.id], alex.id);
    expect(await readProposals(folder)).toHaveLength(2);
    expect(read("src/renderer/Candidates.tsx")).toContain("disabled={row.waiting}");
  });

  it("a too short description is told it is too short, not asked for links (#751)", () => {
    expect(pasteProblem("Warehouse associate, nights. Apply at the desk.")).toBe("That paste is too short to be a job description.");
    expect(pasteProblem("https://jobs.example.test/1 and more")).toBe("Paste job links (one per line) or a whole job description.");
    for (const file of ["Postings", "AddJobPanel"]) expect(read(`src/renderer/${file}.tsx`)).toContain("pasteProblem(value)");
  });

  it("refuses posting IDs that could leave the library", async () => {
    const { root } = await recruiterRoot();
    await expect(suggestCandidates(root, "../../etc")).rejects.toThrow("not a valid posting ID");
  });
});

describe("pipeline across candidates (recruiter plan R5)", () => {
  it("lists every candidate's jobs, changes several statuses at once, and exports with the candidate first", async () => {
    const { listPipeline, setPipelineStatus } = await import("../electron/pipeline");
    const { pipelineToCsv } = await import("../src/shared/jobs-csv");
    const { root, alex, jordan } = await recruiterRoot();
    for (const [entry, jobId] of [[alex, "northstar-support"], [jordan, "juniper-sales"]] as const) {
      const jobPath = join(await candidatePath(root, entry.id), "jobs", jobId);
      await mkdir(jobPath, { recursive: true });
      await writeFile(join(jobPath, "original_jd.md"), JD);
    }
    const rows = await listPipeline(root);
    expect(rows.map((row) => [row.candidateName, row.id]).sort()).toEqual([["Alex Morgan", "northstar-support"], ["Jordan Lee", "juniper-sales"]]);
    const done = await setPipelineStatus(root, rows.map((row) => ({ candidateId: row.candidateId, jobId: row.id })), "applied");
    expect(done.map((entry) => entry.previous)).toEqual(["saved", "saved"]);
    const after = await listPipeline(root);
    expect(after.every((row) => row.tracker?.status === "applied")).toBe(true);
    const csv = pipelineToCsv(after);
    expect(csv.split("\r\n")[0]).toBe("﻿Candidate,Company,Title,Status,Applied,Score,Interview,Location,Added,Notes,Job ID,Sent via,Resume version sent");
    expect(csv).toContain("Jordan Lee,");
    await expect(setPipelineStatus(root, [{ candidateId: alex.id, jobId: "northstar-support" }], "hired")).rejects.toThrow();
  });
});

describe("candidate approval, weekly report, insight (recruiter plan R8 P5)", () => {
  it("proposes a job to a candidate who approves first, then queues it on approval or drops it on decline", async () => {
    const { readProposals, approveProposal, declineProposal } = await import("../electron/proposals");
    const { root, alex, jordan } = await recruiterRoot();
    // Jordan approves jobs first.
    const jordanFolder = await candidatePath(root, jordan.id);
    const profilePath = join(jordanFolder, "profile", "candidate.json");
    const profile = JSON.parse(await readFile(profilePath, "utf8"));
    profile.preferences.targets.approval = true;
    await writeFile(profilePath, JSON.stringify(profile));
    await stageLibraryPaste(root, JD, "paste-abc123");
    const sent = await sendPosting(root, "paste-abc123", [jordan.id], alex.id);
    expect(sent).toMatchObject({ queued: [], proposed: [jordan.id] });
    const [proposal] = await readProposals(jordanFolder);
    expect(proposal).toMatchObject({ company: "Northstar Labs", title: "Support Engineer" });
    expect((await readJobQueue(jordanFolder)).items).toEqual([]);
    expect((await suggestCandidates(root, "paste-abc123")).find((row) => row.id === jordan.id)?.duplicate).toBe("Waiting for their answer on this posting");
    // Postings says "to approve" only while the answer is out (#688).
    const givenTo = async (company: string) => (await listLibrary(root)).find((entry) => entry.company === company)?.sentTo.map((send) => send.kind);
    expect(await givenTo("Northstar Labs")).toEqual(["proposed"]);
    await approveProposal(jordanFolder, proposal!.id);
    expect(await givenTo("Northstar Labs")).toEqual(["queued"]);
    const queue = await readJobQueue(jordanFolder);
    expect(queue.items.map((item) => [item.id, item.label])).toEqual([[proposal!.id, "Northstar Labs, Support Engineer"]]);
    expect(await exists(join(jordanFolder, ".sensei", "staged-jds", `${proposal!.id}.md`))).toBe(true);
    expect(await readProposals(jordanFolder)).toEqual([]);
    await stageLibraryPaste(root, JD.replace("Northstar Labs", "Juniper Analytics"), "paste-def456");
    await sendPosting(root, "paste-def456", [jordan.id], alex.id);
    const [second] = await readProposals(jordanFolder);
    await declineProposal(jordanFolder, second!.id);
    expect(await readProposals(jordanFolder)).toEqual([]);
    expect(await exists(join(jordanFolder, ".sensei", "proposals", `${second!.id}.md`))).toBe(false);
    expect(await givenTo("Juniper Analytics")).toEqual(["declined"]);
    // Pasted and given again: the newer copy's answer is out, whatever the older copy says.
    await stageLibraryPaste(root, JD.replace("Northstar Labs", "Juniper Analytics"), "paste-ghi789");
    await sendPosting(root, "paste-ghi789", [jordan.id], alex.id, new Date(Date.now() + 60_000));
    expect((await givenTo("Juniper Analytics"))?.at(-1)).toBe("proposed");
  });

  it("counts applications this week, replies, and interviews, and writes the report and shortlist as plain text", async () => {
    const { candidateInsight, reportRows, reportText, shortlistText } = await import("../src/shared/recruiter-insight");
    const { setPdfsMarkApplied } = await import("../src/shared/tracker");
    setPdfsMarkApplied(false); // the Recruiter Edition: only Mark applied counts
    const job = (status: string | null, appliedAt: string | null, company = "Northstar Labs") => ({ tracker: status ? { status, appliedAt, notes: "", history: [] } : null, hasApplicationMaterials: true, interviewRoundLabel: null, createdAt: "2026-11-01T10:00:00.000Z", company, name: company.toLowerCase(), title: "Support Engineer", rating: 3.6, statusText: status === "interviewing" ? "Interviewing" : "Applied" }) as never;
    const now = new Date(2026, 10, 11, 12);
    const jobs = [job("applied", "2026-11-10"), job("interviewing", "2026-11-03"), job("rejected", "2026-10-20"), job(null, null)];
    expect(candidateInsight(jobs, now)).toEqual({ applied: 3, appliedThisWeek: 1, responses: 2, interviews: 1, offers: 0, responseRate: 2 / 3 });
    const rows = reportRows(jobs, "2026-11-01", "2026-11-11");
    expect(rows.map((row) => row.date)).toEqual(["2026-11-10", "2026-11-03"]);
    const text = reportText("Alex Morgan", "2026-11-01", "2026-11-11", rows, 5);
    expect(text).toContain("Hi Alex,");
    expect(text).toContain("from 2026-11-01 to 2026-11-11: 2 (weekly goal: 5)");
    expect(text).toContain("now interviewing");
    expect(shortlistText("Alex Morgan", [{ id: "paste-x1y2", company: "Juniper Analytics", title: "Analyst", url: "https://example.com/j", reasons: ["Title matches"], proposedAt: "" }])).toContain("1. Juniper Analytics: Analyst (Title matches)\n   https://example.com/j");
    setPdfsMarkApplied(true);
  });
});

describe("approving a proposal with a very long title", () => {
  it("queues it with a clipped label and only then removes the proposal", async () => {
    const { approveProposal, readProposals } = await import("../electron/proposals");
    const { root, jordan } = await recruiterRoot();
    const folder = await candidatePath(root, jordan.id);
    await mkdir(join(folder, ".sensei", "proposals"), { recursive: true });
    await writeFile(join(folder, ".sensei", "proposals", "paste-long0001.md"), JD);
    await writeFile(join(folder, ".sensei", "proposals.json"), JSON.stringify([{ id: "paste-long0001", company: "Northstar Labs", title: "Support Engineer ".repeat(30), url: null, reasons: [], proposedAt: "2026-11-11T00:00:00.000Z" }]));
    await approveProposal(folder, "paste-long0001");
    const queue = await readJobQueue(folder);
    expect(queue.items[0]?.label?.length).toBeLessThanOrEqual(200);
    expect(await readProposals(folder)).toEqual([]);
  });
});

describe("Postings page list (plan Q4, 2026-11-11)", () => {
  it("records who each posting went to and shows a posting added twice once", async () => {
    const { mkdtemp, mkdir, writeFile } = await import("node:fs/promises");
    const { tmpdir } = await import("node:os");
    const { join } = await import("node:path");
    const { ensureRecruiterRoot, addCandidate } = await import("../electron/candidates");
    const { libraryPath, listLibrary, sendPosting } = await import("../electron/posting-library");
    const root = await mkdtemp(join(tmpdir(), "postings-"));
    await ensureRecruiterRoot(root);
    const alex = await addCandidate(root, "Alex Morgan", { suffix: "7k2f" });
    const dir = join(libraryPath(root), ".sensei", "staged-jds");
    await mkdir(dir, { recursive: true });
    for (const id of ["paste-aaaa1", "paste-bbbb2"]) {
      await writeFile(join(dir, `${id}.md`), "# Account Executive\n\nNorthstar Labs");
      await writeFile(join(dir, `${id}.json`), JSON.stringify({ title: "Account Executive", company: "Northstar Labs", location: null, url: "https://jobs.example.com/ae" }));
    }
    await sendPosting(root, "paste-aaaa1", [alex.id], null);
    const list = await listLibrary(root);
    expect(list).toHaveLength(1);
    expect(list[0]!.sentTo.map((send) => [send.name, send.kind])).toEqual([["Alex Morgan", "queued"]]);
  });
});
