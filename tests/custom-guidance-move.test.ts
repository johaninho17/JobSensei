// #567: Settings lost "Custom voice and tone guidance". Text a user typed there moves into their voice file once.
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { MOVED_GUIDANCE_HEADING, moveCustomGuidanceToVoice } from "../electron/candidate-profile";

const temps: string[] = [];
afterEach(async () => { await Promise.all(temps.splice(0).map((dir) => rm(dir, { recursive: true, force: true }))); });

async function workspace(customGuidance: string, voiceText: string | null) {
  const dir = await mkdtemp(join(tmpdir(), "guidance-"));
  temps.push(dir);
  await mkdir(join(dir, "profile"), { recursive: true });
  // The demo candidate's profile (fictional), with the old Settings field filled in as an older profile would have it.
  const demo = JSON.parse(await readFile("examples/demo-workspace/profile/candidate.json", "utf8"));
  demo.sources.applicationVoicePath = "context/application_voice_profile.md";
  demo.preferences.voice = { ...demo.preferences.voice, customGuidance };
  await writeFile(join(dir, "profile", "candidate.json"), JSON.stringify(demo));
  if (voiceText !== null) {
    await mkdir(join(dir, "context"), { recursive: true });
    await writeFile(join(dir, "context", "application_voice_profile.md"), voiceText);
  }
  return dir;
}
const voiceFile = (dir: string) => readFile(join(dir, "context", "application_voice_profile.md"), "utf8");
const savedGuidance = async (dir: string) => JSON.parse(await readFile(join(dir, "profile", "candidate.json"), "utf8")).preferences.voice.customGuidance;

describe("custom guidance moves into the voice file (#567)", () => {
  it("appends it under its own heading, clears it from the profile, and never adds it twice", async () => {
    const dir = await workspace("Short sentences. No exclamation marks.", "# My voice\n\n- Plain words.\n");
    expect(await moveCustomGuidanceToVoice(dir)).toBe("context/application_voice_profile.md");
    expect(await voiceFile(dir)).toBe(`# My voice\n\n- Plain words.\n\n${MOVED_GUIDANCE_HEADING}\n\nShort sentences. No exclamation marks.\n`);
    expect(await savedGuidance(dir)).toBe("");
    expect(await moveCustomGuidanceToVoice(dir)).toBeNull();
    expect((await voiceFile(dir)).split(MOVED_GUIDANCE_HEADING)).toHaveLength(2);
  });

  it("creates the voice file when there is none", async () => {
    const dir = await workspace("Warm, but brief.", null);
    await moveCustomGuidanceToVoice(dir);
    expect(await voiceFile(dir)).toBe(`${MOVED_GUIDANCE_HEADING}\n\nWarm, but brief.\n`);
  });

  it("touches nothing when there is no guidance", async () => {
    const dir = await workspace("  ", "# My voice\n");
    expect(await moveCustomGuidanceToVoice(dir)).toBeNull();
    expect(await voiceFile(dir)).toBe("# My voice\n");
  });
});
