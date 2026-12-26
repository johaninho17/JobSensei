// How much waits for a look on each drafted job, counted as its page counts it. Reading them checks the whole application, so only drafts that are
// not sent are read, three at a time, and once per version of the job; the numbers stay for the session.
import { useEffect, useRef, type SetStateAction } from "react";
import { toCheck } from "../shared/job-lines";
import type { JobFolderSummary } from "../shared/schemas";
import { isArchived, readyToSend } from "../shared/tracker";
import type { OpenLines } from "./jobs-list";
import { readSession, useUiState, writeSession } from "./ui-state";

const READ = "jobs:lines-read";
const AT_ONCE = 3;

export function useOpenLines(jobs: JobFolderSummary[]): [OpenLines, (next: SetStateAction<OpenLines>) => void] {
  const [lines, setLines] = useUiState<OpenLines>("jobs:lines", {});
  const live = useRef(true);
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);
  useEffect(() => {
    const read = readSession<Record<string, string>>(READ) ?? {};
    const left = jobs.filter((job) => readyToSend(job) && !isArchived(job) && read[job.id] !== job.modifiedAt);
    if (!left.length) return;
    writeSession(READ, { ...read, ...Object.fromEntries(left.map((job) => [job.id, job.modifiedAt])) });
    const next = async (): Promise<void> => {
      const job = left.shift();
      if (!job) return;
      // Left the page: the rest is read when it is opened again.
      if (!live.current) { forget([job, ...left.splice(0)]); return; }
      // A job the check can't read has no flagged lines to name; its page says what is wrong with it.
      const open = await window.sensei.jobs.lines(job.id).then((found) => found.sent ? 0 : toCheck(found.resume) + toCheck(found.letter), () => 0);
      setLines((current) => current[job.id] === open ? current : { ...current, [job.id]: open });
      return next();
    };
    for (let index = 0; index < AT_ONCE; index += 1) void next();
  }, [jobs]);
  return [lines, setLines];
}

function forget(jobs: JobFolderSummary[]): void {
  const read = { ...(readSession<Record<string, string>>(READ) ?? {}) };
  for (const job of jobs) delete read[job.id];
  writeSession(READ, read);
}
