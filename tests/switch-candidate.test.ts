// Changing the open candidate never puts one person's text in another's folder (#717). Fictional candidates only.
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OTHER_CANDIDATE, STILL_WORKING, guardCandidatePages } from "../electron/candidate-pages";
import { RunWatcher } from "../electron/run-watcher";

const { ipc } = vi.hoisted(() => {
  const handlers = new Map<string, (event: unknown, ...args: unknown[]) => unknown>();
  const listeners = new Map<string, (event: unknown) => void>();
  return { ipc: {
    handlers, listeners,
    handle(channel: string, handler: (event: unknown, ...args: unknown[]) => unknown) { handlers.set(channel, handler); },
    on(channel: string, listener: (event: unknown) => void) { listeners.set(channel, listener); },
  } };
});
vi.mock("electron", () => ({ ipcMain: ipc, app: { getPath: () => "", isPackaged: false, on: () => undefined }, BrowserWindow: class {}, dialog: {}, shell: {} }));

const plainHandle = ipc.handle;
const page = (id: number) => { const event = { sender: { id, once: () => undefined } }; ipc.listeners.get("page:opened")!(event); return { call: (channel: string, ...args: unknown[]) => Promise.resolve(ipc.handlers.get(channel)!(event, ...args)), reload: () => ipc.listeners.get("page:opened")!(event) }; };
const later = () => { let done = () => {}; const promise = new Promise<void>((resolve) => { done = resolve; }); return { promise, done }; };
const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));

const temps: string[] = [];
beforeEach(() => { ipc.handle = plainHandle; ipc.handlers.clear(); ipc.listeners.clear(); });
afterEach(async () => { vi.unstubAllGlobals(); await Promise.all(temps.splice(0).map((dir) => rm(dir, { recursive: true, force: true }))); });

/** A recruiter folder with two candidates, the real candidate calls, and a save like the resume editor's. */
async function recruiter() {
  const root = await mkdtemp(join(tmpdir(), "sensei-switch-"));
  temps.push(root);
  const { addCandidate, setActiveCandidate, readRecruiterSettings } = await import("../electron/candidates");
  const alex = await addCandidate(root, "Alex Morgan", { suffix: "aaaa", seed: false });
  const blair = await addCandidate(root, "Blair Quinn", { suffix: "bbbb", seed: false });
  const folder = (id: string) => join(root, "candidates", id);
  const app = { open: await setActiveCandidate(root, alex.id) as string | undefined, busy: null as string | null, failOpening: null as string | null };
  const pages = guardCandidatePages(ipc as never, { openFolder: () => app.open, busyReason: async () => app.busy, waitMs: 300, quietMs: 10 });
  const { registerCandidateIpc } = await import("../electron/candidate-ipc");
  registerCandidateIpc({
    root: () => root, openFolder: () => app.open, change: pages.change,
    openCandidate: async (next) => { app.open = undefined; app.open = next; if (next === app.failOpening) throw new Error("The folder can't be read."); },
    closeCandidate: async () => { app.open = undefined; },
    busyReason: async () => null,
    userDataPath: () => join(root, "app"), chooseSavePath: async () => null, chooseFiles: async () => [],
  });
  const hold = { until: null as Promise<void> | null };
  ipc.handle("files:save-markdown", async (_event, text) => { if (hold.until) await hold.until; await writeFile(join(app.open!, "resume.md"), String(text)); });
  const everything = async (id: string) => Object.fromEntries(await Promise.all((await readdir(folder(id), { recursive: true, withFileTypes: true })).filter((entry) => entry.isFile()).map(async (entry) => [join(entry.parentPath, entry.name), await readFile(join(entry.parentPath, entry.name), "utf8")])));
  return { root, alex: alex.id, blair: blair.id, folder, app, hold, everything, active: async () => (await readRecruiterSettings(root)).activeCandidateId };
}

