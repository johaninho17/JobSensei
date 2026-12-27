import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { JobsHome } from "../src/renderer/JobsHome";
import { BOARD_COLUMNS, canMoveTo, cardFact } from "../src/renderer/jobs-list";
import { writeSession } from "../src/renderer/ui-state";
import { bulkMovedLine, movedLine, undoApplies, withoutMovesOf } from "../src/renderer/move-toasts";
import { jobFolderSummarySchema, jobTrackerSchema, type JobFolderSummary, type TrackerStatus } from "../src/shared/schemas";

// Fictional jobs only.
const NOW = new Date(2026, 11, 23, 12, 0, 0);
const job = (id: string, status: TrackerStatus | null, over: Partial<JobFolderSummary> = {}, tracker: Record<string, unknown> = {}): JobFolderSummary => jobFolderSummarySchema.parse({
  id, name: id, relativePath: `jobs/${id}`, title: `Role ${id}`, company: "Juniper Hotels", location: "Austin, TX", createdAt: "2026-12-01T12:00:00Z", modifiedAt: "2026-12-01T12:00:00Z", artifactCount: 1,
  tracker: status ? jobTrackerSchema.parse({ status, ...tracker }) : null, ...over,
});

function page(jobs: JobFolderSummary[], view: "list" | "board" = "board"): string {
  vi.stubGlobal("window", { localStorage: { getItem: (key: string) => key === "sensei-jobs-view" ? view : null, setItem: () => undefined, removeItem: () => undefined } });
  const nothing = () => undefined;
  return renderToStaticMarkup(createElement(JobsHome, { jobs, onQueueFound: async () => 0, onDraftJob: async () => undefined, queue: { schemaVersion: 1, autoRun: true, items: [] } as never, agyReady: true, onOpenAgy: nothing, onSaveQueue: nothing, onQueueJob: (async () => 0) as never, onAddJob: nothing, setup: null, onOpenJob: nothing, onOpenJobView: nothing, onOpenEvaluation: nothing, onMoveToTrash: nothing, onUpdateTracker: async () => undefined, onToast: nothing }));
}
afterEach(() => { vi.unstubAllGlobals(); });

