import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { NO_FACETS, facetChips, facetsActive, matchesFacets, placeOf, facetOptions } from "../src/shared/job-organize";
import type { JobFolderSummary } from "../src/shared/schemas";

const day = 86_400_000;
const now = Date.parse("2026-12-16T12:00:00Z");
const job = (over: Partial<JobFolderSummary>): JobFolderSummary => ({ id: "j", name: "Northstar Labs", title: "Support Analyst", company: "Northstar Labs", createdAt: new Date(now - 2 * day).toISOString(), rating: null, location: "Austin, TX", tracker: null, ...over } as unknown as JobFolderSummary);

describe("Jobs page views and filters (#518)", () => {
  it("filters by when a job was added and by its place", () => {
    const recent = job({}), old = job({ createdAt: new Date(now - 40 * day).toISOString(), location: "Remote (US)" });
    expect(matchesFacets(recent, { ...NO_FACETS, added: "7" }, now)).toBe(true);
    expect(matchesFacets(old, { ...NO_FACETS, added: "30" }, now)).toBe(false);
    expect(placeOf(recent)).toBe("Austin");
    expect(placeOf(old)).toBe("Remote");
    expect(placeOf(job({ location: null }))).toBe("Not stated");
    expect(matchesFacets(recent, { ...NO_FACETS, place: "austin" }, now)).toBe(true);
    expect(matchesFacets(old, { ...NO_FACETS, place: "Austin" }, now)).toBe(false);
    expect(facetOptions([recent, recent, old]).places[0]).toEqual({ name: "Austin", count: 2 });
  });

  it("shows each filter that is on as a chip that removes only itself", () => {
    const facets = { ...NO_FACETS, work: ["remote" as const, "hybrid" as const], added: "30" as const, place: "Austin" };
    const chips = facetChips(facets);
    expect(chips.map((chip) => chip.label)).toEqual(["Remote", "Hybrid", "Added in the last 30 days", "Austin"]);
    expect(facetsActive(facets)).toBe(4);
    expect(chips[0]!.without.work).toEqual(["hybrid"]);
    expect(chips[2]!.without).toEqual({ ...facets, added: "any" });
    expect(facetChips(NO_FACETS)).toEqual([]);
  });

  it("defaults to the list, offers a board by status, and drops \"Not prepared\"", async () => {
    const page = await readFile(join(process.cwd(), "src/renderer/JobsHome.tsx"), "utf8");
    expect(page).toContain('useUiState<JobsView>("sensei-jobs-view", "list"');
    expect(page).toMatch(/renderBoard[\s\S]*jobs-board-column[\s\S]*statusGroupLabel\(status\)/);
    expect(page).not.toContain("Not prepared");
    expect(page).not.toMatch(/columnheader"?[^>]*>Interview</);
    expect(page).toContain('className="filter-chips"');
    // The strip, Active and All show the counts, after search and filters; only a screen reader hears the number shown (#823).
    expect(page).not.toMatch(/live application|status=\{jobs\.length/);
    expect(page).toContain('<p className="sr-only" role="status">{plural(visibleJobs.length, "job")} shown</p>');
    expect(page).toMatch(/counted = useMemo\(\(\) => jobs\.filter\(\(job\) => matches\(job, filter\) && found\(job\)\)/);
  });

  it("keeps the place and the date in a row where the columns have no room (#823)", async () => {
    const css = await readFile(join(process.cwd(), "src/renderer/layout.css"), "utf8");
    const narrow = css.slice(css.indexOf(".job-row-place { display: none; }"));
    expect(narrow).toMatch(/max-width: 820px\) \{\n  \.job-col-wide \{ display: none; \}\n  \.job-row-place \{ display: block;/);
    expect(narrow).toContain(".job-row > .job-cell-date { grid-area: 2 / state;");
    // Stacked facts share one heading spot, so none stands over an empty one, and both still sort (#827).
    expect(narrow).toContain(".th-pair.is-main { grid-column: main; }");
    expect(narrow).toContain(".th-pair.is-state { grid-column: state; }");
  });

  it("lists Role and Company as their own columns, with no company initial standing in for the role (#551, U202)", async () => {
    const page = await readFile(join(process.cwd(), "src/renderer/JobsHome.tsx"), "utf8");
    expect(page).toMatch(/sortHead\("role", "Role"\)\}\{sortHead\("company", "Company"\)/);
    expect(page).toContain('className="job-row-role"');
    expect(page).toContain('className="job-row-company"><CompanyMark');
    expect(page).not.toContain("job-initial");
  });
});
