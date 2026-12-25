// Interview prep IPC and windows. Loaded only when the edition has `features.interviews` (src/shared/edition.ts).
import { BrowserWindow, ipcMain, shell } from "electron";
import { handleLinks } from "../open-link";
import { openRoundInCalendar } from "../calendar-event";
import { roundDateInputSchema } from "../../src/shared/schemas";
import { join } from "node:path";
import type { FeatureContext } from "../feature-context";
import { getInterviewOverview, listInterviewRounds, refreshInterviewDashboard, setCurrentInterviewRound, setInterviewRoundDate } from "./interviews";
import { checkInterviewRound } from "./interview-check";
import { interviewDocData, pendingInterviewDocs, resolvePendingInterviewDoc } from "./interview-render";

let interviewWindow: BrowserWindow | undefined;
/** Set when the IPC is registered: web links open in the browser chosen in Settings. */
let openLink: (url: string) => Promise<unknown> = (url) => shell.openExternal(url);

/** The interview window also needs context updates; main sends them through this. */
export function interviewWindows(): BrowserWindow[] {
  return [interviewWindow].filter((window): window is BrowserWindow => Boolean(window && !window.isDestroyed()));
}

async function openInterviewWorkspaceWindow(jobId: string, roundId: string): Promise<void> {
  if (!jobId || !roundId) throw new Error("A job and interview round are required.");
  if (interviewWindow && !interviewWindow.isDestroyed()) {
    const query = `interviewWorkspace=1&jobId=${encodeURIComponent(jobId)}&roundId=${encodeURIComponent(roundId)}`;
    if (process.env.VITE_DEV_SERVER_URL) await interviewWindow.loadURL(`${process.env.VITE_DEV_SERVER_URL}?${query}`);
    else await interviewWindow.loadFile(join(__dirname, "../../../dist-renderer/index.html"), { search: `?${query}` });
    interviewWindow.focus();
    return;
  }
  interviewWindow = new BrowserWindow({
    width: 1280,
    height: 900,
    minWidth: 900,
    minHeight: 620,
    title: "Sensei Interview Workspace",
    backgroundColor: "#f4f6f8",
    webPreferences: { preload: join(__dirname, "../preload.js"), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  handleLinks(interviewWindow.webContents, process.env.VITE_DEV_SERVER_URL ?? "", openLink);
  const query = `interviewWorkspace=1&jobId=${encodeURIComponent(jobId)}&roundId=${encodeURIComponent(roundId)}`;
  if (process.env.VITE_DEV_SERVER_URL) await interviewWindow.loadURL(`${process.env.VITE_DEV_SERVER_URL}?${query}`);
  else await interviewWindow.loadFile(join(__dirname, "../../../dist-renderer/index.html"), { search: `?${query}` });
  interviewWindow.on("closed", () => { interviewWindow = undefined; });
}

export function registerInterviewIpc(ctx: FeatureContext): void {
  openLink = ctx.openLink;
  ipcMain.handle("interviews:get-overview", async (_event, jobId: string) => getInterviewOverview(ctx.requireWorkspace(), jobId));
  ipcMain.handle("interviews:list-rounds", async (_event, jobId: string) => listInterviewRounds(ctx.requireWorkspace(), jobId));
  ipcMain.handle("interviews:set-current-round", async (_event, input: { jobId: string; roundId: string }) => setCurrentInterviewRound(ctx.requireWorkspace(), input?.jobId, input?.roundId));
  ipcMain.handle("interviews:set-round-date", async (_event, input: unknown) => {
    const { jobId, roundId, day, time } = roundDateInputSchema.parse(input);
    return setInterviewRoundDate(ctx.requireWorkspace(), jobId, roundId, day, time);
  });
  ipcMain.handle("interviews:add-to-calendar", async (_event, input: { jobId?: unknown; roundId?: unknown }) =>
    openRoundInCalendar(ctx.requireWorkspace(), String(input?.jobId ?? ""), String(input?.roundId ?? ""), (path) => shell.openPath(path)));
  ipcMain.handle("interviews:refresh-dashboard", async (_event, jobId: string) => refreshInterviewDashboard(ctx.requireWorkspace(), jobId));
  // Prep, research, and questions as data for the round page (#307).
  ipcMain.handle("interviews:doc-data", async (_event, input: { jobId?: unknown; roundId?: unknown }) => interviewDocData(ctx.requireWorkspace(), String(input?.jobId ?? ""), String(input?.roundId ?? "")));
  // "Check again" on the Research view (#553): the same check Agy runs, which renders the round's files from its JSON.
  ipcMain.handle("interviews:check-round", async (_event, input: { jobId?: unknown; roundId?: unknown }) =>
    checkInterviewRound(ctx.requireWorkspace(), String(input?.jobId ?? ""), String(input?.roundId ?? "")).then((report) => ({ status: report.status })));
  // New versions that wait because a round's Markdown was edited by hand (electron/interviews/interview-render.ts, #113).
  ipcMain.handle("interviews:pending-docs", async (_event, input: { jobId?: unknown; roundId?: unknown }) => pendingInterviewDocs(ctx.requireWorkspace(), String(input?.jobId ?? ""), String(input?.roundId ?? "")));
  ipcMain.handle("interviews:resolve-doc", async (_event, input: { jobId?: unknown; key?: unknown; choice?: unknown }) =>
    resolvePendingInterviewDoc(ctx.requireWorkspace(), String(input?.jobId ?? ""), String(input?.key ?? ""), input?.choice === "replace" ? "replace" : "keep"));
  ipcMain.handle("interviews:open-workspace-window", async (_event, input: { jobId: string; roundId: string }) => openInterviewWorkspaceWindow(input?.jobId, input?.roundId));
}
