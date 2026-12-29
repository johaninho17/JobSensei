// What a past conversation with Agy was about, as facts a person recognizes: which job, and what was done (#801). Read
// from the requests in it (electron/agy-conversations.ts). The app's own wording is known: job-actions.ts, job-queue.ts,
// InterviewView.tsx and agy-actions.ts write these requests, and tests/agy-conversation-words.test.ts builds them there.
// One conversation often holds several jobs of the queue in a row, so it gives one line per job and thing done.
import { backgroundPrompt, backgroundSays } from "./agy-prompts";
import { jobCompany, jobLabel } from "./job-company";
import type { AgyConversationSummary, JobQueueItem } from "./schemas";

/** One request of a conversation: how it names its job, and what it asked for. */
export type ConversationRequest = {
  /** The job by its ID; for one just added, its link, or its paste ID. */
  jobId: string | null; link: string | null; pasteId: string | null;
  /** The job's name as the request says it, for a job that is gone. */
  named: string | null;
  /** What was asked, in plain words, never as done: a draft can fail; null for the person's own message. */
  did: string | null;
  /** The message itself, without the job ID. */
  words: string;
};
type NamedJob = { id: string; name: string; company: string | null; title: string | null; role?: { source?: string | null } | null };
type QueuedJob = Pick<JobQueueItem, "id" | "jobId">;

/** A round's name at the end of a request; a name the person gave a round is not guessed. */
const ROUND = /\b(recruiter|hiring manager|technical|onsite|team panel|final panel|executive) interview$|\b(practical evaluation|technical challenge|take-home practice)$/i;
const round = (text: string) => `the ${text.match(ROUND)?.[0].toLowerCase() ?? "interview"}`;
const before = (text: string, end: RegExp) => text.replace(end, "").trim() || null;

/** The app's requests about a job, without their job ID. The first that fits counts. */
const REQUESTS: Array<[RegExp, (subject: string) => { did: string; named: string | null }]> = [
  [/^Draft the application for (.+) again$/, (subject) => ({ did: "Draft the application again", named: subject })],
  [/^Draft the application for (.+)$/, (subject) => ({ did: "Draft the application", named: subject })],
  [/^Start (.+) mock$/, (subject) => ({ did: `Practice ${round(subject)}`, named: before(subject, ROUND) })],
  [/^Refresh (.+) interview prep with current research$/, (subject) => ({ did: `Update the research for ${round(`${subject} interview`)}`, named: null })],
  [/^Prepare (.+) next interview round$/, (subject) => ({ did: "Prepare the next interview", named: subject })],
  [/^Prepare (.+)$/, (subject) => ({ did: `Prepare ${round(subject)}`, named: ROUND.test(subject) ? before(subject, ROUND) : null })],
  [/^(.+) technical challenge$/, (subject) => ({ did: "Prepare the technical challenge", named: subject })],
  [/^(.+) debrief$/, (subject) => ({ did: "Look at the interview", named: subject })],
  [/^Evaluate (.+) application$/, (subject) => ({ did: "Evaluate the application", named: subject })],
  [/^(.+) cover letter$/, (subject) => ({ did: "Look at the cover letter", named: subject })],
  [/^(.+) resume$/, (subject) => ({ did: "Look at the resume", named: subject })],
];

