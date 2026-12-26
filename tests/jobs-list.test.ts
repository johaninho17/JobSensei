import { describe, expect, it } from "vitest";
import { canMoveTo, cardFact, entrySentence, groupHead, groupOf, headStep, inOnly, listGroups, matchAsk, matchFlag, nextWaiting, payWords, placeOfRow, placeWords, postingAsk, rowFact, searchEntries, stateWords, type GroupId, type ListedGroup } from "../src/renderer/jobs-list";
import { inboxItemSchema, type InboxItem } from "../src/shared/job-search";
import { jobFolderSummarySchema, jobTrackerSchema, roleFactsSchema, type JobFolderSummary, type TrackerStatus } from "../src/shared/schemas";
import { liveApplicationCount } from "../src/shared/tracker";
import type { InterviewStep } from "../src/shared/interview-progress";

// Fictional jobs only.
const NOW = new Date(2026, 11, 23, 12, 0, 0);
const at = (day: number, hour = 9) => new Date(2026, 11, day, hour).toISOString();
const job = (id: string, status: TrackerStatus | null, over: Partial<JobFolderSummary> = {}, tracker: Record<string, unknown> = {}): JobFolderSummary => jobFolderSummarySchema.parse({
  id, name: id, relativePath: `jobs/${id}`, title: `Role ${id}`, company: `Company ${id}`, location: "Austin, TX", createdAt: at(20), modifiedAt: at(20), artifactCount: 1,
  tracker: status ? jobTrackerSchema.parse({ status, ...tracker }) : null, ...over,
});
const drafted = (id: string, over: Partial<JobFolderSummary> = {}) => job(id, null, { hasApplicationMaterials: true, ...over });
const role = (over: Record<string, unknown>) => ({ role: roleFactsSchema.parse(over) });
const match = (id: string, over: Partial<InboxItem> = {}) => inboxItemSchema.parse({ id: `find-item-${id}`, url: "https://jobs.example/1", title: "Engineer", company: `Match ${id}`, location: "Remote (US)", board: null, postedAt: null, foundAt: at(22), runId: "r", status: "new", pay: null, workSetup: null, level: null, fit: { score: 3, why: "", covered: 1, total: 2, gaps: [], blockers: [], flags: [] }, ...over });
const ids = (groups: ListedGroup[], id: GroupId) => groups.find((group) => group.id === id)!.entries.map((entry) => entry.id);
const posting = (state: "missing" | "complete") => ({ health: { posting: state, evaluation: "missing", documents: "missing", tracking: "missing", notes: [] } }) as never as Partial<JobFolderSummary>;
const appliedNow = (id: string) => job(id, "applied", { hasApplicationMaterials: true, hasPdfs: true }, { appliedAt: "2026-12-23", history: [{ at: NOW.toISOString(), status: "applied" }] });

describe("The group of a job", () => {
  it("puts every job in exactly one, and the count of applications stays the tracker's", () => {
    const jobs = [drafted("a"), job("b", null), job("c", "interviewing"), job("d", "offer"), job("e", "applied"), job("f", "saved"), job("g", "rejected"), job("h", "withdrawn"), job("i", "applied", {}, { archivedAt: "2026-12-20" }), job("j", null, { createdAt: at(1) })];
    const groups = listGroups({ jobs, lines: {}, now: NOW });
    expect(groups.flatMap((group) => group.entries).length).toBe(jobs.length);
    expect(ids(groups, "need")).toEqual(["a"]);
    expect(ids(groups, "new")).toEqual(["b"]);
    expect(ids(groups, "interviews")).toEqual(["d", "c"]);
    expect(ids(groups, "saved").sort()).toEqual(["f", "j"]);
    expect(ids(groups, "archived").sort()).toEqual(["g", "h", "i"]);
    expect(liveApplicationCount(jobs)).toBe(ids(groups, "interviews").length + ids(groups, "applied").length);
  });
  it("asks for a posting only on a new job that has none", () => {
    expect(groupOf(job("a", null, posting("missing")), {}, NOW)).toBe("need");
    expect(groupOf(job("a", "saved", posting("missing")), {}, NOW)).toBe("saved");
    expect(stateWords(job("a", null, posting("missing")), {}, {}, NOW)).toBe("Add the posting");
  });
  it("leaves a job that waits for Agy to the queue, but never hides one already applied to", () => {
    const groups = listGroups({ jobs: [job("a", null), job("b", "applied")], lines: {}, waiting: new Set(["a", "b"]), now: NOW });
    expect(ids(groups, "new")).toEqual([]);
    expect(ids(groups, "applied")).toEqual(["b"]);
  });
  it("an offer stands with the interviews: the app has no way to answer it (17d)", () => {
    expect(groupOf(job("a", "offer"), {}, NOW)).toBe("interviews");
  });
});

