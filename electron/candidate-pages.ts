// Recruiter Edition: which candidate each window was opened for, and changing the open candidate safely (#717).
// Every call from a page goes through one wrapper around ipcMain.handle, so no handler has to check for itself:
//   - A page works only on the candidate it was loaded with. After a switch it is refused until it reloads, so text on
//     one candidate's screen is never written into another's folder. This holds for every window, not only the main one.
//   - A change of candidate waits for the calls under way (a save, a posting being read, a PDF, Agy starting), so each
//     finishes in the folder it started in. Work that takes too long stops the change instead.
import type { IpcMain, IpcMainInvokeEvent } from "electron";

export const OTHER_CANDIDATE = "This window shows another candidate, so nothing was changed. Open that candidate again first.";
export const STILL_WORKING = "This candidate's work is still being read or saved. Try again in a moment.";

/** Calls that change which candidate is open. They run through `change` themselves. */
const CHANGES = new Set(["candidates:switch", "candidates:add", "candidates:show-all", "candidates:delete", "candidates:set-status"]);
/** Calls that never touch the open candidate's folder: the app's own, the candidate list, and the posting library. */
const NOT_THE_CANDIDATES = new Set([
  "app:copy-text", "app:check-update", "app:open-release", "app:browser", "app:set-browser", "agy:install",
  "recruiter:settings", "candidates:state", "candidates:next-queued", "candidates:busy", "candidates:choose-files", "candidates:export",
  "library:list", "library:suggest", "library:stage-link", "library:stage-paste", "library:set-company", "pipeline:list",
]);

type Handler = (event: IpcMainInvokeEvent, ...args: never[]) => unknown;
export type CandidatePages = {
  /** Runs `work`, which may open another candidate, once nothing is under way for the open one. Refuses with the busy reason. */
  change: <T>(work: () => Promise<T>) => Promise<T>;
};

export function guardCandidatePages(ipc: Pick<IpcMain, "handle" | "on">, options: {
  /** The open candidate's folder, or undefined when none is open. */
  openFolder: () => string | undefined;
  /** Why the open candidate can't be left (a job running), or null. */
  busyReason: () => Promise<string | null>;
  waitMs?: number;
  /** How long it must stay quiet: a page saves some things in steps, one call after another. */
  quietMs?: number;
}): CandidatePages {
  const { waitMs = 8_000, quietMs = 60 } = options;
  const pages = new Map<number, string | undefined>();
  const underWay = new Set<Promise<unknown>>();
  let changing = false;
  /** Set while the folder itself changes: new calls wait for the end of it. */
  let moving: Promise<void> | null = null;

  // The preload script says so as each page loads, before the page can call anything.
  ipc.on("page:opened", (event) => {
    const { sender } = event;
    const note = () => { pages.set(sender.id, options.openFolder()); };
    if (moving) void moving.then(note); else note();
    sender.once("destroyed", () => pages.delete(sender.id));
  });

  const handle = ipc.handle.bind(ipc) as (channel: string, handler: Handler) => void;
  ipc.handle = ((channel: string, handler: Handler) => handle(channel, async (event, ...args) => {
    if (CHANGES.has(channel)) return handler(event, ...args);
    if (moving) await moving;
    if (NOT_THE_CANDIDATES.has(channel)) return handler(event, ...args);
    if (!pages.has(event.sender.id) || pages.get(event.sender.id) !== options.openFolder()) throw new Error(OTHER_CANDIDATE);
    const call = Promise.resolve().then(() => handler(event, ...args));
    underWay.add(call);
    try { return await call; } finally { underWay.delete(call); }
  })) as IpcMain["handle"];

  const pause = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));
  async function untilQuiet(): Promise<void> {
    const end = Date.now() + waitMs;
    for (;;) {
      if (underWay.size) await Promise.race([Promise.allSettled([...underWay]), pause(Math.max(0, end - Date.now()))]);
      else {
        await pause(quietMs);
        if (!underWay.size) return;
      }
      if (Date.now() >= end && underWay.size) throw new Error(STILL_WORKING);
    }
  }

  return {
    async change(work) {
      if (changing) throw new Error("Another candidate is being opened. Try again in a moment.");
      changing = true;
      let moved = () => {};
      try {
        const refuseWhenBusy = async () => { const busy = await options.busyReason(); if (busy) throw new Error(busy); };
        await refuseWhenBusy();
        for (;;) {
          await untilQuiet();
          // What just finished may have started a job.
          await refuseWhenBusy();
          if (!underWay.size) break;
        }
        moving = new Promise<void>((done) => { moved = done; });
        return await work();
      } finally {
        changing = false;
        moving = null;
        moved();
      }
    },
  };
}