export function conversationRequest(prompt: string): ConversationRequest {
  const text = prompt.replace(/\s+/g, " ").trim();
  const jobId = text.match(/\(job:\s*([^\s()]+)\)/)?.[1] ?? null;
  const own = text.replace(/\s*\(job:[^)]*\)/, "").trim();
  const words = own.length > 140 ? `${own.slice(0, 139)}…` : own;
  const plain = { jobId, link: null, pasteId: null, named: null, did: null, words };
  const background = backgroundPrompt(prompt);
  if (background) return { ...plain, did: backgroundSays(background), named: background === "questions" ? text.match(/written questions on their application for (.+?)\. Reply with JSON only/)?.[1] ?? null : null };
  const pasted = text.match(/^Evaluate the job description I pasted \(paste ID (paste-[a-z0-9-]+)(?:: (.*?))?\) and draft the application/);
  if (pasted) return { ...plain, pasteId: pasted[1]!, named: pasted[2] ?? null, did: "Draft the application" };
  const link = text.match(/^Evaluate this job and draft the application: (\S+)/)?.[1];
  if (link) return { ...plain, link, did: "Draft the application" };
  if (text === "Edit my story bank") return { ...plain, did: "Edit the story bank" };
  // Only the app ends a request with the job's ID; the same words inside a person's own message are theirs.
  if (jobId && /\(job:\s*[^\s()]+\)$/.test(text)) {
    for (const [form, say] of REQUESTS) {
      const subject = own.match(form)?.[1];
      if (subject) return { ...plain, ...say(subject) };
    }
  }
  return plain;
}

/** The requests worth keeping for the list: the first one, and every one that names a job or that the app knows. */
export const requestsToShow = (prompts: string[]): ConversationRequest[] => prompts.map(conversationRequest).filter((request, at) => at === 0 || request.did !== null || request.jobId !== null);

function jobOf<Job extends NamedJob>(request: ConversationRequest, jobs: Job[], queue: QueuedJob[]): Job | null {
  const id = request.jobId ?? (request.pasteId ? queue.find((item) => item.id === request.pasteId)?.jobId : null);
  if (id) return jobs.find((job) => job.id === id) ?? null;
  if (request.link) return jobs.find((job) => job.role?.source === request.link) ?? null;
  // By name only when one job has it: two postings of a role are never taken for each other.
  const same = request.named ? jobs.filter((job) => jobLabel(job) === request.named) : [];
  return same.length === 1 ? same[0]! : null;
}

export type ConversationLine = {
  jobId: string | null;
  /** The job's company; null when no job is known, or when only the request's own words name it. */
  company: string | null;
  /** The role, or for a job that is gone its name as the request says it. Both null: "No job". */
  role: string | null;
  what: string;
  /** `what` is the person's own message, not something the app knows. */
  own: boolean;
};

/** What a conversation held: a line per job and thing done, the latest first, since resuming goes on from there. */
export function conversationLines(entry: Pick<AgyConversationSummary, "requests">, jobs: NamedJob[], queue: QueuedJob[] = []): ConversationLine[] {
  const lines = entry.requests.map((request): ConversationLine => {
    const job = jobOf(request, jobs, queue);
    return { jobId: job?.id ?? null, company: job ? jobCompany(job) : null, role: job ? job.title : request.named ?? request.link, what: request.did ?? request.words, own: request.did === null };
  }).reverse();
  const key = (line: ConversationLine) => JSON.stringify([line.jobId, line.role, line.what]);
  return lines.filter((line, at) => lines.findIndex((other) => key(other) === key(line)) === at);
}

const newestFirst = (list: AgyConversationSummary[]) => [...list].sort((left, right) => right.lastUsedAt.localeCompare(left.lastUsedAt));

/** The person's own conversations and the app's background runs, each newest first. Every one is in exactly one of them. */
export function splitConversations(list: AgyConversationSummary[]): { own: AgyConversationSummary[]; background: AgyConversationSummary[] } {
  const sorted = newestFirst(list);
  return { own: sorted.filter((entry) => !entry.background), background: sorted.filter((entry) => entry.background) };
}

/** The person's last conversation about a job; the app's background runs are not offered. */
export function lastConversationOf(jobId: string, list: AgyConversationSummary[], jobs: NamedJob[], queue: QueuedJob[] = []): AgyConversationSummary | null {
  return splitConversations(list).own.find((entry) => entry.requests.some((request) => jobOf(request, jobs, queue)?.id === jobId)) ?? null;
}