describe("the main process keeps each window to its candidate", () => {
  it("refuses a save from a page opened for another candidate, and writes nothing", async () => {
    const r = await recruiter();
    const main = page(1);
    const second = page(2);
    await main.call("candidates:switch", r.blair);
    const before = [await r.everything(r.alex), await r.everything(r.blair)];
    for (const window of [main, second]) {
      await expect(window.call("files:save-markdown", "Alex's text")).rejects.toThrow(OTHER_CANDIDATE);
      await expect(window.call("candidates:save-notes", "Alex's notes")).rejects.toThrow(OTHER_CANDIDATE);
    }
    expect([await r.everything(r.alex), await r.everything(r.blair)]).toEqual(before);
    main.reload();
    await main.call("candidates:save-notes", "Blair's notes");
    expect(JSON.stringify(await r.everything(r.blair))).toContain("Blair's notes");
    expect(await r.everything(r.alex)).toEqual(before[0]);
    // The second window works again once its own candidate is open.
    await main.call("candidates:switch", r.alex);
    await second.call("files:save-markdown", "Alex's text");
    expect(await readFile(join(r.folder(r.alex), "resume.md"), "utf8")).toBe("Alex's text");
  });

  it("lets work under way finish in the folder it started in, then switches", async () => {
    const r = await recruiter();
    const main = page(1);
    const slow = later();
    r.hold.until = slow.promise;
    const saving = main.call("files:save-markdown", "Alex's text");
    const notes = main.call("candidates:save-notes", "Alex's notes");
    const switching = main.call("candidates:switch", r.blair);
    await pause(30);
    expect(r.app.open).toBe(r.folder(r.alex));
    slow.done();
    await Promise.all([saving, notes, switching]);
    expect(r.app.open).toBe(r.folder(r.blair));
    const alex = JSON.stringify(await r.everything(r.alex));
    expect(alex).toContain("Alex's text");
    expect(alex).toContain("Alex's notes");
    expect(JSON.stringify(await r.everything(r.blair))).not.toContain("Alex's");
  });

  it("doesn't switch while work takes too long, or while a job runs", async () => {
    const r = await recruiter();
    const main = page(1);
    const slow = later();
    r.hold.until = slow.promise;
    const saving = main.call("files:save-markdown", "Alex's text");
    await expect(main.call("candidates:switch", r.blair)).rejects.toThrow(STILL_WORKING);
    expect([r.app.open, await r.active()]).toEqual([r.folder(r.alex), r.alex]);
    slow.done();
    await saving;
    r.app.busy = "Alex Morgan's job is still running.";
    for (const [channel, ...args] of [["candidates:switch", r.blair], ["candidates:show-all"], ["candidates:set-status", r.alex, "archived"], ["candidates:delete", r.alex, "Alex Morgan"], ["candidates:add", "Casey Lee", {}]] as const)
      await expect(main.call(channel, ...args), channel).rejects.toThrow("still running");
    expect([r.app.open, await r.active()]).toEqual([r.folder(r.alex), r.alex]);
    r.app.busy = null;
    await main.call("candidates:save-notes", "Still Alex");
    expect(JSON.stringify(await r.everything(r.alex))).toContain("Still Alex");
  });

  it("after an error in the switch the same candidate is open, and their page still saves", async () => {
    const r = await recruiter();
    const main = page(1);
    r.app.failOpening = r.folder(r.blair);
    await expect(main.call("candidates:switch", r.blair)).rejects.toThrow("can't be read");
    expect([r.app.open, await r.active()]).toEqual([r.folder(r.alex), r.alex]);
    const blair = await r.everything(r.blair);
    await main.call("files:save-markdown", "Alex's text");
    expect(await readFile(join(r.folder(r.alex), "resume.md"), "utf8")).toBe("Alex's text");
    expect(await r.everything(r.blair)).toEqual(blair);
  });

  it("closes the open candidate when they are archived or deleted", async () => {
    const r = await recruiter();
    const main = page(1);
    await main.call("candidates:set-status", r.alex, "archived");
    expect([r.app.open, await r.active()]).toEqual([undefined, null]);
    await expect(main.call("files:save-markdown", "Alex's text")).rejects.toThrow(OTHER_CANDIDATE);
    await main.call("candidates:switch", r.blair);
    await main.call("candidates:delete", r.blair, "Blair Quinn");
    expect([r.app.open, await r.active()]).toEqual([undefined, null]);
  });

  it("only the Recruiter Edition has the guard, and it is set before the first handler", () => {
    const main = readFileSync("electron/main.ts", "utf8");
    expect(main).toContain("const candidatePages = features.candidates ? guardCandidatePages(ipcMain,");
    expect(main.indexOf("guardCandidatePages(ipcMain,")).toBeLessThan(main.indexOf("ipcMain.handle("));
    const preload = readFileSync("electron/preload.ts", "utf8");
    expect(preload.indexOf('ipcRenderer.send("page:opened")')).toBeGreaterThan(-1);
    expect(preload.indexOf('ipcRenderer.send("page:opened")')).toBeLessThan(preload.indexOf("ipcRenderer.invoke("));
  });

  it("a run read for the last candidate is not told to the next one", async () => {
    const first = later();
    let run = "Alex's run";
    let reads = 0;
    const watcher = new RunWatcher({ read: async () => { const mine = run; reads += 1; if (reads === 1) await first.promise; return mine; }, onChange: () => undefined });
    const early = watcher.check();
    run = "Blair's run";
    watcher.reset();
    first.done();
    expect(await early).toBe("Blair's run");
    expect(await watcher.current()).toBe("Blair's run");
  });
});

