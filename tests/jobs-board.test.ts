import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { JobsHome, boardColumns, canMoveTo, findsJob, cardFact, emptyJobsLine, type JobsTab } from "../src/renderer/JobsHome";
import { bulkMovedLine, movedLine, undoApplies, withoutMovesOf } from "../src/renderer/move-toasts";
import { jobFolderSummarySchema, jobTrackerSchema, type JobFolderSummary, type TrackerStatus } from "../src/shared/schemas";

// Fictional jobs only.
const NOW = new Date(2026, 11, 23, 12, 0, 0);
const job = (id: string, status: TrackerStatus | null, over: Partial<JobFolderSummary> = {}, tracker: Record<string, unknown> = {}): JobFolderSummary => jobFolderSummarySchema.parse({
  id, name: id, relativePath: `jobs/${id}`, title: `Role ${id}`, company: "Juniper Hotels", location: "Austin, TX", createdAt: "2026-12-01T12:00:00Z", modifiedAt: "2026-12-01T12:00:00Z", artifactCount: 1,
  tracker: status ? jobTrackerSchema.parse({ status, ...tracker }) : null, ...over,
});

function page(jobs: JobFolderSummary[], statusGroup: JobsTab = "active", view: "list" | "board" = "board"): string {
  vi.stubGlobal("window", { localStorage: { getItem: (key: string) => key === "sensei-jobs-view" ? view : null, setItem: () => undefined, removeItem: () => undefined } });
  const nothing = () => undefined;
  return renderToStaticMarkup(createElement(JobsHome, { jobs, statusGroup, onStatusGroup: nothing, queue: { schemaVersion: 1, autoRun: true, items: [] } as never, agyReady: true, onOpenAgy: nothing, onSaveQueue: nothing, onQueueJob: (async () => 0) as never, onAddJob: nothing, setup: null, onOpenJob: nothing, onOpenJobView: nothing, onOpenEvaluation: nothing, onMoveToTrash: nothing, onUpdateTracker: async () => undefined, onToast: nothing }));
}
afterEach(() => { vi.unstubAllGlobals(); });

describe("Where a card can be dropped (#586)", () => {
  it("lets any job move to Applied and later, and back only to the column it would really land in", () => {
    const saved = job("a", "saved"), drafted = job("b", "saved", { hasApplicationMaterials: true }), offer = job("c", "offer", { hasApplicationMaterials: true });
    for (const group of ["applied", "interviewing", "offer"] as const) expect(canMoveTo(saved, group)).toBe(true);
    // Nobody is rejected by, or withdraws from, a job never sent: Archive puts that away.
    for (const group of ["rejected", "withdrawn"] as const) { expect(canMoveTo(saved, group)).toBe(false); expect(canMoveTo(offer, group)).toBe(true); }
    expect(canMoveTo(saved, "drafted")).toBe(false);
    expect(canMoveTo(drafted, "saved")).toBe(false);
    expect(canMoveTo(offer, "drafted")).toBe(true);
    expect(canMoveTo(offer, "saved")).toBe(false);
    expect(canMoveTo(job("d", "applied"), "saved")).toBe(true);
    // Its own column is not a move.
    expect(canMoveTo(drafted, "drafted")).toBe(false);
    expect(canMoveTo(offer, "offer")).toBe(false);
  });
});

describe("The one fact on a card (#586)", () => {
  it("is the fit score before applying, with a blocker named only on a saved job", () => {
    const blocked = { rating: 2.6, mustHaves: [{ requirement: "Licence", status: "blocker" as const }] };
    expect(cardFact(job("a", "saved", blocked), NOW)).toEqual({ kind: "fit", rating: 2.6, blocker: true });
    expect(cardFact(job("b", "saved", { ...blocked, hasApplicationMaterials: true }), NOW)).toEqual({ kind: "fit", rating: 2.6, blocker: false });
    expect(cardFact(job("c", "saved"), NOW)).toBeNull();
  });
  it("is the days since applying, then the round, then the days since the offer", () => {
    expect(cardFact(job("a", "applied", {}, { appliedAt: "2026-12-11" }), NOW)).toEqual({ kind: "text", text: "12 days ago", title: expect.stringMatching(/^Applied .*11/) });
    expect(cardFact(job("b", "applied", {}, { appliedAt: "2026-12-22" }), NOW)).toMatchObject({ text: "Yesterday" });
    // A date a day ahead (saved in another time zone) never reads as "-1 days ago".
    expect(cardFact(job("c", "applied", {}, { appliedAt: "2026-12-24" }), NOW)).toMatchObject({ text: "Today" });
    expect(cardFact(job("d", "interviewing", { interviewRoundLabel: "Hiring manager" }), NOW)).toEqual(FEATURES.interviews ? { kind: "text", text: "Hiring manager" } : null);
    const at = (day: number, second = 0) => new Date(2026, 11, day, 9, 0, second).toISOString();
    expect(cardFact(job("e", "offer", {}, { appliedAt: "2026-12-01", history: [{ at: at(2), status: "applied" }, { at: at(21), status: "offer" }] }), NOW)).toEqual({ kind: "text", text: "2 days ago", title: expect.stringMatching(/^Offer .*21/) });
    // Moved away by mistake and put back with Undo: the offer keeps its date.
    expect(cardFact(job("f", "offer", {}, { history: [{ at: at(13), status: "offer" }, { at: at(23), status: "rejected" }, { at: at(23, 4), status: "offer" }] }), NOW)).toMatchObject({ text: "10 days ago" });
    expect(cardFact(job("g", "applied"), NOW)).toBeNull();
    expect(cardFact(job("h", "rejected", { rating: 4 }), NOW)).toBeNull();
  });
});

