// #801: a past conversation is recognized without opening it (which job, what was done), the app's background runs stand
// apart, and a job knows its last conversation. Requests come from the code that sends them; companies are made up.
import { readFile, rm } from "node:fs/promises";
import { afterEach, describe, expect, it } from "vitest";
import { listConversations, markOpened } from "../electron/agy-conversations";
import { draftPrompt } from "../electron/draft-run";
import { buildJobActions } from "../src/renderer/job-actions";
import { buildAgyActions } from "../src/shared/agy-actions";
import { conversationLines, conversationRequest, lastConversationOf, requestsToShow, splitConversations } from "../src/shared/agy-conversation-words";
import { promptOpening } from "../src/shared/agy-prompts";
import { pastedJdPrompt, queuePrompt } from "../src/shared/job-queue";
import { jobFolderSummarySchema, type AgyConversationSummary } from "../src/shared/schemas";
import { agyStore } from "./agy-store";

const temps: string[] = [];
afterEach(async () => { await Promise.all(temps.splice(0).map((dir) => rm(dir, { recursive: true, force: true }))); });

const job = (id: string, company: string | null, title: string, source: string | null = null) => ({ id, name: id, company, title, role: { source } });
const harbor = job("harbor-pine-clinic-nurse", "Harbor Pine", "Clinic Nurse");
const quarry = job("quarry-lane-buyer", "Quarry Lane", "Buyer", "https://jobs.example.com/quarry/7");
const jobs = [harbor, quarry];
const conversation = (id: string, day: number, prompts: string[], background = false): AgyConversationSummary => ({
  id, prompt: prompts[0] ?? "", jobId: null, requests: requestsToShow(prompts), startedAt: "2026-12-01T08:00:00.000Z", lastUsedAt: `2026-12-${String(day).padStart(2, "0")}T09:00:00.000Z`, background, says: null,
});
const facts = (prompts: string[], queue: Array<{ id: string; jobId: string | null }> = []) => conversationLines({ requests: requestsToShow(prompts) }, jobs, queue).map((line) => [line.company, line.role, line.what]);
const did = (prompt: string) => conversationRequest(prompt).did;

describe("what a conversation was about", () => {
  it("names the job and what was done, for every request the job's own buttons send", () => {
    const summary = jobFolderSummarySchema.parse({ id: harbor.id, name: harbor.id, relativePath: `jobs/${harbor.id}`, artifactCount: 0, company: harbor.company, title: harbor.title, createdAt: "2026-12-01T08:00:00.000Z", modifiedAt: "2026-12-01T08:00:00.000Z" });
    const actions = buildJobActions(summary, null, { publicResumePath: "resume.md" } as never);
    expect(actions.length).toBeGreaterThan(8);
    for (const action of actions) {
      const request = conversationRequest(action.prompt);
      expect(request.did, action.prompt).not.toBeNull();
      expect(request.jobId).toBe(harbor.id);
      expect(request.named, action.prompt).toBe("Harbor Pine Clinic Nurse");
    }
    const said = Object.fromEntries(actions.map((action) => [action.id, did(action.prompt)]));
    expect(said).toMatchObject({
      "draft-application": "Draft the application", "recruiter-interview": "Prepare the recruiter interview", "technical-challenge": "Prepare the technical challenge",
      "review-resume": "Look at the resume", "review-cover-letter": "Look at the cover letter", "evaluate-application": "Evaluate the application",
    });
    expect(did("Start Harbor Pine Clinic Nurse recruiter interview mock (job: x)")).toBe("Practice the recruiter interview");
    expect(did("Refresh Harbor Pine Clinic Nurse Recruiter interview prep with current research (job: x)")).toBe("Update the research for the recruiter interview");
    expect(did("Prepare Harbor Pine Clinic Nurse Meet the owner interview (job: x)")).toBe("Prepare the interview");
    expect(did(buildAgyActions({ features: { interviews: true, contentRefresh: true, jobSearch: false }, searchRunning: false }).flatMap((action) => action.run.kind === "prompt" ? [action.run.text] : [])[0]!)).toBe("Edit the story bank");
  });

  it("finds the job of a pasted posting and of a link", () => {
    expect(facts([draftPrompt(harbor.id, harbor.company, harbor.title)])).toEqual([["Harbor Pine", "Clinic Nurse", "Draft the application"]]);
    expect(facts([pastedJdPrompt("paste-abc-1", "Harbor Pine, Clinic Nurse")], [{ id: "paste-abc-1", jobId: harbor.id }])).toEqual([["Harbor Pine", "Clinic Nurse", "Draft the application"]]);
    // The queue has forgotten it: by its name, as long as only one job has it.
    expect(facts([pastedJdPrompt("paste-abc-1", "Harbor Pine, Clinic Nurse")])).toEqual([["Harbor Pine", "Clinic Nurse", "Draft the application"]]);
    expect(conversationLines({ requests: requestsToShow([pastedJdPrompt("paste-abc-1", "Harbor Pine, Clinic Nurse")]) }, [harbor, { ...harbor, id: "harbor-pine-clinic-nurse-2" }])[0]!.jobId).toBeNull();
    expect(facts([queuePrompt("https://jobs.example.com/quarry/7")])).toEqual([["Quarry Lane", "Buyer", "Draft the application"]]);
  });

  it("gives several jobs a line each, the latest first, and says nothing twice", () => {
    const draft = draftPrompt(harbor.id, harbor.company, harbor.title);
    expect(facts([draft, draft, draftPrompt(quarry.id, quarry.company, quarry.title), "Shorter please"])).toEqual([["Quarry Lane", "Buyer", "Draft the application"], ["Harbor Pine", "Clinic Nurse", "Draft the application"]]);
  });

  it("keeps the name of a job that is gone, and the person's own words", () => {
    expect(facts([draftPrompt("moss-ferry-cook", "Moss Ferry", "Cook")])).toEqual([[null, "Moss Ferry Cook", "Draft the application"]]);
    const own = conversationLines({ requests: requestsToShow(["Which of my jobs\nask for night shifts?"]) }, jobs)[0]!;
    expect(own).toEqual({ jobId: null, company: null, role: null, what: "Which of my jobs ask for night shifts?", own: true });
    // The app's words inside a message are still the person's.
    expect(did("Prepare me: what does (job: harbor-pine-clinic-nurse) ask for?")).toBeNull();
    expect(facts(["Is the pay fair? (job: harbor-pine-clinic-nurse)"])).toEqual([["Harbor Pine", "Clinic Nurse", "Is the pay fair?"]]);
  });
});

