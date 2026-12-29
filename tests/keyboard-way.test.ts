import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { notesOf } from "../src/renderer/line-marks";
import type { JobDocument, JobLine } from "../src/shared/job-lines";
import { controlToFocus } from "../src/renderer/keep-focus";
import { openerOfClosed, wrapTab } from "../src/renderer/dialog-focus";

const read = (name: string) => readFileSync(`src/renderer/${name}`, "utf8");

describe("a window over the page keeps the keyboard (#797)", () => {
  it("Tab goes round inside it, both ways", () => {
    expect(wrapTab(3, 4, false, true)).toBe(0);
    expect(wrapTab(0, 4, true, true)).toBe(3);
    expect(wrapTab(-1, 4, true, true)).toBe(3);
    expect(wrapTab(1, 4, false, true)).toBeNull();
    expect(wrapTab(-1, 4, false, true)).toBeNull();
  });
  it("Tab from behind it comes back in", () => {
    expect(wrapTab(-1, 4, false, false)).toBe(0);
    expect(wrapTab(-1, 4, true, false)).toBe(3);
  });
  it("closing gives the focus to what opened it, also when a question closed with it", () => {
    const button = { isConnected: true };
    const field = { isConnected: false };
    const panel = { isConnected: false };
    const question = { isConnected: false };
    expect(openerOfClosed([{ modal: panel, opener: button }, { modal: question, opener: field }])).toEqual({ opener: button, left: [] });
    const open = { modal: { isConnected: true }, opener: button };
    expect(openerOfClosed([open])).toEqual({ opener: null, left: [open] });
  });
  it("is installed for the whole app, and the search window closes with Escape from any of its rows", () => {
    expect(read("main.tsx")).toContain("installDialogFocus();");
    expect(read("SearchPalette.tsx")).toMatch(/className="search-palette"[^\n]*onKeyDown=\{\(event\) => \{ if \(event\.key === "Escape"\)/);
  });
});

describe("the keyboard keeps its place (#797)", () => {
  const twin = { isConnected: true };
  it("a button that was off while it worked gets the focus back, and a row drawn anew in another group", () => {
    const button = { isConnected: true, disabled: false };
    expect(controlToFocus(button, 0, () => undefined)).toBe(button);
    expect(controlToFocus({ isConnected: true, disabled: true }, 0, () => twin)).toBeUndefined();
    expect(controlToFocus({ isConnected: false }, 100, () => twin)).toBe(twin);
  });
  it("a control that left long ago takes nothing back", () => {
    expect(controlToFocus({ isConnected: false }, 5000, () => twin)).toBeUndefined();
  });
  it("is installed, a menu of the top bar gives its button the focus, and the job list starts at the job it was left from", () => {
    expect(read("main.tsx")).toContain("installKeepFocus();");
    expect(read("App.tsx")).toContain("setOpen(false); triggerRef.current?.focus(); item.run();");
    expect(read("JobsHome.tsx")).toMatch(/role="row" data-job-id=\{job\.id\}/);
  });
});

describe("the way back after a line is put back (#797)", () => {
  const line = { id: "resume-14", text: "Built adapters for partners.", bold: null, kind: "same", by: null, before: null, beforeAgy: null, agysLine: "Architected adapters for partners.", check: null, asks: [], source: null, opened: false } as JobLine;
  const document = { path: "r.md", blocks: [{ kind: "line", bullet: true, line }], notes: [], leftOut: [], compared: true } as JobDocument;
  it("stays under the line, long after the notice with Undo is gone, and counts as nothing to check", () => {
    expect(notesOf([], "resume", document)).toEqual([expect.objectContaining({ sentence: line.text, done: true, mustFix: false, actions: [{ label: "Use Agy's line", value: "useAgy resume-14" }] })]);
    expect(read("JobWorkspace.tsx")).toContain(".filter((note) => !note.done)");
  });
  it("is gone once the application is sent, and for a line nobody put back", () => {
    expect(notesOf([], "resume", document, true)).toEqual([]);
    expect(notesOf([], "resume", { ...document, blocks: [{ kind: "line", bullet: true, line: { ...line, agysLine: null } }] })).toEqual([]);
  });
});

it("going through Settings with Tab changes nothing, so nothing is unsaved (#797)", () => {
  expect(read("SettingsView.tsx")).toContain('if (tidy.join("\\n") !== body) set({ body: tidy });');
});
