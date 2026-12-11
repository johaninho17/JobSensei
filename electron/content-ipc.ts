// Interview content refresh IPC. Loaded only when the edition has `features.contentRefresh` (src/shared/edition.ts).
import { contentWaiting } from "./content-waiting";
import { refreshInterviewBank } from "./interview-bank";
import { RECORDING_EXTENSIONS, importRecordingText, importRecordings } from "./recording-import";
import type { RecordingKind } from "../src/shared/recordings";
import { dialog, ipcMain } from "electron";
import { finishUpdate, markRecordingsSeen, readPendingUpdate, recordingsSeenAt, reviewUpdate, scanRecordings, skipRecordings, undoUpdate } from "./content-refresh";
import type { FeatureContext } from "./feature-context";
import { DEBRIEF_REVIEW_JSON_SCHEMA, reviewableDebrief, type DebriefReview } from "../src/shared/debrief-review";
import { SHORT_RECORDING_WORDS } from "../src/shared/recordings";
import { autoReviewFrom, decideAllDebrief, decideDebriefEvidence, decideDebriefStory, notYetReviewed, readDebriefReview, reviewDebrief, reviewIsCurrent, undoDebriefStory } from "./debrief-review";
import { headlessAgy } from "./question-agent";
import { draftRunning } from "./run-status";
import { resolveAgyExecutable } from "./terminal";

