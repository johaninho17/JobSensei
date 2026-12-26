import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// #247: a queued draft runs in the background; sending it to Agy never opens the Agy panel.
describe("queued drafts", () => {
  it("send to Agy without opening the panel", () => {
    const app = readFileSync("src/renderer/App.tsx", "utf8");
    const parts = app.slice(app.indexOf("queueParts.current = {"), app.indexOf("createQueueRunner(() =>"));
    expect(parts).toContain("sensei-agy-sent");
    expect(parts).not.toContain("setRightPanelOpen");
    const runner = readFileSync("src/renderer/queue-runner.ts", "utf8");
    expect(runner).toContain("terminal.write(");
    expect(runner).not.toContain("setRightPanelOpen");
  });
});