describe("Board columns (#586, #578)", () => {
  it("shows five in Active, seven in All, and one status in a view of one status", () => {
    const jobs = [job("a", "interviewing")];
    expect(boardColumns("active", jobs)).toEqual(["saved", "drafted", "applied", "interviewing", "offer"]);
    expect(boardColumns("all", jobs)).toHaveLength(7);
    expect(boardColumns("interviewing", jobs)).toEqual(["interviewing"]);
    expect(boardColumns("ready", [])).toEqual(["drafted"]);
    expect(boardColumns("archived", [job("b", "rejected")])).toEqual(["rejected"]);
  });
  it("never shows a zero, and an Interviewing view names no other status as a column", () => {
    const jobs = [job("a", "interviewing"), job("b", "applied")];
    const one = page(jobs, "interviewing");
    expect(one.match(/data-group="[a-z]+"/g)).toEqual(['data-group="interviewing"']);
    const active = page(jobs);
    expect(active.match(/class="jobs-board-column[ "]/g)).toHaveLength(5);
    expect(active).not.toMatch(/<h2[^>]*>[^<]*(<[^>]*>)*\s*0\s*</);
  });
  it("draws a card as title, company and one fact, with the star only on a favorite and two buttons", () => {
    const html = page([job("a", "saved", { rating: 4.4 })]);
    const card = html.slice(html.indexOf('<li class="job-card'), html.indexOf("</li>", html.indexOf('<li class="job-card')));
    expect(card).toContain('draggable="true"');
    // The number and its color, never the word on screen (#790); the tooltip and a screen reader hear what it is.
    expect(card).toContain('aria-label="Fit 4.4 of 5, a strong match"');
    expect(card).toContain("fit-badge tabular is-high");
    expect(card.replace(/<[^>]+>/g, " ")).not.toMatch(/\bfit\b/i);
    const tones = [4, 3.5, 3.1].map((rating) => /fit-badge tabular is-(\w+)/.exec(page([job("a", "saved", { rating })]))?.[1]);
    expect(tones).toEqual(["high", "mid", "low"]);
    expect(card).not.toMatch(/Austin|Added|☆|★|Saved/);
    expect(card.match(/<button/g)).toHaveLength(2);
  });
});

describe("The empty Jobs page (#578)", () => {
  it("blames search and filters only when some are set and would bring jobs back", () => {
    expect(emptyJobsLine({ total: 0, inTab: 0, tabLabel: "Active", tab: "active" }).action).toBeNull();
    expect(emptyJobsLine({ total: 0, inTab: 0, tabLabel: "Active", tab: "active" }).text).toMatch(/^No jobs yet\. Add one/);
    expect(emptyJobsLine({ total: 3, inTab: 0, tabLabel: "Offer", tab: "offer" })).toEqual({ text: "No jobs in Offer.", action: "all" });
    expect(emptyJobsLine({ total: 3, inTab: 2, tabLabel: "Active", tab: "active" })).toEqual({ text: "No jobs match your search or filters.", action: "clear" });
  });
  for (const view of ["list", "board"] as const) it(`with no jobs, the ${view} shows the title, Add job and one line, and nothing to search`, () => {
    const html = page([], "active", view);
    expect(html).toContain("No jobs yet.");
    expect(html).toMatch(/Add jobs?<\/button>/);
    expect(html).not.toMatch(/Clear search|Search jobs|jobs shown|Display|view-switch/);
  });
});

describe("A click on a job (U233)", () => {
  it("opens the job, in the list and on the board, and never a preview beside them", () => {
    const source = readFileSync("src/renderer/JobsHome.tsx", "utf8");
    expect(source).not.toMatch(/PeekPanel|peekJob/);
    // While selecting, a click only selects, so a second one opens the row.
    expect(source.match(/onDoubleClick=\{[^}]*\}/g)).toEqual(["onDoubleClick={selecting ? () => onOpenJob(job.id) : undefined}"]);
    for (const view of ["list", "board"] as const) expect(page([job("a", "applied")], "active", view)).not.toContain("peek-panel");
  });
});