describe("the app's background runs and a job's last conversation", () => {
  it("puts every conversation in one of two groups, newest first", () => {
    const list = [conversation("a", 1, ["Hello there"]), conversation("b", 5, ["x"], true), conversation("c", 9, ["Hello again"]), conversation("d", 7, ["y"], true)];
    const { own, background } = splitConversations(list);
    expect(own.map((entry) => entry.id)).toEqual(["c", "a"]);
    expect(background.map((entry) => entry.id)).toEqual(["d", "b"]);
  });

  it("opens the person's last one about the job, never a background run, and none when there is none", () => {
    const draft = draftPrompt(harbor.id, harbor.company, harbor.title);
    const list = [conversation("old", 2, [draft]), conversation("last", 6, [draftPrompt(quarry.id, quarry.company, quarry.title), "Prepare Harbor Pine Clinic Nurse recruiter interview (job: harbor-pine-clinic-nurse)"]), conversation("app", 9, [draft], true), conversation("other", 8, ["Hello"])];
    expect(lastConversationOf(harbor.id, list, jobs)?.id).toBe("last");
    expect(lastConversationOf(quarry.id, list, jobs)?.id).toBe("last");
    expect(lastConversationOf("moss-ferry-cook", list, jobs)).toBeNull();
  });

  it("reads all of it from Agy's own store, and one opened in the panel is the person's", async () => {
    const ID = (n: number) => `${n}${n}${n}${n}${n}${n}${n}${n}-1111-4111-8111-111111111111`;
    const questions = `${promptOpening("questions", "Clinic Nurse at Harbor Pine")} Do not read files.`;
    const { root } = await agyStore([
      { id: ID(1), folder: "/work/alex", prompt: [draftPrompt(harbor.id, harbor.company, harbor.title), "Shorter please", draftPrompt(quarry.id, quarry.company, quarry.title)], daysOld: 1 },
      { id: ID(2), folder: "/work/alex", prompt: questions, daysOld: 2 },
      { id: ID(3), folder: "/work/alex", prompt: promptOpening("ratings"), daysOld: 3 },
    ]);
    temps.push(root);
    await markOpened(root, ID(3));
    const { own, background } = splitConversations(await listConversations(root, "/work/alex"));
    expect(own.map((entry) => entry.id)).toEqual([ID(1), ID(3)]);
    expect(own[0]!.requests.map((request) => request.jobId)).toEqual([harbor.id, quarry.id]);
    expect(background.map((entry) => conversationLines(entry, jobs)[0])).toEqual([{ jobId: null, company: null, role: "Clinic Nurse at Harbor Pine", what: "Answer application questions", own: false }]);
    // It writes real conversation stores, which takes a slow Windows computer over five seconds.
  }, 30_000);

  it("the page labels the columns, and the background runs stay closed with their count", async () => {
    const page = await readFile("src/renderer/AgyConversations.tsx", "utf8");
    for (const head of ["Job", "When", "What it was for"]) expect(page).toContain(`<span role="columnheader">${head}</span>`);
    expect(page).toMatch(/title="The app's background runs" count=\{background\.length\} defaultOpen=\{false\}/);
  });

  it("the job's menu offers it only when there is one, and only with the Agy page", async () => {
    const page = await readFile("src/renderer/JobWorkspace.tsx", "utf8");
    expect(page).toContain("{lastConversation?.jobId === job.id && <button");
    expect(await readFile("src/renderer/App.tsx", "utf8")).toContain("FEATURES.agyPage ? { findConversation:");
  });
});
