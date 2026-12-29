// The job page's two texts (U229): reading them, the choices on a line, and asking Agy to change one.
import { ipcMain } from "electron";
import { z } from "zod";
import type { FeatureContext } from "./feature-context";
import { addPostingToJob } from "./jd-fetch";
import { chooseLine, jobLinesFor, keepPart, linesOpened } from "./job-lines";
import { LINE_SCHEMA, LineWriter } from "./line-writer";
import { headlessAgy } from "./headless-agy";
import { invalidateSearchIndex } from "./search";
import { resolveAgyExecutable } from "./terminal";

const documentSchema = z.enum(["resume", "letter"]);
const choiceSchema = z.object({ document: documentSchema, id: z.string().nullable(), line: z.string().min(1), choice: z.enum(["keep", "back", "undoAgy", "useAgy", "takeOut", "reword", "putIn", "oldWords"]), text: z.string().max(4000).optional() });

export function registerJobLinesIpc(ctx: FeatureContext): void {
  const writer = new LineWriter(async (workspace) => {
    const agyPath = resolveAgyExecutable();
    if (!agyPath) throw new Error("Agy isn't installed.");
    return headlessAgy({ task: "answers", agyPath, agyHome: await ctx.agyHomeFor(workspace), cwd: workspace, timeoutSeconds: 240, jsonSchema: LINE_SCHEMA });
  }, (jobId) => ctx.mainWindow()?.webContents.send("jobs:lines-changed", jobId));

  ipcMain.handle("jobs:lines", async (_event, jobId: unknown) => jobLinesFor(ctx.requireWorkspace(), String(jobId), writer.running));
  ipcMain.handle("jobs:line-choice", async (_event, jobId: unknown, input: unknown) => {
    const workspace = ctx.requireWorkspace();
    await chooseLine(workspace, String(jobId), choiceSchema.parse(input));
    invalidateSearchIndex(workspace);
    return jobLinesFor(workspace, String(jobId), writer.running);
  });
  ipcMain.handle("jobs:keep-part", async (_event, jobId: unknown, document: unknown, part: unknown) => {
    const workspace = ctx.requireWorkspace();
    await keepPart(workspace, String(jobId), documentSchema.parse(document), String(part));
    return jobLinesFor(workspace, String(jobId), writer.running);
  });
  ipcMain.handle("jobs:lines-opened", async (_event, jobId: unknown, texts: unknown) => linesOpened(ctx.requireWorkspace(), String(jobId), z.array(z.string()).max(500).parse(texts)));
  ipcMain.handle("jobs:ask-line", async (_event, jobId: unknown, document: unknown, line: unknown, words: unknown) => writer.ask(ctx.requireWorkspace(), String(jobId), documentSchema.parse(document), String(line), String(words)));
  ipcMain.handle("jobs:stop-line", async (_event, jobId: unknown, id: unknown) => writer.stop(ctx.requireWorkspace(), String(jobId), String(id)));
  ipcMain.handle("jobs:add-posting", async (_event, jobId: unknown, text: unknown, html: unknown) => {
    const workspace = ctx.requireWorkspace();
    await addPostingToJob(workspace, String(jobId), text, typeof html === "string" ? html : undefined);
    invalidateSearchIndex(workspace);
  });
}
