import { z } from "zod";

/** Content waiting to be read or accepted (#424): owner `electron/content-waiting.ts`. */
export const contentWaitingSchema = z.object({
  /** Recordings worth reading that aren't read into the career files yet (short ones left out). */
  recordings: z.number().int().min(0),
  /** Career files with no evidence rows yet (Profile → Read new files). */
  careerFiles: z.number().int().min(0),
  /** Evidence a debrief or mock review proposed that the user hasn't accepted or refused. */
  findings: z.number().int().min(0),
  /** When the oldest unread recording was added (ISO), or null. */
  oldestRecording: z.string().nullable(),
});
export type ContentWaiting = z.infer<typeof contentWaitingSchema>;

export const NO_CONTENT_WAITING: ContentWaiting = { recordings: 0, careerFiles: 0, findings: 0, oldestRecording: null };

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;

/** One line naming what waits, or null when nothing does: "12 recordings, 9 career files, and 6 review findings". */
export function contentWaitingLine(waiting: ContentWaiting): string | null {
  const parts = [
    waiting.recordings ? plural(waiting.recordings, "recording") : null,
    waiting.careerFiles ? plural(waiting.careerFiles, "career file") : null,
    waiting.findings ? plural(waiting.findings, "review finding") : null,
  ].filter((part): part is string => Boolean(part));
  if (!parts.length) return null;
  return parts.length === 1 ? parts[0]! : `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`;
}