describe("the window asks before the main process is told", () => {
  async function renderer() {
    vi.resetModules();
    const unsaved = await import("../src/renderer/unsaved");
    const { confirmQueue: queue } = await import("../src/renderer/confirm");
    const log: string[] = [];
    class Box { focus() { log.push("focus"); } blur() { log.push("saved the box"); } }
    const document = { activeElement: new Box() as Box | null, body: { inert: false } };
    vi.stubGlobal("HTMLInputElement", class {});
    vi.stubGlobal("HTMLTextAreaElement", Box);
    vi.stubGlobal("document", document);
    const busy = { reason: null as string | null };
    const candidates = { busy: async () => busy.reason, switchTo: vi.fn(async () => { log.push(`switch, inert ${document.body.inert}`); }) };
    vi.stubGlobal("window", { sensei: { candidates }, location: { reload: () => log.push("reload") } });
    return { log, busy, document, candidates, unsaved, queue, chat: (await import("../src/renderer/agy-chat")).agyChat, ...await import("../src/renderer/switch-candidate") };
  }

  it("saves the box being typed in, then switches, then reloads", async () => {
    const r = await renderer();
    expect(await r.openCandidate("blair")).toBe(true);
    expect(r.log).toEqual(["saved the box", "switch, inert true", "reload"]);
  });

  it("staying tells the main process nothing", async () => {
    const r = await renderer();
    r.unsaved.holdEdits(() => undefined);
    const switching = r.openCandidate("blair");
    await vi.waitFor(() => expect(r.queue.size()).toBe(1));
    // A second try meanwhile doesn't ask twice.
    expect(await r.openCandidate("blair")).toBe(false);
    r.queue.answer(false);
    expect(await switching).toBe(false);
    expect(r.candidates.switchTo).not.toHaveBeenCalled();
    expect(r.document.body.inert).toBe(false);
  });

  it("a request typed in Agy's Console is asked about while Agy works on it, and not when that can't be known", async () => {
    const r = await renderer();
    const { consoleInput, watchConsole } = await import("../src/renderer/agy-chat");
    const at = (now: number, lastOutputAt: number, screen: "ready" | "blocked" | "unknown" = "ready", agy = true) => watchConsole({ running: true, agy, startedAt: 0, lastOutputAt, recentOutput: "", screen }, now);
    const type = (text: string, now: number) => { for (const key of text) consoleInput(key, now); consoleInput("\r", now); };
    at(10_000, 0);
    type("draft a letter", 10_000);
    at(20_000, 19_900);
    const staying = r.openCandidate("blair");
    await vi.waitFor(() => expect(r.queue.size()).toBe(1));
    expect(r.queue.first()?.title).toBe("Stop Agy's answer?");
    r.queue.answer(false);
    expect(await staying).toBe(false);
    // Agy finished: nothing to stop, and later output is not that request.
    at(60_000, 30_000);
    at(61_000, 60_900);
    expect(r.chat.consoleSentAt).toBeNull();
    // Not asked: keys that send nothing (Enter alone, arrows), a plain shell, and a screen that says nothing.
    consoleInput("\r", 70_000);
    consoleInput("\x1b[A", 70_000);
    consoleInput("\r", 70_000);
    expect(r.chat.consoleSentAt).toBeNull();
    at(80_000, 0, "ready", false);
    type("ls", 80_000);
    at(90_000, 0, "unknown");
    type("x", 90_000);
    expect(r.chat.consoleSentAt).toBeNull();
    expect(await r.openCandidate("blair")).toBe(true);
  });

  it("text left in Add jobs is asked about from any page, and only while it is there (#717)", async () => {
    const r = await renderer();
    const state = await import("../src/renderer/ui-state");
    const { renderToStaticMarkup } = await import("react-dom/server");
    const { createElement } = await import("react");
    renderToStaticMarkup(createElement(() => { state.useTypedDraft("jobs:add-input", "the text in Add jobs"); return null; }));
    state.writeSession("jobs:add-input", "https://example.com/job");
    expect(await r.moveToCandidate("blair")).toBe(false);
    const staying = r.openCandidate("blair");
    await vi.waitFor(() => expect(r.queue.size()).toBe(1));
    expect(r.queue.first()?.title).toBe("Discard the text in Add jobs?");
    r.queue.answer(false);
    expect(await staying).toBe(false);
    expect(state.hasTypedDraft()).toBe(true);
    const leaving = r.openCandidate("blair");
    await vi.waitFor(() => expect(r.queue.size()).toBe(1));
    r.queue.answer(true);
    expect(await leaving).toBe(true);
    expect(state.hasTypedDraft()).toBe(false);
    expect(r.candidates.switchTo).toHaveBeenCalledOnce();
  });

  it("asks nothing more while a question is open", async () => {
    const r = await renderer();
    const { askConfirm } = await import("../src/renderer/confirm");
    void askConfirm({ title: "Leave?", confirmLabel: "Leave", risk: "none" });
    expect(await r.openCandidate("blair")).toBe(false);
    expect(r.queue.size()).toBe(1);
  });

  it("Add jobs keeps its text as a draft the switch can see", () => {
    expect(readFileSync("src/renderer/JobQueueBox.tsx", "utf8")).toContain('useTypedDraft("jobs:add-input", "the text in Add jobs")');
  });

  it("a running job is told before anything is asked", async () => {
    const r = await renderer();
    r.unsaved.holdEdits(() => r.log.push("text dropped"));
    r.busy.reason = "Alex's job is still running.";
    await expect(r.openCandidate("blair")).rejects.toThrow("still running");
    expect(r.queue.size()).toBe(0);
    expect(r.log).toEqual([]);
  });

  it("text is dropped only once the candidate has really changed", async () => {
    const r = await renderer();
    r.unsaved.holdEdits(() => r.log.push("text dropped"));
    r.candidates.switchTo.mockRejectedValueOnce(new Error("still being saved"));
    const refused = r.openCandidate("blair");
    await vi.waitFor(() => expect(r.queue.size()).toBe(1));
    r.queue.answer(true);
    await expect(refused).rejects.toThrow("still being saved");
    expect(r.log).not.toContain("text dropped");
    expect(r.unsaved.hasUnsavedEdits()).toBe(true);
    const switching = r.openCandidate("blair");
    await vi.waitFor(() => expect(r.queue.size()).toBe(1));
    r.queue.answer(true);
    expect(await switching).toBe(true);
    expect(r.log.slice(-3)).toEqual(["switch, inert true", "text dropped", "reload"]);
  });

  it("an answer Agy is still writing in the panel is asked about, and never stopped by the queue", async () => {
    const r = await renderer();
    r.chat.answering = true;
    expect(await r.moveToCandidate("blair")).toBe(false);
    const switching = r.openCandidate("blair");
    await vi.waitFor(() => expect(r.queue.first()?.title).toBe("Stop Agy's answer?"));
    r.queue.answer(false);
    expect(await switching).toBe(false);
    expect(r.candidates.switchTo).not.toHaveBeenCalled();
  });

  it("the queue moving on by itself never asks and never leaves unsaved text", async () => {
    const r = await renderer();
    r.unsaved.holdEdits(() => undefined);
    expect(await r.moveToCandidate("blair")).toBe(false);
    expect(r.queue.size()).toBe(0);
    expect(r.candidates.switchTo).not.toHaveBeenCalled();
  });

  it("an error leaves the page usable and unreloaded", async () => {
    const r = await renderer();
    r.candidates.switchTo.mockRejectedValueOnce(new Error("still running"));
    await expect(r.openCandidate("blair")).rejects.toThrow("still running");
    expect(r.log).not.toContain("reload");
    expect(r.document.body.inert).toBe(false);
    expect(await r.openCandidate("blair")).toBe(true);
  });

  it("nothing else changes the candidate or reloads the window", () => {
    const direct = /\bcandidates\s*[?!]?\.\s*(switchTo|showAll|add|setStatus|rename|deleteCandidate)\b|location\s*\.\s*reload\b/;
    const sources = readdirSync("src/renderer", { recursive: true }).map(String).filter((name) => /\.tsx?$/.test(name) && name !== "switch-candidate.ts");
    for (const name of sources) expect(readFileSync(join("src/renderer", name), "utf8"), name).not.toMatch(direct);
  });

  it("every editor of this edition reports its unsaved text", () => {
    const editors: Record<string, number> = { "Candidates.tsx": 2, "CandidateProfile.tsx": 1, "RecruiterSettings.tsx": 1, "Postings.tsx": 1, "AgyBehaviorSettings.tsx": 1, "EditableLine.tsx": 1, "AddJobPanel.tsx": 1, "JobDetails.tsx": 1 };
    for (const [name, count] of Object.entries(editors)) expect(readFileSync(join("src/renderer", name), "utf8").split("useUnsavedEdits(").length - 1, name).toBeGreaterThanOrEqual(count);
    const app = readFileSync("src/renderer/App.tsx", "utf8");
    const open = app.slice(app.indexOf("async function openAbout("));
    expect(open.slice(0, open.indexOf("\n  }\n"))).toContain("if (!(await leaveEdits())) return;");
  });
});