describe("Marked applied today (17a)", () => {
  it("stands first under Applied for the rest of that day, not under Needs you, and not the day after", () => {
    const jobs = [job("old", "applied", {}, { appliedAt: "2026-12-23", history: [{ at: at(2), status: "applied" }] }), appliedNow("sent")];
    const groups = listGroups({ jobs, lines: { sent: 2 }, now: NOW });
    expect(ids(groups, "applied")).toEqual(["sent", "old"]);
    expect(ids(groups, "need")).toEqual([]);
    expect(stateWords(jobs[1]!, {}, {}, NOW)).toBe("Applied today");
    expect(stateWords(jobs[1]!, {}, {}, new Date(2026, 11, 24, 8))).toBe("Applied Dec 23");
  });
});

describe("Working through Needs you (17c)", () => {
  it("keeps the open row where it was after its line is decided, and after its PDFs are made", () => {
    const jobs = [drafted("a"), drafted("b"), drafted("c")];
    const lines = { a: 1, b: 1, c: 1 };
    const held = placeOfRow(listGroups({ jobs, lines, now: NOW }), "a");
    expect(ids(listGroups({ jobs, lines: { ...lines, a: 0 }, held, now: NOW }), "need")).toEqual(["a", "b", "c"]);
    const sent = [appliedNow("a"), jobs[1]!, jobs[2]!];
    expect(ids(listGroups({ jobs: sent, lines: { ...lines, a: 0 }, held, now: NOW }), "need")).toEqual(["a", "b", "c"]);
    // Once the person goes on, the row is where it belongs.
    expect(ids(listGroups({ jobs: sent, lines: { ...lines, a: 0 }, now: NOW }), "need")).toEqual(["b", "c"]);
  });
  it("goes on down the group, then from its top, then to the new jobs", () => {
    const jobs = [drafted("a"), drafted("b"), job("n", null)];
    const lines = { a: 1, b: 1 };
    const groups = listGroups({ jobs, matches: [match("m")], lines, now: NOW });
    expect(nextWaiting(groups, "a", lines, NOW)?.id).toBe("b");
    expect(nextWaiting(groups, "b", lines, NOW)?.id).toBe("a");
    expect(nextWaiting(listGroups({ jobs: [jobs[0]!, jobs[2]!], lines, now: NOW }), "a", lines, NOW)?.id).toBe("n");
    expect(nextWaiting(listGroups({ jobs: [jobs[0]!], lines, now: NOW }), "a", lines, NOW)).toBeNull();
  });
});

