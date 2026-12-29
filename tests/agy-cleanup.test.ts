// What the app removes of Agy's old conversations by itself, and what it never touches (#559). Fictional prompts only.
import { chmod, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it } from "vitest";
import { answerOlder, olderConversations, pruneHeadlessConversations } from "../electron/agy-cleanup";
import { listConversations, markOpened, readRecord, recordHeadlessConversation } from "../electron/agy-conversations";
import { BACKGROUND_PROMPTS, backgroundPrompt, promptOpening } from "../src/shared/agy-prompts";
import { buildFilingPrompt } from "../electron/answer-filing";
import { buildAnalysisPrompt } from "../electron/data-analysis";
import { buildRatingPrompt } from "../electron/job-search";
import { linePrompt } from "../electron/line-writer";
import { agyStore, indexed } from "./agy-store";

const temps: string[] = [];
afterEach(async () => { await Promise.all(temps.splice(0).map((dir) => rm(dir, { recursive: true, force: true }))); });

const RATING = buildRatingPrompt("Alex Morgan, support lead", []);
const id = (name: string) => `${name}-0000-0001`;
const DAY = 86_400_000;

/** A home whose workspace is a real folder; every conversation is 30 days old unless said, and recorded unless `loose`. */
async function home(entries: Array<{ name: string; prompt?: string | string[]; daysOld?: number; loose?: boolean; elsewhere?: boolean }>, last: string[] = []) {
  const place = await agyStore([]);
  const workspace = join(place.root, "workspace");
  await mkdir(join(workspace, "jobs", "northstar", ".sensei"), { recursive: true });
  const made = await agyStore(entries.map((entry) => ({ id: id(entry.name), folder: entry.elsewhere ? "/work/other" : workspace, prompt: entry.prompt ?? RATING, daysOld: entry.daysOld ?? 30 })), Object.fromEntries(last.map((name) => [workspace, id(name)])));
  temps.push(place.root, made.root);
  for (const entry of entries) if (!entry.loose) await recordHeadlessConversation(made.root, id(entry.name), new Date(Date.now() - (entry.daysOld ?? 30) * DAY));
  const left = async () => (await readdir(join(made.cli, "conversations"))).filter((name) => name.endsWith(".db")).map((name) => name.replace("-0000-0001.db", "")).sort();
  return { ...made, workspace, left, prune: () => pruneHeadlessConversations(made.root, workspace, { keep: 0 }) };
}

describe("old background conversations of Agy", () => {
  it("go with their words in the search index and their record", async () => {
    const { root, cli, prune, left } = await home([{ name: "old" }, { name: "recent", daysOld: 3 }]);
    expect(await prune()).toEqual([id("old")]);
    expect(await left()).toEqual(["recent"]);
    expect(indexed(cli)).toEqual([id("recent")]);
    expect(await readdir(join(cli, "brain"))).toEqual([id("recent")]);
    expect(Object.keys((await readRecord(root)).conversations)).toEqual([id("recent")]);
  });

  it("keep the newest ones, however old", async () => {
    const { root, workspace, left } = await home([{ name: "a", daysOld: 20 }, { name: "b", daysOld: 30 }, { name: "c", daysOld: 40 }]);
    await pruneHeadlessConversations(root, workspace, { keep: 2 });
    expect(await left()).toEqual(["a", "b"]);
  });

  it("never go when the person wrote in them, in the app's record or not", async () => {
    const { prune, left } = await home([{ name: "wrote", prompt: [RATING, "Why did you rate the second job so low?"] }, { name: "theirs", prompt: "Draft the application for Northstar Labs, Support Lead (job: northstar)" }]);
    expect(await prune()).toEqual([]);
    expect(await left()).toEqual(["theirs", "wrote"]);
  });

  it("never go once the person opened them in the panel", async () => {
    const { root, workspace, prune, left } = await home([{ name: "opened" }]);
    await markOpened(root, id("opened"));
    await answerOlder(root, workspace, "delete");
    expect(await prune()).toEqual([]);
    expect(await left()).toEqual(["opened"]);
    expect((await listConversations(root, workspace))[0]!.background).toBe(false);
  });

  it("never go while a job uses them, Agy would continue them, or they belong to another workspace", async () => {
    const { workspace, prune, left } = await home([{ name: "job" }, { name: "last" }, { name: "other", elsewhere: true }, { name: "gone" }], ["last"]);
    await writeFile(join(workspace, "jobs", "northstar", ".sensei", "application_questions.json"), JSON.stringify({ conversationId: id("job") }));
    expect(await prune()).toEqual([id("gone")]);
    expect(await left()).toEqual(["job", "last", "other"]);
  });

  it.skipIf(process.platform === "win32")("all stay when a job's file can't be read", async () => {
    const { workspace, prune, left } = await home([{ name: "maybe" }]);
    const file = join(workspace, "jobs", "northstar", ".sensei", "application_questions.json");
    await writeFile(file, "{}");
    await chmod(file, 0o000);
    await expect(prune()).rejects.toThrow();
    expect(await left()).toEqual(["maybe"]);
  });

  it("all stay when the search index is held by another program", async () => {
    const { cli, prune, left } = await home([{ name: "busy" }]);
    const holder = new DatabaseSync(join(cli, "conversation_summaries.db"));
    holder.exec("BEGIN EXCLUSIVE");
    try { await expect(prune()).rejects.toThrow(/locked|busy/i); } finally { holder.exec("ROLLBACK"); holder.close(); }
    expect(await left()).toEqual(["busy"]);
  }, 15_000);

  it("keep the record whole when several runs end at once", async () => {
    const { root } = await home([]);
    await Promise.all(["a", "b", "c", "d"].map((name) => recordHeadlessConversation(root, id(name))));
    expect(Object.keys((await readRecord(root)).conversations)).toHaveLength(4);
  });
});

