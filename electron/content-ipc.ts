// Interview content refresh IPC. Loaded only when the edition has `features.contentRefresh` (src/shared/edition.ts).
import { contentWaiting } from "./content-waiting";
import { RECORDING_EXTENSIONS, importRecordingText, importRecordings } from "./recording-import";
import type { RecordingKind } from "../src/shared/recordings";
import { dialog, ipcMain } from "electron";
import { watch, type FSWatcher } from "node:fs";
import { assertInsideWorkspace, workspaceFile } from "./workspace";
import { asRecordingJob, linkRecordings, markRecordingsSeen, scanRecordings, skipRecordings } from "./content-refresh";
import type { FeatureContext } from "./feature-context";
import { DEBRIEF_REVIEW_JSON_SCHEMA, reviewableDebrief, type DebriefReview } from "../src/shared/debrief-review";
import { SHORT_RECORDING_WORDS, recordingLabel } from "../src/shared/recordings";
import { listJobFolders } from "./job-folders";
import { readDebriefReview, reviewIsCurrent, undoRecording } from "./debrief-review";
import { readCandidateProfile } from "./candidate-profile";
import { quotaSpent } from "./agy-usage";
import { headlessAgy } from "./headless-agy";
import { draftRunning } from "./run-status";
import { createRecordingReader } from "./review-queue";
import { getBetter } from "./get-better-read";
import { parseStoryBank } from "../src/shared/story-bank";
import { readTextFile } from "./persistence";
import { readStoryBank, saveStoryEdit, STORY_BANK_FILE } from "./story-bank-write";
import { storyUses } from "./story-usage";
import { z } from "zod";
import { resolveAgyExecutable } from "./terminal";

const storyEditSchema = z.object({ title: z.string().max(300), when: z.string().max(200), themes: z.array(z.string().max(200)).max(30), cues: z.array(z.string().max(1000)).max(40), shows: z.string().max(1000), framingLimit: z.string().max(2000) });

