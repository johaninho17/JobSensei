import { describe, expect, it } from "vitest";
import { canMoveTo, cardFact, entrySentence, groupHead, groupOf, headStep, inOnly, listGroups, matchAsk, matchFacts, matchFlag, firstRows, nextMatch, placeOfRow, placeWords, postingAsk, rowFact, searchEntries, stateWords, type GroupId, type ListedGroup } from "../src/renderer/jobs-list";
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
    expect(ids(groups, "ready")).toEqual(["a"]);
    expect(ids(groups, "new")).toEqual(["b"]);
    expect(ids(groups, "interviews")).toEqual(["d", "c"]);
    expect(ids(groups, "saved").sort()).toEqual(["f", "j"]);
    expect(ids(groups, "archived").sort()).toEqual(["g", "h", "i"]);
    expect(liveApplicationCount(jobs)).toBe(ids(groups, "interviews").length + ids(groups, "applied").length);
  });
  it("asks for a posting only on a new job that has none", () => {
    expect(groupOf(job("a", null, posting("missing")), NOW)).toBe("new");
    expect(groupOf(job("a", "saved", posting("missing")), NOW)).toBe("saved");
    expect(stateWords(job("a", null, posting("missing")), {}, {}, NOW)).toBe("Add the posting");
  });
  it("leaves a job that waits for Agy to the queue, but never hides one already applied to", () => {
    const groups = listGroups({ jobs: [job("a", null), job("b", "applied")], lines: {}, waiting: new Set(["a", "b"]), now: NOW });
    expect(ids(groups, "new")).toEqual([]);
    expect(ids(groups, "applied")).toEqual(["b"]);
  });
  it("an offer stands with the interviews: the app has no way to answer it (17d)", () => {
    expect(groupOf(job("a", "offer"), NOW)).toBe("interviews");
  });
});

describe("Marked applied today (17a)", () => {
  it("stands first under Applied for the rest of that day, not among the drafts, and not the day after", () => {
    const jobs = [job("old", "applied", {}, { appliedAt: "2026-12-23", history: [{ at: at(2), status: "applied" }] }), appliedNow("sent")];
    const groups = listGroups({ jobs, lines: { sent: 2 }, now: NOW });
    expect(ids(groups, "applied")).toEqual(["sent", "old"]);
    expect(ids(groups, "ready")).toEqual([]);
    expect(stateWords(jobs[1]!, {}, {}, NOW)).toBe("Applied today");
    expect(stateWords(jobs[1]!, {}, {}, new Date(2026, 11, 24, 8))).toBe("Applied Dec 23");
  });
});

describe("What stands in sight (U233)", () => {
  const old = { createdAt: new Date(2026, 9, 20).toISOString(), modifiedAt: new Date(2026, 9, 21).toISOString() };
  it("goes from interviews to new to applied, and drafts come after them however many there are", () => {
    const groups = listGroups({ jobs: [drafted("d"), drafted("o", old), job("a", "applied"), job("n", null), job("i", "interviewing")], lines: {}, now: NOW });
    expect(groups.map((group) => group.id)).toEqual(["interviews", "new", "applied", "ready", "saved", "archived"]);
    expect(ids(groups, "ready")).toEqual(["d", "o"]);
  });
  it("shows recent drafts only: old ones are counted and one click away", () => {
    const rows = (jobs: JobFolderSummary[]) => firstRows("ready", listGroups({ jobs, lines: {}, now: NOW }).find((group) => group.id === "ready")!.entries, NOW);
    const olds = Array.from({ length: 60 }, (_, at) => drafted(`o${at}`, old));
    expect(rows(olds)).toBe(0);
    expect(rows([...olds, drafted("a")])).toBe(1);
    expect(rows([...olds, ...["a", "b", "c", "d", "e"].map((id) => drafted(id))])).toBe(3);
    // Saved long ago, written yesterday.
    expect(rows([drafted("late", { createdAt: old.createdAt })])).toBe(1);
  });
  it("puts the newest day first under New, whoever found the job, and keeps the best fit first within a day", () => {
    const day = (date: number) => new Date(2026, 11, date, 12).toISOString();
    const [older, first, second] = [match("older", { foundAt: day(18) }), match("first", { foundAt: day(22) }), match("second", { foundAt: day(22) })];
    const groups = listGroups({ jobs: [job("mine", null, { createdAt: day(20) })], matches: [older, first, second], lines: {}, now: NOW });
    expect(ids(groups, "new")).toEqual([first.id, second.id, "mine", older.id]);
  });
  it("puts a recent draft before an old one with a line to check", () => {
    expect(ids(listGroups({ jobs: [drafted("o", old), drafted("a")], lines: { o: 3 }, now: NOW }), "ready")).toEqual(["a", "o"]);
  });
  it("never names an old draft as what comes next", () => {
    const next = (jobs: JobFolderSummary[]) => headStep(listGroups({ jobs, lines: { o: 2 }, now: NOW }), { o: 2 }, {}, NOW);
    expect(next([drafted("o", old)])).toBeNull();
    expect(next([drafted("o", old), job("n", null)])).toMatchObject({ id: "n", act: "open" });
  });
});

