// #562: the Agy page's Runs view shows each run with its real steps and times, and the queue beside it.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { draftSteps } from "../electron/agy-activity";
import { QueuePanel, RunCard } from "../src/renderer/AgyRuns";
import { jobQueueSchema, type AgyActivity } from "../src/shared/schemas";

const at = (time: string) => `2026-11-14T10:${time}.000Z`;
const states = (steps: AgyActivity["steps"]) => steps!.map((step) => [step.state, step.seconds]);

describe("a draft's steps (#562)", () => {
  it("come from the run's own times", () => {
    expect(states(draftSteps({ startedAt: at("00:00"), snapshotAt: at("00:06"), finalizedAt: at("00:53") }, Date.parse(at("00:46")), false))).toEqual([["done", 6], ["done", 40], ["done", 7]]);
  });
  it("show where a running draft is, and never a step a stopped one is not on", () => {
    expect(states(draftSteps({ startedAt: at("00:00"), snapshotAt: at("00:06") }, null, true))).toEqual([["done", 6], ["now", null], ["next", null]]);
    expect(states(draftSteps({ startedAt: at("00:00"), snapshotAt: at("00:06") }, null, false))).toEqual([["done", 6], ["next", null], ["next", null]]);
  });
  it("ignore a bundle left from an earlier draft, or a copied file's time", () => {
    expect(states(draftSteps({ startedAt: at("00:00"), snapshotAt: at("00:06") }, Date.parse(at("00:00")) + 42 * 3_600_000, false))).toEqual([["done", 6], ["next", null], ["next", null]]);
    expect(states(draftSteps({ startedAt: at("30:00"), snapshotAt: at("30:06") }, Date.parse(at("00:46")), true))).toEqual([["done", 6], ["now", null], ["next", null]]);
    expect(states(draftSteps({ startedAt: at("00:00"), snapshotAt: at("00:06"), finalizedAt: at("00:53") }, Date.parse(at("50:00")), false))).toEqual([["done", 6], ["done", null], ["done", null]]);
  });
});

describe("the Runs view (#562)", () => {
  const entry: AgyActivity = { id: "application:x", kind: "application", where: "panel", label: "Application: Northstar Labs, Solutions Engineer", at: at("00:00"), durationSeconds: null, result: "running", detail: null, steps: draftSteps({ startedAt: at("00:00"), snapshotAt: at("00:06") }, null, true), open: { jobId: "x" } };
  it("counts a running run's time and names a stopped one", () => {
    expect(renderToStaticMarkup(createElement(RunCard, { entry, now: Date.parse(at("01:05")) }))).toContain("1m 05s");
    expect(renderToStaticMarkup(createElement(RunCard, { entry: { ...entry, result: "failed", steps: entry.steps!.map((step) => step.state === "now" ? { ...step, state: "next" as const } : step) }, now: 0 }))).toContain(">Stopped<");
    expect(renderToStaticMarkup(createElement(RunCard, { entry: { ...entry, result: "failed", steps: undefined }, now: 0 }))).toContain(">Failed<");
    expect(renderToStaticMarkup(createElement(RunCard, { entry: { ...entry, result: "failed", steps: entry.steps!.map((step) => ({ ...step, state: step.label === "Check" ? "failed" as const : "done" as const })) }, now: 0 }))).toContain(">Failed<");
    expect(renderToStaticMarkup(createElement(RunCard, { entry: { ...entry, kind: "search", result: "warnings", steps: undefined }, now: 0 }))).toContain(">Done in part<");
  });
  it("says why a job in the queue waits", () => {
    const item = (id: string, status: string) => ({ id, status, url: null, kind: "paste", label: id, addedAt: at("00:00") });
    const html = (queue: unknown) => renderToStaticMarkup(createElement(QueuePanel, { queue: jobQueueSchema.parse(queue), jobs: [], onOpenJobs: () => undefined }));
    expect(html({ items: [item("first-job", "needs_attention"), item("second-job", "queued")] })).toContain("<small>Waiting</small>");
    expect(html({ autoRun: false, items: [item("first-job", "queued")] })).toContain("<small>Paused</small>");
    expect(html({ items: [item("first-job", "done")] })).toContain("No jobs waiting.");
  });
});
