import { z } from "zod";

/** Content waiting to be read or accepted (#424): owner `electron/content-waiting.ts`. */
export const contentWaitingSchema = z.object({
  /** Career files with no evidence rows yet (Your facts → Read new files). */
  careerFiles: z.number().int().min(0),
  /** Evidence a mock review proposed that the user hasn't accepted or refused (recordings file on their own, U203). */
  findings: z.number().int().min(0),
});
export type ContentWaiting = z.infer<typeof contentWaitingSchema>;

export const NO_CONTENT_WAITING: ContentWaiting = { careerFiles: 0, findings: 0 };

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;

/** One line naming what waits, or null when nothing does: "9 career files and 6 mock findings to approve". */
export function contentWaitingLine(waiting: ContentWaiting): string | null {
  const parts = [
    waiting.careerFiles ? plural(waiting.careerFiles, "career file") : null,
    waiting.findings ? `${plural(waiting.findings, "mock finding")} to approve` : null,
  ].filter((part): part is string => Boolean(part));
  if (!parts.length) return null;
  return parts.length === 1 ? parts[0]! : `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`;
}