describe("Going through the matches (17c)", () => {
  it("keeps the open match where it was after it is decided, until the person goes on", () => {
    const matches = [match("a"), match("b")];
    const held = placeOfRow(listGroups({ jobs: [], matches, lines: {}, now: NOW }), matches[0]!.id);
    const decided = [match("a", { status: "saved" }), matches[1]!];
    expect(ids(listGroups({ jobs: [], matches: decided, lines: {}, held, now: NOW }), "new")).toEqual(matches.map((item) => item.id));
    expect(ids(listGroups({ jobs: [], matches: decided, lines: {}, now: NOW }), "new")).toEqual([matches[1]!.id]);
  });
  it("goes on to the next match, then from the top, and never to a job, which opens its page", () => {
    const [a, b] = [match("a"), match("b")];
    const groups = listGroups({ jobs: [drafted("d"), job("n", null)], matches: [a, b], lines: {}, now: NOW });
    expect(nextMatch(groups, a.id)?.id).toBe(b.id);
    expect(nextMatch(groups, b.id)?.id).toBe(a.id);
    expect(nextMatch(listGroups({ jobs: [job("n", null)], matches: [a], lines: {}, now: NOW }), a.id)).toBeNull();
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
  it("stands after the day the job was added, so the newest is told apart", () => {
    const own = (over: Partial<JobFolderSummary>) => rowFact("new", job("a", null, over), {}, {}, {}, NOW).text;
    expect(own({ ...role({ tools: ["Rust"] }), createdAt: NOW.toISOString() })).toBe("Today · Rust");
    expect(own({})).toBe("Dec 20");
  });
  it("stays empty when the reading marks only words that may be no requirement", () => {
    expect(postingAsk(job("a", null, role({ tools: ["Orlando", "Approach", "Metrics", "YOE", "PhD"], pay: all.pay })))).toBeNull();
    expect(postingAsk(job("a", null, { location: null }))).toBeNull();
  });
  it("shows no fact, place or pay for a job without a posting (17f)", () => {
    const none = job("a", null, { ...posting("missing"), ...role(all) });
    expect([postingAsk(none), placeWords(none)]).toEqual([null, null]);
  });
  it("keeps a clash with the search settings for the open match, and never says what the files lack", () => {
    const fit = { score: 3, why: "", covered: 1, total: 2, gaps: ["Rust", "Ansible"], blockers: ["Security clearance required"], flags: ["Work setup: onsite"] };
    expect(matchFlag(match("a", { fit }))).toBe("On-site, not a setup you search for");
    expect(matchAsk(match("a", { fit }))).toBe("Rust, Ansible");
    expect([matchFlag(match("a")), matchAsk(match("a"))]).toEqual([null, null]);
  });
  it("an open match says each fact once, its pay with what is wrong with it (#791)", () => {
    const fit = { score: 3, why: "", covered: 1, total: 2, gaps: ["Rust", "Ansible"], blockers: [], flags: ["Pay below your floor ($90,000 - $100,000 a year)"] };
    expect(matchFacts(match("a", { fit, pay: "$90,000 - $100,000 a year", location: "Denver, CO", postedAt: null }))).toEqual(["Pays $90,000 – $100,000 a year, under your minimum", "Denver, CO", "Asks for Rust, Ansible"]);
    expect(matchFacts(match("a", { fit: { ...fit, flags: ["Work setup: onsite"], gaps: [] }, pay: "$120,000 a year", location: null, postedAt: null }))).toEqual(["On-site, not a setup you search for", "$120,000 a year"]);
  });
});

describe("What is the same for a group is said once", () => {
  const entries = (jobs: JobFolderSummary[]) => jobs.map((own) => ({ kind: "job" as const, id: own.id, job: own }));
  it("the heading says to make the PDFs, and only another step stands on its row", () => {
    const jobs = [drafted("a"), drafted("b"), drafted("c")], lines = { a: 2 };
    const head = groupHead("ready", entries(jobs), lines, NOW);
    expect(head).toEqual({ note: "Make the PDFs, unless the row says something else.", label: "Added" });
    expect(jobs.map((own) => rowFact("ready", own, head, lines, {}, NOW).text)).toEqual(["Check 2 lines", "Dec 20", "Dec 20"]);
    expect(groupHead("ready", entries(jobs), {}, NOW).note).toBe("Make the PDFs.");
    // One such job among others shares nothing: its row says the step.
    const one = groupHead("ready", entries(jobs.slice(0, 2)), lines, NOW);
    expect(one).toEqual({});
    expect(rowFact("ready", jobs[1]!, one, lines, {}, NOW).text).toBe("Make the PDFs");
  });
  it("a row under Applied has its day, and today is said in a word", () => {
    const sent = job("s", "applied", {}, { appliedAt: "2026-12-12" });
    expect(rowFact("applied", sent, {}, {}, {}, NOW)).toEqual({ text: "Dec 12", said: "Applied" });
    expect(rowFact("applied", appliedNow("t"), {}, {}, {}, NOW).text).toBe("Today");
    // The heading says once what the day is.
    expect(groupHead("applied", entries([sent]), {}, NOW)).toEqual({ label: "Day you applied" });
  });
  it("New names what its rows ask for only when one does (#791)", () => {
    expect(groupHead("new", entries([job("a", null)]), {}, NOW).label).toBe("Added");
    expect(groupHead("new", entries([job("a", null), job("b", null, { location: null, role: { tools: ["Rust"] } as JobFolderSummary["role"] })]), {}, NOW).label).toBe("Added, and what it asks for");
  });
  it("in one column New is shorter, so Applied comes into view (#791)", () => {
    expect([firstRows("new", [], NOW), firstRows("new", [], NOW, true), firstRows("applied", [], NOW, true)]).toEqual([5, 3, 5]);
  });
});

describe("The sentence at the top", () => {
  const head = (jobs: JobFolderSummary[], lines = {}, rounds = {}, matches: InboxItem[] = []) => headStep(listGroups({ jobs, matches, lines, rounds, now: NOW }), lines, rounds, NOW);
  const step = (over: Partial<InterviewStep>) => ({ id: "r", label: "Recruiter screen", stage: "recruiter_screen", state: "now", date: null, round: { status: "prepared" }, ...over }) as InterviewStep;
  it("names an interview today or tomorrow before a line to check, then what waits, then a new job", () => {
    const jobs = [drafted("a"), job("i", "interviewing"), job("n", null, role({ tools: ["Rust"] }))];
    expect(head(jobs, { a: 1 }, { i: step({ date: "2026-12-24" }) })?.sentence).toBe("Practice for Company i: interview tomorrow.");
    expect(head(jobs, { a: 1 })).toMatchObject({ id: "a", act: "open", sentence: "Check 1 line before you apply to Company a." });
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
    expect(cardFact(job("a", "saved", { rating: 4.31 }), NOW)).toEqual({ rating: 4.31, gate: 3.2 });
    expect(cardFact(job("a", "saved"), NOW)).toBeNull();
    expect(cardFact(job("a", "applied", { rating: 4 }, { appliedAt: "2026-12-11" }), NOW)).toEqual({ text: "Dec 11", title: "Applied Dec 11" });
    const history = [{ at: new Date(2026, 11, 13, 9).toISOString(), status: "offer" }, { at: new Date(2026, 11, 23, 9).toISOString(), status: "rejected" }, { at: new Date(2026, 11, 23, 9, 0, 4).toISOString(), status: "offer" }];
    expect(cardFact(job("f", "offer", {}, { history }), NOW)).toMatchObject({ text: "Dec 13" });
  });
});