describe("Where a card can be dropped (#586)", () => {
  it("lets any job move to Applied and later, and back only to the column it would really land in", () => {
    const saved = job("a", "saved"), drafted = job("b", "saved", { hasApplicationMaterials: true }), offer = job("c", "offer", { hasApplicationMaterials: true });
    for (const group of ["applied", "interviewing", "offer"] as const) expect(canMoveTo(saved, group)).toBe(true);
    // Nobody is rejected by, or withdraws from, a job never sent (lead decision 16): "Not for me" archives it.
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
  it("is the fit score before applying, in words", () => {
    expect(cardFact(job("a", "saved", { rating: 2.6 }), NOW)).toEqual({ rating: 2.6, gate: 3.2 });
    expect(cardFact(job("b", "saved", { rating: 2.6, hasApplicationMaterials: true }), NOW)).toEqual({ rating: 2.6, gate: 3.2 });
    expect(cardFact(job("c", "saved"), NOW)).toBeNull();
  });
  it("is the days since applying, then the round, then the days since the offer", () => {
    expect(cardFact(job("a", "applied", {}, { appliedAt: "2026-12-11" }), NOW)).toEqual({ text: "Dec 11", title: "Applied Dec 11" });
    expect(cardFact(job("b", "applied", {}, { appliedAt: "2026-12-22" }), NOW)).toMatchObject({ text: "Dec 22" });
    // A date a day ahead (saved in another time zone) never reads as "-1 days ago".
    expect(cardFact(job("c", "applied", {}, { appliedAt: "2026-12-24" }), NOW)).toMatchObject({ text: "Today" });
    expect(cardFact(job("d", "interviewing", { interviewRoundLabel: "Hiring manager" }), NOW)).toEqual(FEATURES.interviews ? { text: "Hiring manager" } : null);
    const at = (day: number, second = 0) => new Date(2026, 11, day, 9, 0, second).toISOString();
    expect(cardFact(job("e", "offer", {}, { appliedAt: "2026-12-01", history: [{ at: at(2), status: "applied" }, { at: at(21), status: "offer" }] }), NOW)).toEqual({ text: "Dec 21", title: "Offer Dec 21" });
    // Moved away by mistake and put back with Undo: the offer keeps its date.
    expect(cardFact(job("f", "offer", {}, { history: [{ at: at(13), status: "offer" }, { at: at(23), status: "rejected" }, { at: at(23, 4), status: "offer" }] }), NOW)).toMatchObject({ text: "Dec 13" });
    expect(cardFact(job("g", "applied"), NOW)).toBeNull();
    expect(cardFact(job("h", "rejected", { rating: 4 }), NOW)).toBeNull();
  });
});

describe("Board columns (#586, #578)", () => {
  it("shows the five open statuses, the closed ones only while a card is dragged, and never a zero", () => {
    expect(BOARD_COLUMNS).toEqual(["saved", "drafted", "applied", "interviewing", "offer"]);
    const html = page([job("a", "interviewing"), job("b", "applied"), job("c", "rejected")]);
    expect(html.match(/class="jobs-board-column[ "]/g)).toHaveLength(5);
    expect(html).not.toContain("Role c");
    expect(html).not.toMatch(/<h2[^>]*>[^<]*(<[^>]*>)*\s*0\s*</);
  });
  it("draws a card as title, company and one fact, with the star only on a favorite and two buttons", () => {
    const html = page([job("a", "saved", { rating: 4.4 })]);
    const card = html.slice(html.indexOf('<li class="job-card'), html.indexOf("</li>", html.indexOf('<li class="job-card')));
    expect(card).toContain('draggable="true"');
    // The number and its color, never the word on screen (U209, #790); the tooltip and a screen reader hear what it is.
    expect(card).toContain('<span class="fit-badge tabular is-high" role="img" aria-label="Fit 4.4 of 5, a strong match" title="Fit 4.4 of 5, a strong match">4.4</span>');
    expect(card.replace(/<[^>]+>/g, " ")).not.toMatch(/\bfit\b/i);
    const tones = [4, 3.5, 3.1].map((rating) => /fit-badge tabular is-(\w+)/.exec(page([job("a", "saved", { rating })]))?.[1]);
    expect(tones).toEqual(["high", "mid", "low"]);
    expect(card).not.toMatch(/Austin|Added|☆|★|Saved/);
    expect(card.match(/<button/g)).toHaveLength(2);
  });
});

describe("The list (U229)", () => {
  afterEach(() => { writeSession("jobs:held", null); writeSession("jobs:query", ""); });
  it("with no jobs, one line and one button, and nothing to search", () => {
    for (const view of ["list", "board"] as const) {
      const html = page([], view);
      expect(html).toContain("Add your first job");
      expect(html.match(/btn-primary/g)).toHaveLength(1);
      expect(html).not.toMatch(/Search jobs|Filters|segmented/);
    }
  });
  // Lead decision 17a: the PDFs mark a job applied, and taking that back stands in the row itself.
  it.runIf(FEATURES.pdfsMarkApplied)("a job marked applied today by its PDFs stands first under Applied with its undo in its row", () => {
    vi.useFakeTimers(); vi.setSystemTime(NOW);
    const at = NOW.toISOString();
    const marked = job("today", "applied", { hasApplicationMaterials: true, createdAt: "2026-11-01T12:00:00Z" }, { appliedAt: "2026-12-23", history: [{ at, status: "applied", via: "pdf" }] });
    const html = page([job("older", "applied", {}, { appliedAt: "2026-12-20", history: [{ at: "2026-12-20T09:00:00Z", status: "applied" }] }), marked], "list");
    vi.useRealTimers();
    const applied = html.slice(html.indexOf('aria-label="Applied"'));
    expect(applied.indexOf('data-row="today"')).toBeGreaterThan(0);
    expect(applied.indexOf('data-row="today"')).toBeLessThan(applied.indexOf('data-row="older"'));
    expect(applied.slice(applied.indexOf('data-row="today"'), applied.indexOf('data-row="older"'))).toContain("I didn&#x27;t send it</button>");
    expect(html).not.toContain('aria-label="Drafted"');
  });
  it("a row shows the fit before applying as the board does, and no pay at any stage (#791, #802)", () => {
    const pay = { createdAt: new Date().toISOString(), role: { pay: "$120,000 - $140,000 a year" } as JobFolderSummary["role"] };
    const row = (own: JobFolderSummary) => { const html = page([own], "list"); expect(html).toContain(`data-row="${own.id}"`); return html.slice(html.indexOf(`data-row="${own.id}"`)); };
    expect(row(job("new", null, { rating: 4.2, ...pay }))).not.toContain("fit-badge"); // U229: no scores in the list
    expect(row(job("sent", "applied", { rating: 4.2, ...pay }, { appliedAt: "2026-12-20" }))).not.toContain("fit-badge");
    for (const own of [job("new", null, pay), job("sent", "applied", pay, { appliedAt: "2026-12-20" })]) expect(row(own)).not.toMatch(/120|140/);
  });
  // U233: opening a job is what a click on it does, at every stage.
  it("a job's row opens its page and never unfolds", () => {
    const html = page([job("new", "saved"), job("draft", "saved", { hasApplicationMaterials: true, modifiedAt: new Date().toISOString() }), job("sent", "applied", {}, { appliedAt: "2026-12-20" })], "list");
    expect(html).toContain('data-row="draft"');
    expect(html).not.toMatch(/can-open|aria-expanded="(?:true|false)"[^>]*class="list-open"|class="list-open"[^>]*aria-expanded/);
  });
  it("each stage has its icon, name and color", () => {
    const html = page([job("draft", "saved", { hasApplicationMaterials: true, modifiedAt: new Date().toISOString() }), job("sent", "applied", {}, { appliedAt: "2026-12-20" })], "list");
    expect(html).toMatch(/stage-applied"[^>]*aria-label="Applied"[\s\S]*?<h2><svg class="stage-mark"/);
    expect(html).toMatch(/stage-ready"[^>]*aria-label="Drafted"[\s\S]*?<h2><svg class="stage-mark"/);
  });
  // Lead decision 17c: deciding on a match never opens another; the page only opens one when the person asks.
  it("no decision opens the next row", () => {
    const source = readFileSync("src/renderer/JobsHome.tsx", "utf8");
    for (const decided of ["archiveJob", "dismissMatches", "saveMatches", "draftMatches"]) {
      const at = source.search(new RegExp(`(?:function|const) ${decided}\\b`));
      expect(at, decided).toBeGreaterThan(0);
      expect(source.slice(at, source.indexOf("\n  }", at)), decided).not.toMatch(/openRow\(|setHeld\(/);
    }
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
    expect(home).not.toMatch(/onToast\([^\n]*onUpdateTracker\(/);
  });
});

describe("A long word on a card (#586)", () => {
  it("wraps inside the card: the card's one column cannot grow past the card", () => {
    const css = readFileSync("src/renderer/jobs.css", "utf8");
    expect(css).toMatch(/^\.job-card \{ display: grid; grid-template-columns: minmax\(0, 1fr\);/m);
    expect(css).toMatch(/^\.job-card p \{[^}]*overflow-wrap: break-word/m);
    expect(css).toMatch(/^\.job-card-fact-text \{[^}]*overflow-wrap: anywhere/m);
  });
});
