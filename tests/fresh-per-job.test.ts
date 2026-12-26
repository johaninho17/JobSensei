import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { clearBeforeJob, CONTINUE_LIMIT, DEFAULT_AGY_BEHAVIOR, settingScore, effectiveBehavior } from "../src/shared/agy-behavior";

// #373 (corrects #112): queued jobs continue one Agy conversation unless the user turns continuing off.
describe("one conversation per job", () => {
  it("is on by default and doesn't change the settings score", () => {
    expect(DEFAULT_AGY_BEHAVIOR.continueAcrossJobs).toBe(true);
    expect(settingScore(effectiveBehavior({ continueAcrossJobs: false })).score).toBe(settingScore(DEFAULT_AGY_BEHAVIOR).score);
  });

  it("a profile that never chose continues across queued jobs", () => {
    expect(effectiveBehavior(undefined).continueAcrossJobs).toBe(true);
    expect(clearBeforeJob(effectiveBehavior({}), 1)).toBe(false);
  });

  it("clears before every job after the first when off, and every few jobs when on", () => {
    const off = { continueAcrossJobs: false };
    const on = { continueAcrossJobs: true };
    expect(clearBeforeJob(off, 0)).toBe(false);
    expect(clearBeforeJob(off, 1)).toBe(true);
    expect(clearBeforeJob(on, 1)).toBe(false);
    expect(clearBeforeJob(on, CONTINUE_LIMIT - 1)).toBe(false);
    expect(clearBeforeJob(on, CONTINUE_LIMIT)).toBe(true);
  });

  it("the queue sends /clear before a job when the rule says so, in the regular app only", () => {
    const app = readFileSync("src/renderer/App.tsx", "utf8");
    const send = app.slice(app.indexOf("beforeSend: async"), app.indexOf("sensei-agy-sent"));
    expect(send).toContain("!FEATURES.candidates && clearBeforeJob(");
    expect(send).toContain('terminal.write("/clear\\r")');
    const runner = readFileSync("src/renderer/queue-runner.ts", "utf8");
    expect(runner.indexOf("await parts.beforeSend()")).toBeGreaterThan(0);
    expect(runner.indexOf("await parts.beforeSend()")).toBeLessThan(runner.indexOf("promptForItem(send)"));
  });
});
