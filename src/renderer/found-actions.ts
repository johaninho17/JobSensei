// What a found job (a match of the job search) can do, in Jobs and behind it, and what the toast says.

type FoundApi = { saveJob: (id: string) => Promise<unknown> };

const count = (n: number) => `${n} job${n === 1 ? "" : "s"}`;

/** Saves found jobs to Jobs as Saved (no Agy). Returns the toast text. */
export async function saveFound(ids: string[], api: FoundApi = window.sensei.jobSearch): Promise<string> {
  for (const id of ids) await api.saveJob(id);
  return `Saved ${count(ids.length)} to Jobs.`;
}

/** Sends found jobs to the application queue. `queue` returns how many jobs are ahead. Returns the toast text. */
export async function draftFound(ids: string[], queue: (id: string) => Promise<number>): Promise<string> {
  let ahead = 0;
  for (const id of ids) ahead = await queue(id);
  return `Sent ${count(ids.length)} for drafts${ahead ? ` (${ahead} ahead in the queue)` : ""}.`;
}

/** A queue or IPC error as the user should read it. */
export function foundError(reason: unknown): string {
  return reason instanceof Error ? reason.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, "") : String(reason);
}
