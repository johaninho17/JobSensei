// A stand-in for Playwright, so tests/drive-start.test.ts runs scripts/drive-app.mjs itself without an app (#655).
// NODE_OPTIONS="--import <this file>"; FAKE_STARTS holds what the main process prints at each start, FAKE_COUNT counts them.
import { appendFileSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { register } from "node:module";
import { join } from "node:path";

register(`data:text/javascript,${encodeURIComponent(`export const resolve = (specifier, context, next) => specifier === "playwright-core" ? { url: ${JSON.stringify(import.meta.url + "?fake")}, shortCircuit: true } : next(specifier, context);`)}`);

export const _electron = {
  async launch({ env }) {
    appendFileSync(process.env.FAKE_COUNT, "x");
    const log = JSON.parse(process.env.FAKE_STARTS)[readFileSync(process.env.FAKE_COUNT, "utf8").length - 1] ?? "";
    // As electron/main.ts does: the Recruiter Edition saves its folder before the candidate is opened, the app after.
    if (!log || env.JOBSENSEI_EDITION === "recruiter") {
      mkdirSync(env.SENSEI_USER_DATA, { recursive: true });
      writeFileSync(join(env.SENSEI_USER_DATA, "settings.json"), JSON.stringify({ workspacePath: env.SENSEI_WORKSPACE }));
    }
    const stream = { on: (_event, listen) => { if (log) listen(log); } };
    const page = { waitForLoadState: async () => {}, waitForTimeout: async () => {}, on: () => {} };
    return {
      process: () => ({ stderr: stream, stdout: { on: () => {} }, kill: () => {} }),
      evaluate: async (_work, value) => typeof value === "string" ? join(env.HOME, ".local", "bin", "agy") : undefined,
      firstWindow: async () => page,
      close: async () => {},
    };
  },
};
