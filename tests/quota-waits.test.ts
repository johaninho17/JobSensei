import { mkdtemp, readFile, rm } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { whenQuota } from "../electron/agy-usage";
import { rateHeld, readSearchState, runSearch, saveSearchSettings } from "../electron/job-search";
import { createReviewQueue } from "../electron/review-queue";

const temps: string[] = [];
afterEach(async () => { await Promise.all(temps.splice(0).map((path) => rm(path, { recursive: true, force: true }))); });

describe("ratings and reviews wait while Agy's quota is spent (#750)", () => {
  it("runs once quota is back, and again when the quota ends in the middle", async () => {
    let spent = true;
    let runs = 0;
    const done = whenQuota(async () => spent, async () => { runs += 1; if (runs === 1) { spent = true; throw new Error("quota"); } return "read"; }, { waitMs: 5 });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(runs).toBe(0);
    spent = false;
    await vi.waitFor(() => expect(runs).toBe(1));
    spent = false;
    expect(await done).toBe("read");
    await expect(whenQuota(async () => false, async () => { throw new Error("broken"); })).rejects.toThrow("broken");
  });

  it("a recording stays queued, not failed, until there is quota", async () => {
    let spent = true;
    const reviewed: string[] = [];
    const queue = createReviewQueue({ draftRunning: async () => false, quotaSpent: async () => spent, review: async (path) => { if (!reviewed.length) { reviewed.push("try"); spent = true; throw new Error("quota"); } reviewed.push(path); }, failure: () => "failed", waitMs: 5 });
    queue.enqueue("debrief/a.md");
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect([reviewed, queue.state("debrief/a.md")]).toEqual([[], "queued"]);
    spent = false;
    await vi.waitFor(() => expect(reviewed).toEqual(["try"]));
    expect(queue.state("debrief/a.md")).toBe("queued");
    spent = false;
    await vi.waitFor(() => expect(reviewed).toEqual(["try", "debrief/a.md"]));
  });

  it("a search holds its ratings, and they are made when quota is back", async () => {
    const workspace = await mkdtemp(join(tmpdir(), "sensei-quota-"));
    temps.push(workspace);
    await saveSearchSettings(workspace, { minFit: 1 });
    const body = `<html><head><title>Northstar Labs - Solutions Engineer</title></head><body><main><h2>Requirements</h2><ul><li>Experience with SQL and customer support</li></ul>${"We build tools for warehouses. ".repeat(30)}</main></body></html>`;
    const fetcher = (async (url: string | URL) => String(url) === "https://jobs.lever.co/northstar/abc" ? new Response(body, { status: 200, headers: { "content-type": "text/html" } }) : new Response("", { status: 404 })) as typeof fetch;
    let spent = true;
    let calls = 0;
    const rater = async (prompt: string) => { calls += 1; return { response: JSON.stringify({ ratings: [{ id: /Job (find-[a-z0-9-]+):/.exec(prompt)![1], score: 4, why: "Fits.", gaps: [] }] }), conversationId: null }; };
    const quotaSpent = async () => spent;
    const { run } = await runSearch({ workspace, profile: null, fetcher, existingKeys: new Set(), rater, quotaSpent, runner: async () => ({ response: JSON.stringify({ jobs: [{ url: "https://jobs.lever.co/northstar/abc" }] }), conversationId: null }) });
    expect([calls, run.rated, run.error]).toEqual([0, 0, null]);
    expect((await readSearchState(workspace)).ratingsWaiting).toHaveLength(1);
    const later = { workspace, profile: null, rater, quotaSpent };
    expect(await rateHeld(later)).toBe(0);
    expect(calls).toBe(0);
    spent = false;
    expect(await rateHeld(later)).toBe(1);
    const state = await readSearchState(workspace);
    expect(state.ratingsWaiting).toEqual([]);
    expect(state.items[0]!.agyFit?.score).toBe(4);
  });

  it("every background rating and review asks first", () => {
    const has = (file: string, text: string) => expect(readFileSync(`electron/${file}.ts`, "utf8"), file).toContain(text);
    has("search-ipc", "rateHeld(");
    has("search-ipc", "quotaSpent");
    has("scheduled-search", "quotaSpent");
    has("content-ipc", "quotaSpent");
    has("mock-interview-ipc", "whenQuota(");
  });

  it("Rate with Agy says it waits when it does", () => {
    expect(readFileSync("electron/search-ipc.ts", "utf8")).toMatch(/holdRatings\(workspace, chosen\); return \{ waits: true \}/);
    expect(readFileSync("src/renderer/JobSearchView.tsx", "utf8")).toContain('if (waits) toast("Agy is out of quota. It rates them when it\'s back.");');
  });

  it("a review without Agy says where to get it (#749)", () => {
    for (const file of ["content-ipc", "mock-interview-ipc"]) expect(readFileSync(`electron/${file}.ts`, "utf8"), file).toContain("Open the Agy panel to get it.");
  });
});
