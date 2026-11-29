import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// #247: a queued draft runs in the background; sending it to Agy never opens the Agy panel.
describe("queued drafts", () => {
  it("send to Agy without opening the panel", () => {
    const app = readFileSync("src/renderer/App.tsx", "utf8");
    const send = app.slice(app.indexOf("if (send) {"), app.indexOf("sensei-agy-sent"));
    expect(send).toContain("terminal.write");
    expect(send).not.toContain("setRightPanelOpen");
  });
});