describe("The toast after a move (#586)", () => {
  it("names the column the card landed in, so a drafted job never reads as Saved", () => {
    expect(movedLine(job("a", "saved", { hasApplicationMaterials: true }))).toBe("Juniper Hotels: Drafted");
    expect(movedLine(job("b", "saved"))).toBe("Juniper Hotels: Saved");
    expect(movedLine(job("c", "applied", { hasApplicationMaterials: true }))).toBe("Juniper Hotels: Applied");
    expect(movedLine(job("d", "applied", { company: null, title: "Support Analyst" }))).toBe("Support Analyst: Applied");
  });
  it("says drafted for the drafted jobs of a move of several, and saved for the rest", () => {
    const drafted = (id: string) => job(id, "applied", { hasApplicationMaterials: true });
    expect(bulkMovedLine([drafted("a"), drafted("b")], "saved")).toBe("Marked 2 jobs as drafted");
    expect(bulkMovedLine([drafted("a"), job("b", "applied"), job("c", "offer")], "saved")).toBe("Marked 1 job as drafted and 2 as saved");
    expect(bulkMovedLine([drafted("a"), job("b", "saved")], "rejected")).toBe("Marked 2 jobs as rejected");
  });
  it("leaves one Undo for a job, the one of its last move, and keeps the other toasts", () => {
    const toasts = [{ id: 1, movedJobId: "a" }, { id: 2, movedJobId: "b" }, { id: 3 }];
    expect(withoutMovesOf(toasts, "a").map((toast) => toast.id)).toEqual([2, 3]);
    expect(withoutMovesOf(toasts, "z")).toBe(toasts);
  });
  it("takes back a move of several jobs only for the jobs still where it put them", () => {
    expect(undoApplies(job("a", "applied"), "applied")).toBe(true);
    expect(undoApplies(job("a", "offer"), "applied")).toBe(false);
    expect(undoApplies(undefined, "applied")).toBe(false);
    expect(undoApplies(job("a", "offer"), undefined)).toBe(true);
  });
  it("is wired to every status move and every Undo of several jobs", () => {
    const app = readFileSync("src/renderer/App.tsx", "utf8"), home = readFileSync("src/renderer/JobsHome.tsx", "utf8");
    expect(app).toContain("withoutMovesOf(current, jobId)");
    expect(app).toContain("showToast(`${movedLine({ ...job, tracker })}");
    expect(app).toMatch(/if \(!undoApplies\(now, options\.undoOf\)\) return;/);
    expect(app).toContain("{ quiet: true, undoOf: update.status && tracker.status }");
    expect(app).toContain("window.sensei.jobs.restoreTracker(jobId, job.tracker, tracker.updatedAt)");
    expect(home).toContain("onToast(bulkMovedLine(chosen, status)");
    expect(home).toContain("for (const undo of undos) await undo?.()");
    expect(home).toContain('{ undo: true, status: "applied" }, { quiet: true, undoOf: "rejected" }');
  });
});

describe("A long word on a card (#586)", () => {
  it("wraps inside the card: the card's one column cannot grow past the card", () => {
    const css = readFileSync("src/renderer/layout.css", "utf8");
    expect(css).toMatch(/^\.job-card \{ display: grid; grid-template-columns: minmax\(0, 1fr\);/m);
    expect(css).toMatch(/^\.job-card p \{[^}]*overflow-wrap: break-word/m);
    expect(css).toMatch(/^\.job-card-fact-text \{[^}]*overflow-wrap: anywhere/m);
  });
});

describe("What a job's row may say", () => {
  it("finds every word in any order", () => {
    const own = job("northwind-lead", "saved", { company: "Northwind", title: "Support Lead" });
    expect(findsJob(own, "lead northwind")).toBe(true);
    expect(findsJob(own, "north sup")).toBe(true);
    expect(findsJob(own, "northwind nurse")).toBe(false);
  });
  it("names no place for a job without a posting, unless the person typed it", () => {
    const own = job("a", "saved", { location: "Lisbon" });
    const missing = { ...own, health: { posting: "missing" } as JobFolderSummary["health"] };
    const place = (own: JobFolderSummary) => /job-row-muted job-col-wide">([^<]*)/.exec(page([own], "active", "list"))?.[1];
    expect(place(missing)).toBe("Not stated");
    expect(place({ ...missing, editedFields: ["location"] })).toBe("Lisbon");
    expect(place(own)).toBe("Lisbon");
    expect(readFileSync("src/renderer/JobWorkspace.tsx", "utf8")).toContain('(knownFact(job, "location") || knownFact(job, "workMode")) && locationLine(');
  });
});