describe("What a new job asks for", () => {
  const all = { workAuthorization: "Active security clearance required.", tools: ["Orlando", "Rust", "Approach", "Ansible", "Python"], experience: "5+ years of backend work", pay: "$120,000 - $140,000 a year" };
  it("is the first of clearance, tools and years, in the posting's words", () => {
    expect(postingAsk(job("a", null, role(all)))).toBe("Active security clearance required");
    expect(postingAsk(job("a", null, role({ ...all, workAuthorization: "No security clearance is required." })))).toBe("Rust, Ansible");
    expect(postingAsk(job("a", null, role({ ...all, workAuthorization: null, tools: [] })))).toBe("5+ years of backend work");
    expect(postingAsk(job("a", null, role({ experience: "3–5 years" })))).toBe("3–5 years of experience");
  });
  it("never says and where the posting says or (#771)", () => {
    const own = job("a", null, role({ tools: ["TypeScript", "Node.js"] }));
    expect(postingAsk(own)).toBe("TypeScript, Node.js");
    expect(entrySentence({ kind: "job", id: "a", job: own }, {}, NOW)).toMatch(/It asks for TypeScript, Node\.js\.$/);
  });
  it("stays empty when the reading marks only words that may be no requirement", () => {
    expect(postingAsk(job("a", null, role({ tools: ["Orlando", "Approach", "Metrics", "YOE", "PhD"], pay: all.pay })))).toBeNull();
    expect(postingAsk(job("a", null, { location: null }))).toBeNull();
  });
  it("shows no fact, place or pay for a job without a posting (17f)", () => {
    const none = job("a", null, { ...posting("missing"), ...role(all) });
    expect([postingAsk(none), placeWords(none)]).toEqual([null, null]);
    expect([payWords("Competitive"), payWords(null)]).toEqual([null, null]);
    expect(payWords(all.pay)).toBe("$120k to $140k");
    expect(payWords("$45 - $60 an hour")).toMatch(/^\$45 to \$60.*(?:hour|hr)/);
  });
  it("keeps a clash with the search settings for the open match, and never says what the files lack", () => {
    const fit = { score: 3, why: "", covered: 1, total: 2, gaps: ["Rust", "Ansible"], blockers: ["Security clearance required"], flags: ["Work setup: onsite"] };
    expect(matchFlag(match("a", { fit }))).toBe("On-site, not a setup you search for");
    expect(matchAsk(match("a", { fit }))).toBe("Rust, Ansible");
    expect([matchFlag(match("a")), matchAsk(match("a"))]).toEqual([null, null]);
  });
});

describe("What is the same for a group is said once", () => {
  const entries = (jobs: JobFolderSummary[]) => jobs.map((own) => ({ kind: "job" as const, id: own.id, job: own }));
  it("the heading says to make the PDFs, and only another step stands on its row", () => {
    const jobs = [drafted("a"), drafted("b"), drafted("c")], lines = { a: 2 };
    const head = groupHead("need", entries(jobs), lines, NOW);
    expect(head).toEqual({ note: "Written. Make the PDFs, unless the row says something else.", label: "Added" });
    expect(jobs.map((own) => rowFact("need", own, head, lines, {}, NOW).text)).toEqual(["Check 2 lines", "Dec 20", "Dec 20"]);
    expect(groupHead("need", entries(jobs), {}, NOW).note).toBe("Written. Make the PDFs.");
    // One such job among others shares nothing: its row says the step.
    const one = groupHead("need", entries(jobs.slice(0, 2)), lines, NOW);
    expect(one).toEqual({});
    expect(rowFact("need", jobs[1]!, one, lines, {}, NOW).text).toBe("Make the PDFs");
  });
  it("a row under Applied has its day, and a row held after its decision says what it is now", () => {
    const sent = job("s", "applied", {}, { appliedAt: "2026-12-12" });
    expect(rowFact("applied", sent, {}, {}, {}, NOW).text).toBe("Dec 12");
    expect(rowFact("applied", appliedNow("t"), {}, {}, {}, NOW).text).toBe("Today");
    expect(rowFact("need", appliedNow("t"), {}, {}, {}, NOW)).toEqual({ text: "Applied today", quiet: true });
  });
});

