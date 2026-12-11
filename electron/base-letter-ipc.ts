// The base letter written for a candidate who has none (#469): asked by the queue before the first draft, and by
// Settings → Cover letter. One write at a time; electron/base-letter-writer.ts owns what is written.
import { ipcMain } from "electron";
import { BASE_LETTER_SCHEMA, baseLetterStatus, writeBaseLetter } from "./base-letter-writer";
import type { FeatureContext } from "./feature-context";
import { headlessAgy } from "./question-agent";
import { resolveAgyExecutable } from "./terminal";

export function registerBaseLetterIpc(ctx: FeatureContext): void {
  let writing: Promise<{ path: string | null; error: string | null }> | null = null;
  ipcMain.handle("base-letter:status", async () => baseLetterStatus(ctx.requireWorkspace()));
  ipcMain.handle("base-letter:write", async () => {
    writing ??= (async () => {
      try {
        const agyPath = resolveAgyExecutable();
        if (!agyPath) throw new Error("Agy isn't installed, so the base letter can't be written.");
        const workspace = ctx.requireWorkspace();
        const runner = headlessAgy({ task: "application", agyPath, agyHome: await ctx.agyHomeFor(workspace), cwd: workspace, timeoutSeconds: 300, jsonSchema: BASE_LETTER_SCHEMA });
        const written = await writeBaseLetter(workspace, runner);
        return { path: written?.path ?? null, error: null };
      } catch (error) {
        return { path: null, error: error instanceof Error ? error.message : String(error) };
      }
    })().finally(() => { writing = null; });
    return writing;
  });
}
