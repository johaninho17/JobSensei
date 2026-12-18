// Job Search without the watched list in Agy's prompt, Quiet watched companies, and a repeated Agy failure told once (#552).
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { DEFAULT_JOB_SEARCH_SETTINGS, QUIET_DAYS, quietCompanies, repeatsAgyFailure, type JobSearchSettings, type SearchRun } from "../src/shared/job-search";
import { readSearchSettings, runSearch, saveSearchSettings } from "../electron/job-search";

type Watched = JobSearchSettings["watched"][number];
const company = (slug: string, name: string, addedAt: string | null = null): Watched => ({ board: "ashby", slug, name, source: "search", addedAt });
const found = (url: string, companyName: string | null, foundAt: string) => ({ url, company: companyName, foundAt });
const now = new Date("2026-12-17T12:00:00Z");
const daysAgo = (days: number) => new Date(now.getTime() - days * 86_400_000).toISOString();

describe("quiet watched companies", () => {
  it("marks a company Quiet after 30 days without a match, by its board or its name", () => {
    const watched = [
      company("northstar", "Northstar Labs"),
      company("harbor", "Harbor"),
      company("quietco", "Quiet Co"),
      company("oldmatch", "Old Match"),
    ];
    const items = [
      found("https://jobs.ashbyhq.com/northstar/abc", "Northstar Labs", daysAgo(3)),
      // Found through a posting link that isn't its board: the name still counts.
      found("https://www.example.com/jobs/123", "harbor", daysAgo(10)),
      found("https://jobs.ashbyhq.com/oldmatch/xyz", "Old Match", daysAgo(QUIET_DAYS + 5)),
    ];
    expect(quietCompanies(watched, items, now).map((entry) => entry.slug)).toEqual(["quietco", "oldmatch"]);
  });

  it("never marks a company added in the last 30 days, and counts one with no added date as watched long enough", () => {
    const watched = [company("fresh", "Fresh", daysAgo(5)), company("month", "Month Old", daysAgo(QUIET_DAYS + 1)), company("legacy", "Legacy")];
    expect(quietCompanies(watched, [], now).map((entry) => entry.slug)).toEqual(["month", "legacy"]);
  });

  it("dates a company when it joins the watched list and keeps companies already there undated", async () => {
    const workspace = await mkdtemp(join(tmpdir(), "sensei-quiet-"));
    await saveSearchSettings(workspace, { ...DEFAULT_JOB_SEARCH_SETTINGS, watched: [{ board: "ashby", slug: "legacy", name: "Legacy", source: "jobs" }] }, now);
    // The first save had nothing before it: the company is new and dated.
    expect((await readSearchSettings(workspace, null)).watched[0]!.addedAt).toBe(now.toISOString());
    const legacyFile = { ...DEFAULT_JOB_SEARCH_SETTINGS, watched: [company("legacy", "Legacy")] };
    const { writeFile } = await import("node:fs/promises");
    await writeFile(join(workspace, ".sensei/job-search/settings.json"), JSON.stringify(legacyFile));
    const later = new Date("2026-12-20T12:00:00Z");
    const saved = await saveSearchSettings(workspace, { ...legacyFile, watched: [...legacyFile.watched, { board: "lever", slug: "newco", name: "New Co", source: "user", addedAt: null }] }, later);
    expect(saved.watched.map((entry) => [entry.slug, entry.addedAt])).toEqual([["legacy", null], ["newco", later.toISOString()]]);
  });
});

describe("Agy's search without the watched list", () => {
  it("leaves 'Watch companies Agy finds' off for new settings", () => {
    expect(DEFAULT_JOB_SEARCH_SETTINGS.watchFoundCompanies).toBe(false);
    expect(DEFAULT_JOB_SEARCH_SETTINGS.autoWatch).toBe(true);
  });

  it("sends Agy a prompt with no watched company in it, and drops a watched company Agy names", async () => {
    const workspace = await mkdtemp(join(tmpdir(), "sensei-quiet-"));
    const watched = Array.from({ length: 279 }, (_value, index) => company(`watched-co-${index}`, `Watched Co ${index}`));
    await saveSearchSettings(workspace, { ...DEFAULT_JOB_SEARCH_SETTINGS, titles: ["Solutions Engineer"], lightRating: false, watched });
    const prompts: string[] = [];
    const fetcher = (async () => new Response("[]", { status: 404 })) as unknown as typeof fetch;
    const { run } = await runSearch({
      workspace, profile: null, fetcher, existingKeys: new Set(), now: () => now,
      runner: async (prompt) => { prompts.push(prompt); return { response: JSON.stringify({ companies: [{ name: "Watched Co 7", jobsUrl: "https://jobs.ashbyhq.com/watched-co-7" }], jobs: [] }), conversationId: null }; },
    });
    expect(prompts).toHaveLength(1);
    expect(prompts[0]).not.toMatch(/Watched Co|watched-co/);
    expect(run.leftOut["already watched"]).toBe(1);
  });
});

describe("a repeated Agy failure", () => {
  const base: SearchRun = { id: "", startedAt: "", finishedAt: "", status: "done", found: 0, added: 0, leftOut: {}, leftOutItems: {}, autoQueued: 0, replaced: 0, companies: 0, rated: 0, source: "search", scheduled: false, agyFailed: false, agyOnly: false, error: null };
  const timeout = "Agy took too long to search. Try fewer companies per search or fewer titles.";
  const runs: SearchRun[] = [
    { ...base, id: "r1", startedAt: daysAgo(4), agyFailed: true, error: timeout },
    { ...base, id: "r2", startedAt: daysAgo(3), source: "watched" },
    { ...base, id: "r3", startedAt: daysAgo(2), agyFailed: true, error: timeout },
    { ...base, id: "r4", startedAt: daysAgo(1), status: "failed", agyFailed: true, error: timeout },
    { ...base, id: "r5", startedAt: daysAgo(0), agyFailed: true, error: "Agy's quota is used up for now. Try again later." },
  ];

  it("is told in full on the first run of a streak only (watched-only checks in between don't break it)", () => {
    expect(runs.map((run) => repeatsAgyFailure(run, runs))).toEqual([false, false, true, true, false]);
  });
});