export function registerContentIpc(ctx: FeatureContext): void {
  // Recordings are read on their own (U203, U204): every reviewable recording with no review of the file as it is
  // now, oldest first, one at a time in the background, never during a running draft (U131's rule). The app looks when
  // it starts, when recordings are added, and when the debrief folder changes. Leaving the page doesn't stop them (U44).
  // A failed review (Agy out of time, out of quota) waits for the next app start or the user's Try again.
  const changed = () => ctx.mainWindow()?.webContents.send("debrief-reviews:changed");
  const workspaceOrNull = () => { try { return ctx.requireWorkspace(); } catch { return null; } };
  const reader = createRecordingReader({
    changed,
    workspace: workspaceOrNull,
    jobNames: () => ctx.jobNames(),
    draftRunning: (workspace) => draftRunning(workspace),
    runner: async (workspace) => {
      const agyPath = resolveAgyExecutable();
      if (!agyPath) throw new Error("Agy isn't on this computer yet. Open the Agy panel to get it.");
      return headlessAgy({ task: "reviews", agyPath, agyHome: await ctx.agyHomeFor(workspace), cwd: workspace, timeoutSeconds: 420, jsonSchema: DEBRIEF_REVIEW_JSON_SCHEMA });
    },
    quotaSpent: async (workspace) => {
      const agyPath = resolveAgyExecutable();
      return Boolean(agyPath) && quotaSpent("reviews", { workspace, agyPath: agyPath!, agyHome: await ctx.agyHomeFor(workspace) });
    },
    failure: (error) => {
      console.error("Debrief review failed:", error);
      const reason = error instanceof Error ? error.message : String(error);
      if (/^Agy isn't on this computer/.test(reason)) return reason;
      return `The review didn't finish (${/print_timeout|didn't finish in time/i.test(reason) ? "Agy ran out of time" : /JSON|Unexpected token|invalid_type|ZodError|expected/i.test(reason) ? "Agy's reply wasn't in the review format" : reason.slice(0, 120).replace(/\.$/, "")}).`;
    },
  });
  const queue = reader.queue;
  const enqueue = (path: string) => queue.enqueue(path);
  // Queues every recording not yet read, with no date limit; a failed one waits (see above).
  const sweep = async (): Promise<void> => {
    const workspace = await reader.sweep();
    if (workspace) watchFolder(workspace);
  };
  let watched: { workspace: string; watcher: FSWatcher } | null = null;
  let settle: ReturnType<typeof setTimeout> | undefined;
  const watchFolder = (workspace: string) => {
    if (watched?.workspace === workspace) return;
    watched?.watcher.close();
    watched = null;
    try {
      const watcher = watch(workspaceFile(workspace, "debrief"), { recursive: true }, () => { clearTimeout(settle); settle = setTimeout(() => void sweep().catch(() => undefined), 5_000); });
      watcher.on("error", () => { watcher.close(); if (watched?.watcher === watcher) watched = null; });
      watched = { workspace, watcher };
    } catch { /* no debrief folder yet: the next sweep tries again */ }
  };
  /** The recordings with a job to suggest for each unlinked one, and the candidate left out of who was in it (#730). */
  const scan = async (workspace: string) => {
    const jobs = await listJobFolders(workspace).catch(() => []);
    const self = (await readCandidateProfile(workspace).catch(() => null))?.identity.fullName ?? null;
    const recordings = await scanRecordings(workspace, jobs.map(asRecordingJob), self);
    return { jobs, recordings };
  };
  setTimeout(() => void sweep().catch((error) => console.error("Recording sweep failed:", error)), 15_000);
  ipcMain.handle("content:recordings", async () => {
    const workspace = ctx.requireWorkspace();
    const { recordings } = await scan(workspace);
    void sweep().catch(() => undefined);
    return { recordings };
  });
  // Each reviewable debrief with its review, or whether one is queued, running, failed, or not asked for yet.
  ipcMain.handle("content:debrief-reviews", async () => {
    const workspace = ctx.requireWorkspace();
    const { jobs, recordings } = await scan(workspace);
    const companies = new Map(jobs.map((job) => [job.id, job.company]));
    const out: Record<string, { label: string; date: string; review: DebriefReview | null; state: "done" | "queued" | "reviewing" | "failed" | "none"; message: string | null }> = {};
    for (const recording of recordings) {
      if (!reviewableDebrief(recording, SHORT_RECORDING_WORDS)) continue;
      const current = await reviewIsCurrent(workspace, recording.path);
      out[recording.path] = { label: recordingLabel(recording.path, companies.get(recording.jobId ?? "") ?? null, recording.jobId, recording.title), date: recording.date, review: current ? await readDebriefReview(workspace, recording.path) : null, state: queue.state(recording.path) ?? (current ? "done" : "none"), message: queue.failedMessage(recording.path) };
    }
    return out;
  });
  // The Get better list (U204), started from older interview files the first time.
  ipcMain.handle("content:get-better", async () => getBetter(ctx.requireWorkspace()));
  // Story titles by code, so Get better can name the stories its items cite (U207, display only).
  ipcMain.handle("content:story-titles", async () => {
    const workspace = ctx.requireWorkspace();
    const markdown = await readTextFile(assertInsideWorkspace(workspace, workspaceFile(workspace, STORY_BANK_FILE))).catch(() => "");
    return Object.fromEntries(parseStoryBank(markdown).filter((story) => story.title).map((story) => [story.id, story.title]));
  });
  // The Story bank page (#800): the file as it is, and where its stories were used. A change names the file it was made on.
  ipcMain.handle("content:story-bank", async () => {
    const workspace = ctx.requireWorkspace();
    return { markdown: await readStoryBank(workspace, STORY_BANK_FILE), uses: await storyUses(workspace, await ctx.jobNames().catch(() => ({}))) };
  });
  ipcMain.handle("content:save-story", async (_event, id: unknown, edit: unknown, expected: unknown) => {
    if (typeof id !== "string" || !/^S\d{1,5}$/.test(id) || typeof expected !== "string") throw new Error("Invalid story.");
    return saveStoryEdit(ctx.requireWorkspace(), id, storyEditSchema.parse(edit), expected);
  });
  // Try again on one recording (a failed review, or one Undo took back that the user wants read again).
  ipcMain.handle("content:review-debrief", async (_event, path: unknown) => { if (typeof path === "string") enqueue(path); });
  // Undo puts back what one recording changed (U204).
  ipcMain.handle("content:undo-recording", async (_event, path: unknown) => {
    await undoRecording(ctx.requireWorkspace(), String(path));
    changed();
  });
  ipcMain.handle("content:mark-seen", async () => markRecordingsSeen(ctx.requireWorkspace()));
  // What waits to be read or accepted, counted once for every page (#424).
  ipcMain.handle("content:waiting", async () => contentWaiting(ctx.requireWorkspace()));
  // Recordings added from Interviews → Your content: a file dialog, or paths of dropped files (electron/recording-import.ts).
  const kindOf = (kind: unknown): RecordingKind => kind === "practice" ? "practice" : "interview";
  const afterImport = <T>(result: T): T => { void sweep().catch(() => undefined); return result; };
  const jobOf = (jobId: unknown): string | null => typeof jobId === "string" && /^[a-z0-9][a-z0-9-]*$/.test(jobId) ? jobId : null;
  ipcMain.handle("content:add-recordings", async (_event, kind: unknown, jobId: unknown) => {
    const window = ctx.mainWindow();
    if (!window) throw new Error("The Sensei window is not ready.");
    const result = await dialog.showOpenDialog(window, { title: kind === "practice" ? "Add practice interviews" : "Add interview recordings or notes", properties: ["openFile", "multiSelections"], filters: [{ name: "Transcripts and notes", extensions: RECORDING_EXTENSIONS.map((extension) => extension.slice(1)) }] });
    if (result.canceled || !result.filePaths.length) return { added: [], skipped: [] };
    return afterImport(await importRecordings(ctx.requireWorkspace(), result.filePaths, kindOf(kind), jobOf(jobId)));
  });
  ipcMain.handle("content:import-recording-paths", async (_event, paths: unknown, kind: unknown, jobId: unknown) => {
    if (!Array.isArray(paths) || paths.length > 50 || paths.some((path) => typeof path !== "string" || !path)) throw new Error("Choose up to 50 files.");
    return afterImport(await importRecordings(ctx.requireWorkspace(), paths as string[], kindOf(kind), jobOf(jobId)));
  });
  ipcMain.handle("content:import-recording-text", async (_event, text: unknown, kind: unknown, jobId: unknown, stage: unknown) => afterImport(await importRecordingText(ctx.requireWorkspace(), typeof text === "string" ? text : "", kindOf(kind), jobOf(jobId), new Date(), typeof stage === "string" ? stage.slice(0, 40) : null)));
  // The user's yes to a suggested job, or another choice (#730); null is "none". The file keeps its name.
  ipcMain.handle("content:link-recording", async (_event, path: unknown, jobId: unknown) => {
    const workspace = ctx.requireWorkspace();
    const job = jobOf(jobId);
    if (typeof path !== "string" || (jobId !== null && !(job && (await listJobFolders(workspace)).some((entry) => entry.id === job)))) throw new Error("That job isn't there any more.");
    await linkRecordings(workspace, [path], job, job === null);
    changed();
  });
  ipcMain.handle("content:skip", async (_event, paths: unknown) => skipRecordings(ctx.requireWorkspace(), Array.isArray(paths) ? paths.filter((path): path is string => typeof path === "string") : []));
}
