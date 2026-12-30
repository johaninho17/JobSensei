// Profile → Tailor (#836): one type at a time; electron/tailor.ts owns what is made.
import { app, ipcMain } from "electron";
import { writeSenseiLauncher } from "./agy-home";
import type { FeatureContext } from "./feature-context";
import { tailoredSets, tailorTo } from "./tailor";
import { resolveAgyExecutable } from "./terminal";

export function registerTailorIpc(ctx: FeatureContext): void {
  let running: { typeId: string; stop: AbortController } | null = null;
  ipcMain.handle("tailor:state", async () => ({ running: running?.typeId ?? null, made: await tailoredSets(ctx.requireWorkspace()) }));
  ipcMain.handle("tailor:stop", () => { running?.stop.abort(); });
  ipcMain.handle("tailor:run", async (_event, typeId: unknown) => {
    if (running) return { error: "Another version is being made. Wait for it or stop it." };
    const mine = running = { typeId: String(typeId), stop: new AbortController() };
    try {
      const agyPath = resolveAgyExecutable();
      if (!agyPath) throw new Error("Agy isn't installed yet. Profile → Setup installs it.");
      const workspace = ctx.requireWorkspace();
      const agyHome = await ctx.agyHomeFor(workspace);
      await writeSenseiLauncher(agyHome, { appRoot: ctx.appRoot(), packaged: app.isPackaged, runtimePath: process.execPath });
      await tailorTo({ workspace, typeId: mine.typeId, agyPath, agyHome, signal: mine.stop.signal });
      return { error: null };
    } catch (error) {
      return { error: mine.stop.signal.aborted ? null : error instanceof Error ? error.message : String(error) };
    } finally { running = null; }
  });
}
