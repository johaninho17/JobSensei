import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { SetupLine } from "../src/renderer/JobsNotices";
import { agySignedIn, readinessSchema } from "../src/shared/readiness";

// #597: the app looked ready without Agy's sign-in, and said jobs could not be added after one was.
const item = (id: string, level: "required" | "recommended", state: string) => ({ id, level, state, title: `Title ${id}`, detail: "", improves: "", action: id === "agy" ? "agy" : "resume", path: null, lines: [] });
const readiness = (agy: string, ready = true) => readinessSchema.parse({
  ready, blocker: ready ? null : "Finish setup first: base resume.", done: 1, total: 2, agyInstalled: true, resume: null,
  items: [item("resume", "required", ready ? "done" : "missing"), item("agy", "required", agy)],
});
const line = (value: ReturnType<typeof readiness>, agyOpen = false) => renderToStaticMarkup(createElement(SetupLine, { readiness: value, onOpen: () => undefined, agyOpen, onAgy: () => undefined }));

describe("Agy's sign-in on the Jobs page and the top bar", () => {
  it("counts as signed in only when the setup step is done", () => {
    expect([null, readiness("missing"), readiness("problem"), readiness("done")].map(agySignedIn)).toEqual([false, false, false, true]);
  });

  it("the dot follows the sign-in, not the workspace", () => {
    const app = readFileSync("src/renderer/App.tsx", "utf8");
    expect(app).toContain("agyReady={agySignedIn(readiness)}");
    expect(readFileSync("src/renderer/TopBar.tsx", "utf8")).toContain('status-dot${agyReady ? " is-ready" : ""}');
  });

  it("says jobs can be added and what signing in adds, and goes once signed in", () => {
    for (const state of ["missing", "problem"]) {
      expect(line(readiness(state))).toContain("You can add jobs now. Agy writes the drafts once you sign in.");
    }
    expect(line(readiness("done"))).toBe("");
  });

  it("never says jobs can't be added while another step is open", () => {
    const text = line(readiness("missing", false));
    expect(text).toContain("Finish setup to get drafts");
    expect(text).not.toContain("adding jobs");
  });

  it("the notice's button does the missing step, and with the panel open the text points there (#771)", () => {
    const none = { ...readiness("missing"), ready: false, blocker: "Finish setup first. Agy isn't on this computer yet.", agyInstalled: false };
    for (const [state, step] of [[none, "Get Agy from Google"], [readiness("missing"), "Sign in to Agy"]] as const) {
      expect(line(state)).toContain(`>${step}</button>`);
      expect(line(state, true)).toContain("in the Agy panel.");
      expect(line(state, true)).not.toContain("<button");
      expect(line(state) + line(state, true)).not.toMatch(/Your facts|Open the Agy panel/);
    }
    expect(line({ ...none, agyInstalling: true })).toContain("Getting Agy from Google.");
    expect(line(readiness("missing", false))).toContain("Open Your facts");
  });
});
