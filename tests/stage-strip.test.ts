import { createElement, isValidElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { JOB_TABS, STAGE_TABS, inJobsTab } from "../src/renderer/JobsHome";
import { StageStrip } from "../src/renderer/StageStrip";
import type { JobFolderSummary } from "../src/shared/schemas";

// The strip above the jobs (#817): one count per stage, the rows its click shows.
const job = (id: string, status: string | null, over: { drafts?: boolean; archivedAt?: string } = {}) => ({ id, name: id, hasApplicationMaterials: over.drafts ?? false, interviewRoundLabel: null, createdAt: "2026-12-01T00:00:00Z", tracker: status ? { status, archivedAt: over.archivedAt ?? null, history: [], interviews: [] } : null }) as unknown as JobFolderSummary;
const jobs = [job("a", null), job("b", "saved", { drafts: true }), job("c", null, { drafts: true }), job("d", "applied"), job("e", "interviewing"), job("f", "offer"), job("g", "rejected"), job("h", "withdrawn"), job("i", "applied", { archivedAt: "2026-12-20" }), job("j", "saved", { archivedAt: "2026-12-20" })];
const count = (id: (typeof STAGE_TABS)[number]) => jobs.filter((item) => inJobsTab(item, id)).length;

describe("the stages above the jobs", () => {
  it("are Saved, Drafted, Applied, Interviewing, Offer, Archived, and every job is in exactly one", () => {
    expect(STAGE_TABS.map((id) => JOB_TABS.find((tab) => tab.id === id)!.label)).toEqual(["Saved", "Drafted", "Applied", "Interviewing", "Offer", "Archived"]);
    for (const item of jobs) expect(STAGE_TABS.filter((id) => inJobsTab(item, id)), item.id).toHaveLength(1);
    expect(STAGE_TABS.map(count)).toEqual([1, 2, 1, 1, 1, 4]);
    expect(jobs.filter((item) => inJobsTab(item, "active"))).toHaveLength(6);
  });
  it("mark the open one, show it on a click, and clear it on a second click", () => {
    const picked: Array<string | null> = [];
    const strip = (value: string) => StageStrip({ stages: [{ id: "saved", label: "Saved", stage: "saved", count: 4 }, { id: "applied", label: "Applied", stage: "applied", count: 81 }], value, onChange: (id) => picked.push(id) }) as ReactElement<{ children: ReactElement<{ onClick: () => void }>[] }>;
    const press = (value: string, at: number) => { const button = strip(value).props.children[at]!; expect(isValidElement(button)).toBe(true); button.props.onClick(); };
    press("active", 1); press("applied", 1); press("applied", 0);
    expect(picked).toEqual(["applied", null, "saved"]);
    const html = renderToStaticMarkup(createElement(() => strip("applied")));
    expect(html).toMatch(/aria-pressed="false"[^>]*><strong class="tabular">4<\/strong> <span>Saved/);
    expect(html).toMatch(/aria-pressed="true"[^>]*><strong class="tabular">81<\/strong> <span>Applied/);
  });
  it("count what search and filters leave, by the rule that lists the rows, for the table and the board", () => {
    const page = readFileSync("src/renderer/JobsHome.tsx", "utf8");
    expect(page).toContain("const inView = (job: JobFolderSummary) => inTab(job, tab) && found(job);");
    expect(page).toContain("const counted = useMemo(() => jobs.filter((job) => matches(job, filter) && found(job))");
    expect(page).toContain("const countOf = (id: JobsTab) => counted.filter((job) => inTab(job, id)).length;");
    expect(page).toContain('onChange={(id) => setStatusGroup(id ?? "active")}');
    expect(page).toContain("const columns = boardColumns(tab, list);");
  });
  it("a board card is named by its title and company", () => {
    expect(readFileSync("src/renderer/JobsHome.tsx", "utf8")).toContain("aria-label={`${title}, ${name}`}");
  });
});