describe("old background conversations from before the record", () => {
  const before = [{ name: "before", loose: true }, { name: "young", daysOld: 2, loose: true }, { name: "person", loose: true, prompt: `Here is a prompt I saw, explain it: ${RATING}` }];

  it("are counted, and nothing goes before the answer", async () => {
    const { root, workspace, prune, left } = await home(before);
    expect(await olderConversations(root, workspace)).toEqual({ count: 1, bytes: expect.any(Number) });
    expect((await olderConversations(root, workspace))!.bytes).toBeGreaterThan(1000);
    expect(await prune()).toEqual([]);
    expect(await left()).toEqual(["before", "person", "young"]);
  });

  it("go on a yes, index too, and the question isn't asked again", async () => {
    const { root, cli, workspace, left } = await home(before);
    expect(await answerOlder(root, workspace, "delete")).toEqual([id("before")]);
    expect(await left()).toEqual(["person", "young"]);
    expect(indexed(cli)).toEqual([id("person"), id("young")]);
    // The yes was for the ones it counted: "young" was not one of them, so growing old doesn't remove it.
    expect(await pruneHeadlessConversations(root, workspace, { keep: 0, now: new Date(Date.now() + 60 * DAY) })).toEqual([]);
    expect(await olderConversations(root, workspace)).toBeNull();
  });

  it("stay for good on a no, and the question isn't asked again", async () => {
    const { root, workspace, prune, left } = await home(before);
    expect(await answerOlder(root, workspace, "keep")).toEqual([]);
    expect(await olderConversations(root, workspace)).toBeNull();
    expect(await prune()).toEqual([]);
    expect(await left()).toEqual(["before", "person", "young"]);
  });
});

describe("the app's own background prompts", () => {
  it("are all recognized by their first line, never by the same words later", () => {
    for (const kind of BACKGROUND_PROMPTS) {
      const prompt = `${promptOpening(kind, "Alex Morgan")} and the rest\nmore`;
      expect(backgroundPrompt(prompt), kind).toBe(kind);
      expect(backgroundPrompt(`Please look at this: ${prompt}`), kind).toBeNull();
      expect(backgroundPrompt(`Hello\n${prompt}`), kind).toBeNull();
    }
    expect(backgroundPrompt("Find up to 5 companies in Denver I could ask about support work")).toBeNull();
  });

  it("are what the builders write", () => {
    expect(backgroundPrompt(RATING)).toBe("ratings");
    expect(backgroundPrompt(buildFilingPrompt([], []))).toBe("filing");
    expect(backgroundPrompt(buildAnalysisPrompt({} as never))).toBe("analysis");
    expect(backgroundPrompt(linePrompt({ document: "letter", line: "One line.", words: "shorter", around: [], facts: [] }))).toBe("line");
  });

  // A new background prompt without its first line in agy-prompts.ts would pile up unseen.
  it("come from one place in every file that asks Agy in the background", async () => {
    const asks: string[] = [];
    for (const name of (await readdir("electron")).filter((file) => file.endsWith(".ts"))) {
      const source = await readFile(join("electron", name), "utf8");
      if (name === "headless-agy.ts" || !/, \{ conversationId(:|,| \})/.test(source)) continue;
      asks.push(name);
      expect(source, name).toMatch(/promptOpening\("/);
    }
    expect(asks.sort()).toEqual(["answer-filing.ts", "base-letter-writer.ts", "data-analysis.ts", "debrief-review.ts", "job-search.ts", "line-writer.ts", "mock-review.ts", "question-agent.ts"]);
  });
});
