// Agy page → Conversations (#34): listing a workspace's conversations, resuming by ID, deleting chosen ones.
// The stores are built here in Agy's own layout (one SQLite file per conversation), with fictional prompts.
import { readFile, rm, stat } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { deleteConversations, listConversations, promptFrom, protobufStrings, ranIn } from "../electron/agy-conversations";
import { agyStore, indexed, payload } from "./agy-store";
import { agyArgs } from "../electron/terminal";

const temps: string[] = [];
afterEach(async () => { await Promise.all(temps.splice(0).map((dir) => rm(dir, { recursive: true, force: true }))); });

async function home(entries: Array<{ id: string; folder: string; prompt: string }>) {
  const made = await agyStore(entries, { "/work/alex": entries[0]?.id ?? "", "/work/other": "kept-0000-id" });
  temps.push(made.root);
  return made;
}

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const C = "33333333-3333-4333-8333-333333333333";

describe("Agy conversations", () => {
  it("reads the first prompt from Agy's step payload", () => {
    expect(promptFrom(protobufStrings(payload("Draft the application for Northstar Labs, Support Lead (job: northstar-support-lead)")))).toBe("Draft the application for Northstar Labs, Support Lead (job: northstar-support-lead)");
  });

  it("lists only this workspace's conversations, with their job", async () => {
    const { root } = await home([
      { id: A, folder: "/work/alex", prompt: "Draft the application for Northstar Labs, Support Lead (job: northstar-support-lead)" },
      { id: B, folder: "/work/alex/jobs/x", prompt: "Prepare the recruiter round" },
      { id: C, folder: "/work/alexandra", prompt: "Someone else's workspace" },
    ]);
    const list = await listConversations(root, "/work/alex");
    expect(list.map((entry) => entry.id).sort()).toEqual([A, B].sort());
    expect(list.find((entry) => entry.id === A)?.jobId).toBe("northstar-support-lead");
  });

  it("matches a folder, not a folder whose name only starts the same", () => {
    expect(ranIn("x\u0012file:///work/alex\u001a", "file:///work/alex")).toBe(true);
    expect(ranIn("file:///work/alexandra", "file:///work/alex")).toBe(false);
  });

  it("deletes only the chosen conversations and forgets them as the last one", async () => {
    const { root, cli } = await home([{ id: A, folder: "/work/alex", prompt: "First job here" }, { id: B, folder: "/work/alex", prompt: "Second job here" }]);
    expect(await deleteConversations(root, [A, "../../etc"])).toEqual([A]);
    expect(await stat(join(cli, "conversations", `${A}.db`)).catch(() => null)).toBeNull();
    expect(await stat(join(cli, "brain", A)).catch(() => null)).toBeNull();
    expect(await stat(join(cli, "conversations", `${B}.db`))).toBeTruthy();
    expect(JSON.parse(await readFile(join(cli, "cache", "last_conversations.json"), "utf8"))).toEqual({ "/work/other": "kept-0000-id" });
    expect(indexed(cli)).toEqual([B]);
  });

  it("resumes a chosen conversation with Agy's own flag", () => {
    expect(agyArgs(false, true, A)).toEqual(["--sandbox", "--conversation", A]);
    expect(agyArgs(false, true)).toEqual(["--sandbox", "--continue"]);
    expect(agyArgs(true, false, null)).toEqual([]);
  });
});
