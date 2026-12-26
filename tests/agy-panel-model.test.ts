// #110: the panel moves to each task's model before a run, and runs record the model they were written on.
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { runModelFromEnv, taskForAction } from "../src/shared/agy-models";
import { agyScreenStep } from "../src/shared/job-queue";
import { TerminalSession } from "../electron/terminal";
import { recordRunDuration } from "../electron/application-finalize";
import { latestRun } from "../electron/run-status";

describe("the panel task of each action", () => {
  it("sends interview work to Interview prep, application reviews and drafts to Applications, and the rest to the panel", () => {
    for (const id of ["recruiter-interview", "hiring-manager-interview", "technical-interview", "team-panel-interview", "technical-challenge", "prepare-current-challenge", "prepare-next-round", "start-current-mock", "mock-interview", "debrief", "analyze-debrief", "story-bank"]) expect(taskForAction(id), id).toBe("interviewPrep");
    for (const id of ["evaluate-application", "review-resume", "review-cover-letter", "draft-application"]) expect(taskForAction(id), id).toBe("application");
    for (const id of ["", "open-conversations", "custom"]) expect(taskForAction(id), id).toBe("panel");
  });
});

describe("switching the panel's model", () => {
  it("only records the model when Agy isn't running, and reports no restart for the same model", async () => {
    const terminal = new TerminalSession();
    expect(await terminal.switchModel(["--model", "gemini-4-neon-medium"], "default")).toBe(false);
    expect(terminal.currentModel()).toBe("gemini-4-neon-medium");
    expect(await terminal.switchModel(["--model", "gemini-4-neon-medium"], "default")).toBe(false);
    expect(await terminal.switchModel([], "agy-default")).toBe(false);
    expect(terminal.currentModel()).toBeNull();
  });

  it("restarts a running Agy on the new model with the same conversation, and gives Agy its model", () => {
    const source = readFileSync("electron/terminal.ts", "utf8");
    expect(source).toMatch(/await this\.stopAndWait\(\);\s*this\.continueOnce = true;/);
    expect(source).toContain("this.continueConversation || this.continueOnce");
    expect(source).toContain('SENSEI_AGY_MODEL: agy ? this.currentModel() ?? "" : ""');
  });

  it("never restarts Agy under a running draft, and the queue moves the panel before the next job", () => {
    const main = readFileSync("electron/main.ts", "utf8");
    expect(main).toMatch(/ipcMain\.handle\("terminal:use-task"[\s\S]*draftRunning\(workspace\)[\s\S]*terminal\.switchModel\(/);
    const runner = readFileSync("src/renderer/queue-runner.ts", "utf8");
    expect(runner).toMatch(/useTask\?\.\("application"[\s\S]*if \(use\?\.switched\) \{[^}]*return; \}[\s\S]*const \{ queue, send \} = advanceQueue/);
    const panel = readFileSync("src/renderer/TerminalPanel.tsx", "utf8");
    expect(panel).toMatch(/useTask\?\.\(task\)[\s\S]{0,80}if \(use\?\.switched\) await waitForAgyReady\(\);/);
  });
});

describe("runs record their model", () => {
  it("reads the model from the environment the app gives Agy, refusing unsafe values", () => {
    expect(runModelFromEnv({ SENSEI_AGY_MODEL: "gemini-4-neon-medium", SENSEI_AGY_MODEL_SOURCE: "default" })).toEqual({ model: "gemini-4-neon-medium", source: "default" });
    expect(runModelFromEnv({ SENSEI_AGY_MODEL: "a b", SENSEI_AGY_MODEL_SOURCE: "x" })).toEqual({ model: null, source: "agy-default" });
    expect(runModelFromEnv({})).toEqual({ model: null, source: "agy-default" });
  });

  it("logs one usage row per draft, keeps the model in the run, and shows it in the run status", async () => {
    const workspace = await mkdtemp(join(tmpdir(), "sensei-run-model-"));
    const state = join(workspace, "jobs", "northstar-analyst", ".sensei");
    await mkdir(state, { recursive: true });
    await writeFile(join(workspace, "jobs", "northstar-analyst", ".sensei", "job.json"), JSON.stringify({ company: "Northstar Labs", title: "Support Analyst" }));
    await writeFile(join(state, "run_timing.json"), JSON.stringify({ startedAt: "2026-12-09T10:00:00.000Z", model: "gemini-4-neon-medium", modelSource: "default" }));
    await recordRunDuration(workspace, "northstar-analyst", new Date("2026-12-09T10:01:05.000Z"));
    await recordRunDuration(workspace, "northstar-analyst", new Date("2026-12-09T10:01:30.000Z"));
    const rows = (await readFile(join(workspace, ".sensei", "usage.jsonl"), "utf8")).trim().split("\n").map((line) => JSON.parse(line));
    expect(rows).toEqual([expect.objectContaining({ task: "application", model: "gemini-4-neon-medium", source: "default", seconds: 65 })]);
    expect(await latestRun(workspace, Date.parse("2026-12-09T10:05:00Z"))).toMatchObject({ kind: "application", model: "gemini-4-neon-medium" });
  });
});

// When the panel switches to Console for Agy's own screen (U207), the note says what Agy is and which keys answer it.
describe("Agy screen note", () => {
  it("names Agy's job and the keys", async () => {
    const { AGY_SCREEN_NOTE } = await import("../src/renderer/TerminalPanel");
    expect(AGY_SCREEN_NOTE).toMatch(/AI that drafts your applications/);
    expect(AGY_SCREEN_NOTE).toMatch(/↑ and ↓/);
    expect(AGY_SCREEN_NOTE).toMatch(/Enter/);
    expect(AGY_SCREEN_NOTE).toMatch(/Antigravity or Gemini/);
  });

  // Going back to Chat while Agy still waits used to hide it; Chat now says so, with a way to Agy's screen.
  it("keeps a banner on Chat while Agy waits on its own screen, above the run card and any history", () => {
    const panel = readFileSync("src/renderer/TerminalPanel.tsx", "utf8");
    expect(panel).toContain("const waiting = agyWaitsOnScreen(state);");
    // A returning user has an old run card and chat history: the banner comes before both and depends on neither.
    const banner = panel.indexOf('{viewMode === "chat" && agyWaiting && <p className="console-note chat-agy-waiting"');
    expect(banner).toBeGreaterThan(0);
    expect(banner).toBeLessThan(panel.indexOf("<RunStatusBar run={latestRun}"));
    expect(banner).toBeLessThan(panel.indexOf('<div className="chat-stream"'));
  });

  it("counts Agy as waiting only on a blocking screen of its own", async () => {
    const { agyWaitsOnScreen } = await import("../src/shared/job-queue");
    expect(agyWaitsOnScreen({ running: true, agy: true, screen: "blocked" })).toBe(true);
    expect(agyWaitsOnScreen({ running: true, agy: true, screen: "ready" })).toBe(false);
    expect(agyWaitsOnScreen({ running: true, agy: true, screen: "unknown" })).toBe(false);
    expect(agyWaitsOnScreen({ running: false, agy: true, screen: "blocked" })).toBe(false);
  });
});

// U207: Agy's screen is read as the panel's terminal drew it, so the queue never types into a picker and the banner
// clears once the user answers. Raw output can't be read reliably: redraws arrive in pieces.
describe("Agy's screen read as drawn", () => {
  const session = () => {
    const terminal = new TerminalSession();
    (terminal as unknown as { process: object }).process = {};
    return terminal;
  };
  const screen = (terminal: TerminalSession) => terminal.status().screen;

  it("reads the colour picker as blocked, and Agy's prompt as ready once it is answered", async () => {
    const { drawnScreenText } = await import("../src/shared/job-queue");
    const terminal = session();
    terminal.reportScreen(drawnScreenText(["  Welcome to Antigravity CLI!", "  Choose your color scheme:", "  > terminal", "    light", "  [Next]   ↑/↓ Navigate · enter Confirm", "  auto · Gemini Hydrogen · medium", "", ""]));
    expect(screen(terminal)).toBe("blocked");
    terminal.reportScreen(drawnScreenText(["", ""]));
    expect(screen(terminal)).toBe("blocked");
    terminal.reportScreen(drawnScreenText(["  > ", "  ? for shortcuts", "  auto · Gemini Hydrogen · medium"]));
    expect(screen(terminal)).toBe("ready");
  });

  it("goes blocked on an approval mid-draft and clears once Agy works again", () => {
    const terminal = session();
    terminal.reportScreen("Reading the posting.\nAllow access to this file?\n> 1. Yes, allow access\n  2. No\nesc to cancel\nGemini 4 Argon · medium");
    expect(screen(terminal)).toBe("blocked");
    terminal.reportScreen("Reading the posting.\nWriting the resume draft.\nGemini 4 Argon · medium ⣯ Generating...");
    expect(screen(terminal)).toBe("ready");
  });

  it("lets the drawn screen win over raw output once the panel reports it, and the panel reports after each redraw", () => {
    const source = readFileSync("electron/terminal.ts", "utf8");
    expect(source).toContain("if (!this.drawnSeen) this.screen = nextAgyScreen(this.screen, this.plainTail);");
    const panel = readFileSync("src/renderer/TerminalPanel.tsx", "utf8");
    expect(panel).toContain("terminal.write(data, () => { if (drawnTimer === null) drawnTimer = window.setTimeout(reportDrawn, 250); });");
    expect(panel).toContain("buffer.getLine(y)?.translateToString(true)");
  });
});

// U207: the Console note explains the screen Agy waits on, so it goes when the user has answered it.
describe("the note about Agy's own screen", () => {
  it("shows once per waiting screen, and clears when Agy stops waiting", () => {
    // Agy starts waiting while the user is on Chat: the panel switches to Console and says why.
    expect(agyScreenStep({ waiting: true, told: false, view: "chat" })).toEqual({ told: true, note: "show", switchToConsole: true });
    // Already on Console: the note shows, nothing switches.
    expect(agyScreenStep({ waiting: true, told: false, view: "console" })).toEqual({ told: true, note: "show", switchToConsole: false });
    // Still the same screen: a dismissed note stays dismissed, and going back to Chat stays on Chat.
    expect(agyScreenStep({ waiting: true, told: true, view: "chat" })).toEqual({ told: true, note: "keep", switchToConsole: false });
    // Answered: the note goes by itself, and the next waiting screen is explained again.
    expect(agyScreenStep({ waiting: false, told: true, view: "console" })).toEqual({ told: false, note: "clear", switchToConsole: false });
  });
});