export function registerContentIpc(ctx: FeatureContext): void {
  // Debrief reviews (U134, #288): one at a time in the background, never during a running draft (U131's rule), so a
  // review doesn't compete with the application Agy is writing. Leaving the page doesn't stop them (U44).
  const changed = () => ctx.mainWindow()?.webContents.send("debrief-reviews:changed");
  const queue: string[] = [];
  let reviewing: string | null = null;
  const failed = new Map<string, string>();
  // The user-started catch-up (U174): the recordings it queued, and how many of them have finished.
  let catchUp: { paths: Set<string>; done: number } | null = null;
  const enqueue = (path: string) => { if (reviewing !== path && !queue.includes(path)) { queue.push(path); failed.delete(path); changed(); void next(); } };
  const next = async (): Promise<void> => {
    if (reviewing || !queue.length) return;
    const workspace = ctx.requireWorkspace();
    if (await draftRunning(workspace)) { setTimeout(() => void next(), 60_000); return; }
    const path = queue.shift()!;
    const agyPath = resolveAgyExecutable();
    if (!agyPath) { failed.set(path, "Agy isn't available, so it wasn't reviewed."); changed(); return void next(); }
    reviewing = path;
    changed();
    try {
      await reviewDebrief(workspace, path, Object.keys(await ctx.jobNames()), headlessAgy({ task: "reviews", agyPath, agyHome: await ctx.agyHomeFor(workspace), cwd: workspace, timeoutSeconds: 420, jsonSchema: DEBRIEF_REVIEW_JSON_SCHEMA }));
      await refreshInterviewBank(workspace).catch((error) => console.error("Interview bank refresh failed:", error));
    } catch (error) {
      console.error("Debrief review failed:", error);
      const reason = error instanceof Error ? error.message : String(error);
      failed.set(path, `The review didn't finish (${/print_timeout|didn't finish in time/i.test(reason) ? "Agy ran out of time" : /JSON|Unexpected token|invalid_type|ZodError|expected/i.test(reason) ? "Agy's reply wasn't in the review format" : reason.slice(0, 120)}). Try again.`);
    } finally {
      if (catchUp?.paths.has(path)) catchUp.done += 1;
      reviewing = null;
      changed();
      void next();
    }
  };
  ipcMain.handle("content:recordings", async () => {
    const workspace = ctx.requireWorkspace();
    const names = await ctx.jobNames();
    const recordings = await scanRecordings(workspace, Object.keys(names));
    // New debriefs added after automatic reviews began are reviewed on their own; older ones wait for Review.
    const from = await autoReviewFrom(workspace);
    for (const recording of recordings) {
      if ((recording.state === "new" || recording.state === "changed") && recording.addedAt > from && reviewableDebrief(recording, SHORT_RECORDING_WORDS) && !failed.has(recording.path) && !await reviewIsCurrent(workspace, recording.path)) enqueue(recording.path);
    }
    return { recordings, pending: await readPendingUpdate(workspace), seenAt: await recordingsSeenAt(workspace) };
  });
  // Each reviewable debrief with its review, or whether one is queued, running, failed, or not asked for yet.
  ipcMain.handle("content:debrief-reviews", async () => {
    const workspace = ctx.requireWorkspace();
    const out: Record<string, { review: DebriefReview | null; state: "done" | "queued" | "reviewing" | "failed" | "none"; message: string | null }> = {};
    for (const recording of await scanRecordings(workspace, Object.keys(await ctx.jobNames()))) {
      if (!reviewableDebrief(recording, SHORT_RECORDING_WORDS)) continue;
      const current = await reviewIsCurrent(workspace, recording.path);
      out[recording.path] = { review: current ? await readDebriefReview(workspace, recording.path) : null, state: reviewing === recording.path ? "reviewing" : queue.includes(recording.path) ? "queued" : failed.has(recording.path) ? "failed" : current ? "done" : "none", message: failed.get(recording.path) ?? null };
    }
    return out;
  });
  ipcMain.handle("content:review-debrief", async (_event, path: unknown) => { if (typeof path === "string") enqueue(path); });
  // "Review all not-yet-reviewed recordings": only on the user's click (U169), one at a time on the same queue.
  ipcMain.handle("content:review-all-debriefs", async () => {
    const workspace = ctx.requireWorkspace();
    const paths = (await notYetReviewed(workspace, await scanRecordings(workspace, Object.keys(await ctx.jobNames())), SHORT_RECORDING_WORDS)).filter((path) => path !== reviewing && !queue.includes(path));
    if (!catchUp || catchUp.done >= catchUp.paths.size) catchUp = { paths: new Set(), done: 0 };
    for (const path of paths) catchUp.paths.add(path);
    for (const path of paths) enqueue(path);
    return { queued: paths.length };
  });
  ipcMain.handle("content:catch-up", async () => catchUp && catchUp.paths.size ? { total: catchUp.paths.size, done: catchUp.done } : null);
  ipcMain.handle("content:decide-debrief-story", async (_event, path: unknown, id: unknown, accept: unknown) => {
    const result = await decideDebriefStory(ctx.requireWorkspace(), String(path), String(id), accept === true);
    changed();
    return result;
  });
  ipcMain.handle("content:undo-debrief-story", async (_event, path: unknown, id: unknown) => { await undoDebriefStory(ctx.requireWorkspace(), String(path), String(id)); changed(); });
  ipcMain.handle("content:decide-debrief-all", async (_event, path: unknown, accept: unknown) => {
    const result = await decideAllDebrief(ctx.requireWorkspace(), String(path), accept === true);
    if (accept === true && result.facts) void import("./profile-questions-ipc.js").then((module) => module.requestAnswerFiling()).catch(() => undefined);
    changed();
    return result;
  });
  ipcMain.handle("content:decide-debrief-evidence", async (_event, path: unknown, id: unknown, accept: unknown) => {
    const result = await decideDebriefEvidence(ctx.requireWorkspace(), String(path), String(id), accept === true);
    if (result.queued) void import("./profile-questions-ipc.js").then((module) => module.requestAnswerFiling()).catch(() => undefined);
    changed();
    return result;
  });
  ipcMain.handle("content:mark-seen", async () => markRecordingsSeen(ctx.requireWorkspace()));
  // What waits to be read or accepted, counted once for every page (#424).
  ipcMain.handle("content:waiting", async () => contentWaiting(ctx.requireWorkspace(), Object.keys(await ctx.jobNames())));
  // Recordings added from Interviews → Your content: a file dialog, or paths of dropped files (electron/recording-import.ts).
  const kindOf = (kind: unknown): RecordingKind => kind === "practice" ? "practice" : "interview";
  const jobOf = (jobId: unknown): string | null => typeof jobId === "string" && /^[a-z0-9][a-z0-9-]*$/.test(jobId) ? jobId : null;
  ipcMain.handle("content:add-recordings", async (_event, kind: unknown, jobId: unknown) => {
    const window = ctx.mainWindow();
    if (!window) throw new Error("The Sensei window is not ready.");
    const result = await dialog.showOpenDialog(window, { title: kind === "practice" ? "Add practice interviews" : "Add interview recordings or notes", properties: ["openFile", "multiSelections"], filters: [{ name: "Transcripts and notes", extensions: RECORDING_EXTENSIONS.map((extension) => extension.slice(1)) }] });
    if (result.canceled || !result.filePaths.length) return { added: [], skipped: [] };
    return importRecordings(ctx.requireWorkspace(), result.filePaths, kindOf(kind), jobOf(jobId));
  });
  ipcMain.handle("content:import-recording-paths", async (_event, paths: unknown, kind: unknown, jobId: unknown) => {
    if (!Array.isArray(paths) || paths.length > 50 || paths.some((path) => typeof path !== "string" || !path)) throw new Error("Choose up to 50 files.");
    return importRecordings(ctx.requireWorkspace(), paths as string[], kindOf(kind), jobOf(jobId));
  });
  ipcMain.handle("content:import-recording-text", async (_event, text: unknown, kind: unknown, jobId: unknown, stage: unknown) => importRecordingText(ctx.requireWorkspace(), typeof text === "string" ? text : "", kindOf(kind), jobOf(jobId), new Date(), typeof stage === "string" ? stage.slice(0, 40) : null));
  ipcMain.handle("content:review-update", async () => reviewUpdate(ctx.requireWorkspace()));
  ipcMain.handle("content:finish-update", async (_event, keepOld: unknown) => finishUpdate(ctx.requireWorkspace(), Array.isArray(keepOld) ? keepOld.filter((item): item is string => typeof item === "string") : []));
  ipcMain.handle("content:undo-update", async () => undoUpdate(ctx.requireWorkspace()));
  ipcMain.handle("content:skip", async (_event, paths: unknown) => skipRecordings(ctx.requireWorkspace(), Array.isArray(paths) ? paths.filter((path): path is string => typeof path === "string") : []));
}
