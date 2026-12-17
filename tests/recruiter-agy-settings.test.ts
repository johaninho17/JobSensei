// Recruiter Edition (#439, ledger U62): how Agy drafts is one recruiter setting for every candidate. It travels in the
// copy inside each candidate folder, and the candidate's profile reads it. Fictional candidates only.
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { addCandidate, candidatePath, saveRecruiterSettings } from "../electron/candidates";
import { createCandidateProfile, readCandidateProfile } from "../electron/candidate-profile";
import { SettingsStore } from "../electron/settings";
import { agyBehaviorSchema } from "../src/shared/agy-behavior";
import { RECRUITER_COPY_PATH } from "../src/shared/candidates";

const temps: string[] = [];
afterEach(async () => { await Promise.all(temps.splice(0).map((dir) => rm(dir, { recursive: true, force: true }))); });

async function withProfile(folder: string, name: string) {
  const store = new SettingsStore(join(folder, ".sensei", "app"));
  await createCandidateProfile(folder, { fullName: name, artifactPrefix: name.replace(/\s+/g, "_") }, await store.get());
}

describe("the recruiter's Agy settings", () => {
  it("are saved once and read by every candidate's profile", async () => {
    const root = await mkdtemp(join(tmpdir(), "recruiter-agy-"));
    temps.push(root);
    const sam = await addCandidate(root, "Sam Rivera", { suffix: "aaaa", seed: false });
    const jordan = await addCandidate(root, "Jordan Lee", { suffix: "bbbb", seed: false });
    for (const [entry, name] of [[sam, "Sam Rivera"], [jordan, "Jordan Lee"]] as const) await withProfile(await candidatePath(root, entry.id), name);
    const agy = agyBehaviorSchema.parse({ framing: "reworded", fit: { strictness: "strict", gate: 3.6 }, taskModels: { application: "claude-opus-5-5-medium" } });
    await saveRecruiterSettings(root, { agy });
    for (const entry of [sam, jordan]) {
      const folder = await candidatePath(root, entry.id);
      const copy = JSON.parse(await readFile(join(folder, ...RECRUITER_COPY_PATH.split("/")), "utf8")) as { agy: unknown };
      expect(agyBehaviorSchema.parse(copy.agy).framing).toBe("reworded");
      const profile = await readCandidateProfile(folder);
      expect(profile?.preferences.agy.framing).toBe("reworded");
      expect(profile?.preferences.agy.fit.gate).toBe(3.6);
      expect(profile?.preferences.agy.taskModels.application).toBe("claude-opus-5-5-medium");
    }
  });

  it("reach a candidate added later, before they are opened", async () => {
    const root = await mkdtemp(join(tmpdir(), "recruiter-agy-"));
    temps.push(root);
    await addCandidate(root, "Sam Rivera", { suffix: "aaaa", seed: false });
    await saveRecruiterSettings(root, { agy: agyBehaviorSchema.parse({ framing: "as-written" }) });
    const later = await addCandidate(root, "Riley Park", { suffix: "cccc", seed: false });
    const folder = await candidatePath(root, later.id);
    await withProfile(folder, "Riley Park");
    expect((await readCandidateProfile(folder))?.preferences.agy.framing).toBe("as-written");
  });

  it("leave a workspace without a recruiter copy (the regular app) on its own settings", async () => {
    const workspace = await mkdtemp(join(tmpdir(), "solo-agy-"));
    temps.push(workspace);
    await withProfile(workspace, "Alex Morgan");
    expect((await readCandidateProfile(workspace))?.preferences.agy).toEqual(agyBehaviorSchema.parse({}));
  });
});
