import { chmod, mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { AGY_TASKS, agyPlanLabel, LOW_QUOTA, TASK_DEFAULTS, chooseModel, hydrogenOnly, isQuotaError, parseAgyUsage, poolOf, spentPools } from "../src/shared/agy-models";
import { agyUsageView, resetUsageState, usageSummary } from "../electron/agy-usage";
import { headlessAgy } from "../electron/headless-agy";

// `agy usage` as Agy prints it (2026-12-09).
const USAGE = [
  "Gemini Models\tWeekly Limit Remaining\t43%\t2026-12-13T16:15:19Z",
  "Gemini Models\tFive Hour Limit Remaining\t91%\t2026-12-09T21:02:26Z",
  "Claude and GPT models\tWeekly Limit Remaining\t100%\t2026-12-16T19:18:30Z",
  "Claude and GPT models\tFive Hour Limit Remaining\t99%\t2026-12-10T00:18:30Z",
].join("\n");

describe("a chosen default model per task (#110)", () => {
  it("gives every task a default and a fallback in the other quota pool, with a reason", () => {
    for (const task of AGY_TASKS) {
      const info = TASK_DEFAULTS[task];
      expect(poolOf(info.model)).not.toBeNull();
      expect(poolOf(info.fallback)).not.toBe(poolOf(info.model));
      expect(info.why.length).toBeGreaterThan(15);
    }
  });

  it("runs the user's pick, else the default; a missing or spent model moves to the fallback, then to Agy's default", () => {
    expect(chooseModel("ratings", {})).toEqual({ model: TASK_DEFAULTS.ratings.model, source: "default", note: null });
    expect(chooseModel("ratings", { ratings: "gemini-4-carbon-low" })).toMatchObject({ model: "gemini-4-carbon-low", source: "yours" });
    const available = new Set([TASK_DEFAULTS.application.fallback]);
    expect(chooseModel("application", {}, { available })).toMatchObject({ model: TASK_DEFAULTS.application.fallback, source: "fallback", note: expect.stringMatching(/isn't on this account/) });
    const appPool = poolOf(TASK_DEFAULTS.application.model)!;
    expect(chooseModel("application", {}, { spent: new Set([appPool]) })).toMatchObject({ model: TASK_DEFAULTS.application.fallback, source: "fallback", note: expect.stringMatching(appPool === "gemini" ? /Gemini quota is low/ : /Claude and GPT quota is low/) });
    expect(chooseModel("application", {}, { spent: new Set(["gemini", "claude-gpt"]) })).toMatchObject({ model: null, source: "agy-default" });
    expect(chooseModel("answers", {}, { available: null })).toMatchObject({ model: TASK_DEFAULTS.answers.model });
  });

  it("reads `agy usage`, treats a pool at or under the floor as spent, and knows a quota error", () => {
    const limits = parseAgyUsage(USAGE);
    expect(limits).toHaveLength(4);
    expect(limits[0]).toEqual({ pool: "gemini", window: "weekly", remaining: 43, resetsAt: "2026-12-13T16:15:19Z" });
    expect(spentPools(limits).size).toBe(0);
    expect([...spentPools([{ ...limits[1]!, remaining: LOW_QUOTA }])]).toEqual(["gemini"]);
    const now = Date.parse("2026-12-09T12:00:00Z");
    expect([...spentPools([], { "claude-gpt": "2026-12-09T13:00:00Z" }, now)]).toEqual(["claude-gpt"]);
    expect(spentPools([], { "claude-gpt": "2026-12-09T11:00:00Z" }, now).size).toBe(0);
    for (const message of ["Quota reached for Claude models", "429 Too Many Requests", "RESOURCE_EXHAUSTED"]) expect(isQuotaError(message)).toBe(true);
    expect(isQuotaError("print_timeout: Agy didn't finish in time")).toBe(false);
  });

  it("names the task at every background caller", () => {
    const expected: Record<string, string[]> = {
      "electron/content-ipc.ts": ["reviews"], "electron/mock-interview-ipc.ts": ["reviews"], "electron/data-analysis-ipc.ts": ["analysis"],
      "electron/profile-questions-ipc.ts": ["filing"], "electron/question-ipc.ts": ["answers"],
      "electron/search-ipc.ts": ["search", "ratings", "ratings", "ratings"], "electron/scheduled-search.ts": ["search", "ratings", "filing"],
    };
    for (const [file, tasks] of Object.entries(expected)) {
      const found = [...readFileSync(file, "utf8").matchAll(/headlessAgy\(\{ task: "(\w+)"/g)].map((match) => match[1]);
      expect(found, file).toEqual(tasks);
      expect(readFileSync(file, "utf8").match(/headlessAgy\(\{/g)?.length, file).toBe(tasks.length);
    }
  });
});

describe("headless runs use the task's model and are logged (#110)", () => {
  beforeEach(() => resetUsageState());

  /** A fake Agy: `models` and `usage` print lists; `-p` logs its arguments and replies, or fails with a quota error for `failModel`. */
  async function fakeAgy(failModel = "") {
    const dir = await mkdtemp(join(tmpdir(), "sensei-models-"));
    const fake = join(dir, "agy");
    await writeFile(join(dir, "usage.txt"), `${USAGE}\n`);
    await writeFile(fake, `#!/bin/sh
case "$1" in
  models) printf 'gemini-4-hydrogen-low\\tGemini 4 Hydrogen (Low)\\nclaude-sonnet-5-5-low\\tClaude Sonnet 5.5 (Low)\\nclaude-sonnet-5-5-medium\\tClaude Sonnet 5.5 (Medium)\\ngemini-4-carbon-medium\\tGemini 4 Carbon (Medium)\\n'; exit 0;;
  usage) cat "${dir}/usage.txt"; exit 0;;
esac
echo "$@" >> "${dir}/calls.txt"
case "$*" in *"--model ${failModel || "none"}"*) echo '{"status":"ERROR","error":"Quota reached for Gemini models"}'; exit 0;; esac
echo '{"status":"SUCCESS","conversation_id":"c-1","response":"{}","duration_seconds":2.5,"usage":{"input_tokens":100,"output_tokens":20,"thinking_tokens":5,"total_tokens":125}}'
`);
    await chmod(fake, 0o755);
    await mkdir(join(dir, ".sensei"), { recursive: true });
    return { dir, fake, calls: async () => (await readFile(join(dir, "calls.txt"), "utf8")).trim().split("\n") };
  }

  it("starts each run on its task's model and writes one usage row", async () => {
    if (process.platform === "win32") return;
    const { dir, fake, calls } = await fakeAgy();
    await headlessAgy({ task: "ratings", jsonSchema: "{}", agyPath: fake, agyHome: dir, cwd: dir })("prompt", { conversationId: null });
    expect((await calls())[0]).toContain(`--model ${TASK_DEFAULTS.ratings.model}`);
    const rows = (await readFile(join(dir, ".sensei", "usage.jsonl"), "utf8")).trim().split("\n").map((line) => JSON.parse(line));
    expect(rows).toEqual([expect.objectContaining({ task: "ratings", model: TASK_DEFAULTS.ratings.model, source: "default", status: "ok", seconds: 2.5, totalTokens: 125 })]);
    const summary = await usageSummary(dir);
    expect(summary.find((row) => row.task === "ratings")).toMatchObject({ runs: 1, totalTokens: 125, lastModel: TASK_DEFAULTS.ratings.model });
  });

  it("gives the usual time of a task, not an average one run left open overnight ruins", async () => {
    const dir = await mkdtemp(join(tmpdir(), "sensei-usage-"));
    await mkdir(join(dir, ".sensei"), { recursive: true });
    const at = new Date().toISOString();
    await writeFile(join(dir, ".sensei", "usage.jsonl"), [82, 85734].map((seconds) => JSON.stringify({ at, task: "interviewPrep", model: null, source: "default", status: "ok", seconds, totalTokens: null })).join("\n"));
    expect((await usageSummary(dir)).find((row) => row.task === "interviewPrep")).toMatchObject({ runs: 2, typicalSeconds: 82 });
    expect((await usageSummary(dir)).find((row) => row.task === "answers")).toMatchObject({ runs: 0, typicalSeconds: null });
  });

  it("moves a task whose model isn't on the account to its fallback", async () => {
    if (process.platform === "win32") return;
    const { dir, fake, calls } = await fakeAgy();
    // The answers default (Hydrogen High) isn't in the fake list; its fallback (Sonnet 5.5 Medium) is.
    await headlessAgy({ task: "answers", jsonSchema: "{}", agyPath: fake, agyHome: dir, cwd: dir })("prompt", { conversationId: null });
    expect((await calls())[0]).toContain(`--model ${TASK_DEFAULTS.answers.fallback}`);
  });

  it("ends the process of a stopped run and of no other, and does not try again", async () => {
    if (process.platform === "win32") return;
    const { dir } = await fakeAgy();
    const slow = join(dir, "slow-agy");
    await writeFile(slow, `#!/bin/sh\ncase "$1" in models|usage) exit 1;; esac\necho "$$ $*" >> "${dir}/slow.txt"\nexec sleep 30\n`);
    await chmod(slow, 0o755);
    const run = (prompt: string, signal: AbortSignal) => headlessAgy({ task: "answers", jsonSchema: "{}", agyPath: slow, agyHome: dir, cwd: dir })(prompt, { conversationId: null, signal }).then(() => "answered", (error: Error) => error.message);
    const [one, two] = [new AbortController(), new AbortController()];
    const first = run("first", one.signal);
    const second = run("second", two.signal);
    const started = async () => (await readFile(join(dir, "slow.txt"), "utf8").catch(() => "")).trim().split("\n").filter(Boolean);
    const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch { return false; } };
    await expect.poll(async () => (await started()).length).toBe(2);
    const pidOf = async (prompt: string) => Number((await started()).find((row) => row.includes(prompt))!.split(" ")[0]);
    one.abort();
    expect(await first).toBe("Agy was stopped.");
    await expect.poll(async () => alive(await pidOf("first"))).toBe(false);
    expect(alive(await pidOf("second"))).toBe(true);
    two.abort();
    await second;
    expect(await started()).toHaveLength(2);
    expect((await usageSummary(dir)).find((row) => row.task === "answers")).toMatchObject({ failed: 0 });
  });

  it("retries once on the fallback when a run reports a spent pool, and logs both runs", async () => {
    if (process.platform === "win32") return;
    const { dir, fake, calls } = await fakeAgy(TASK_DEFAULTS.ratings.model);
    const reply = await headlessAgy({ task: "ratings", jsonSchema: "{}", agyPath: fake, agyHome: dir, cwd: dir })("prompt", { conversationId: null });
    expect(reply.response).toBe("{}");
    const made = await calls();
    expect(made).toHaveLength(2);
    expect(made[1]).toContain(`--model ${TASK_DEFAULTS.ratings.fallback}`);
    await new Promise((resolve) => setTimeout(resolve, 50));
    const rows = (await readFile(join(dir, ".sensei", "usage.jsonl"), "utf8")).trim().split("\n").map((line) => JSON.parse(line));
    expect(rows.map((row) => [row.status, row.source])).toEqual([["quota", "default"], ["ok", "fallback"]]);
    // The Agy page shows the pool as resting, so the next rating starts on the fallback straight away.
    const view = await agyUsageView(dir, fake, dir);
    expect(view.picks.ratings).toMatchObject({ model: TASK_DEFAULTS.ratings.fallback, source: "fallback" });
    expect(view.limits).toHaveLength(4);
  });
});

describe("accounts without Google AI Pro (Hydrogen only)", () => {
  const free = new Set(["gemini-4-hydrogen-low", "gemini-4-hydrogen-medium", "gemini-4-hydrogen-high", "gemini-4-hydrogen-xhigh"]);

  it("tells a Hydrogen-only account from a Pro one or an unknown list", () => {
    expect(hydrogenOnly(free)).toBe(true);
    expect(hydrogenOnly([...free, "gemini-4-neon-medium"])).toBe(false);
    expect(hydrogenOnly([...free, "claude-sonnet-5-5-medium"])).toBe(false);
    expect(hydrogenOnly(null)).toBe(false);
    expect(hydrogenOnly([])).toBe(false);
  });

  it("runs every task on its Hydrogen default, the same on every account (#510)", () => {
    for (const task of AGY_TASKS) {
      expect(TASK_DEFAULTS[task].model).toMatch(/^gemini-4-hydrogen-/);
      expect(chooseModel(task, {}, { available: free })).toEqual({ model: TASK_DEFAULTS[task].model, source: "default", note: null });
    }
    expect(TASK_DEFAULTS.application.model).toBe("gemini-4-hydrogen-medium");
  });

  it("a Pro account falls back to Sonnet in the other pool when Gemini is spent", () => {
    const pro = new Set([...free, "claude-sonnet-5-5-medium", "claude-sonnet-5-5-low"]);
    expect(chooseModel("application", {}, { available: pro }).model).toBe("gemini-4-hydrogen-medium");
    expect(chooseModel("application", {}, { available: pro, spent: new Set(["gemini"]) })).toMatchObject({ model: "claude-sonnet-5-5-medium", source: "fallback" });
  });

  it("a spent Hydrogen pool has nowhere else to go", () => {
    expect(chooseModel("application", {}, { available: free, spent: new Set(["gemini"]) })).toMatchObject({ model: null, source: "agy-default" });
  });
});

describe("the account's plan (#110)", () => {
  it("names the plan from the model list, or nothing before it is read", () => {
    expect(agyPlanLabel(["gemini-4-hydrogen-low", "gemini-4-hydrogen-high"])).toBe("Free plan: Gemini 4 Hydrogen only");
    expect(agyPlanLabel(["gemini-4-hydrogen-high", "gemini-4-neon-medium", "claude-opus-5-5-medium"])).toBe("Google AI Pro: all models");
    expect(agyPlanLabel([])).toBeNull();
  });
});