describe("The sentence at the top", () => {
  const head = (jobs: JobFolderSummary[], lines = {}, rounds = {}, matches: InboxItem[] = []) => headStep(listGroups({ jobs, matches, lines, rounds, now: NOW }), lines, rounds, NOW);
  const step = (over: Partial<InterviewStep>) => ({ id: "r", label: "Recruiter screen", stage: "recruiter_screen", state: "now", date: null, round: { status: "prepared" }, ...over }) as InterviewStep;
  it("names an interview today or tomorrow before a line to check, then what waits, then a new job", () => {
    const jobs = [drafted("a"), job("i", "interviewing"), job("n", null, role({ tools: ["Rust"] }))];
    expect(head(jobs, { a: 1 }, { i: step({ date: "2026-12-24" }) })?.sentence).toBe("Practice for Company i: interview tomorrow.");
    expect(head(jobs, { a: 1 })).toMatchObject({ id: "a", act: "show", sentence: "Check 1 line before you apply to Company a." });
    expect(head(jobs)?.sentence).toBe("Finish your application to Company a.");
    expect(head([jobs[1]!, jobs[2]!], {}, { i: step({ date: "2026-12-20" }) })?.sentence).toBe("Write down how the Company i interview went.");
    expect(head([jobs[2]!])?.sentence).toBe("Decide on Company n. It asks for Rust.");
    expect(head([], {}, {}, [match("m")])?.sentence).toBe("Decide on Match m.");
  });
  it("is empty when nothing needs the person", () => {
    expect(head([job("a", "applied"), job("b", "saved"), job("c", "rejected"), job("d", "offer")])).toBeNull();
  });
  it("says an application whose PDFs are made waits to be sent", () => {
    const made = job("a", "saved", { hasApplicationMaterials: true, hasPdfs: true });
    expect(stateWords(made, {}, {}, NOW)).toBe("Not sent yet");
    expect(entrySentence({ kind: "job", id: "a", job: made }, {}, NOW)).toBe("Send your application to Company a.");
  });
});

describe("Finding", () => {
  it("matches every word in any order, a company that starts with them first, archived jobs and matches included", () => {
    const jobs = [job("x", "applied", { company: "Northwind", title: "Quill Analyst" }), job("y", "rejected", { company: "Quillstone" })];
    const entries = listGroups({ jobs, matches: [match("z", { company: "Bluequill" })], lines: {}, now: NOW }).flatMap((group) => group.entries);
    expect(searchEntries(entries, "quill").map((entry) => entry.id)).toEqual(["y", "find-item-z", "x"]);
    expect(searchEntries(entries, "analyst northwind").map((entry) => entry.id)).toEqual(["x"]);
    expect(searchEntries(entries, "nothing like it")).toEqual([]);
  });
  it("Went to an interview keeps rejected jobs (#234)", () => {
    expect(inOnly(job("a", "rejected", {}, { history: [{ at: at(2), status: "interviewing" }] }), "reached", new Set())).toBe(true);
    expect(inOnly(job("a", "rejected"), "reached", new Set())).toBe(false);
  });
});

describe("The board", () => {
  it("offers Rejected and Withdrawn only after applying", () => {
    expect(canMoveTo(job("a", "saved"), "rejected")).toBe(false);
    expect(canMoveTo(job("a", "applied"), "rejected")).toBe(true);
    expect(canMoveTo(job("a", "applied"), "saved")).toBe(true);
    expect(canMoveTo(drafted("a"), "saved")).toBe(false);
  });
  it("writes the fit before applying, and how long ago after", () => {
    expect(cardFact(job("a", "saved", { rating: 4.31 }), NOW)).toEqual({ text: "Fit 4.3 of 5" });
    expect(cardFact(job("a", "saved"), NOW)).toBeNull();
    expect(cardFact(job("a", "applied", { rating: 4 }, { appliedAt: "2026-12-11" }), NOW)).toEqual({ text: "12 days ago", title: "Applied 12 days ago" });
    const history = [{ at: new Date(2026, 11, 13, 9).toISOString(), status: "offer" }, { at: new Date(2026, 11, 23, 9).toISOString(), status: "rejected" }, { at: new Date(2026, 11, 23, 9, 0, 4).toISOString(), status: "offer" }];
    expect(cardFact(job("f", "offer", {}, { history }), NOW)).toMatchObject({ text: "10 days ago" });
  });
});
