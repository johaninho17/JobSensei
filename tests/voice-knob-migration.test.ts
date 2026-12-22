// #567: Settings lost its voice knobs. What a user chose in two of them is carried over once (migrateRemovedVoiceKnobs).
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { MOVED_GUIDANCE_HEADING, migrateRemovedVoiceKnobs } from "../electron/candidate-profile";

const temps: string[] = [];
afterEach(async () => { await Promise.all(temps.splice(0).map((dir) => rm(dir, { recursive: true, force: true }))); });

async function workspace(opts: { guidance?: string; voiceText?: string | null; voicePath?: string; depth?: string; focus?: string }) {
  const dir = await mkdtemp(join(tmpdir(), "voice-knobs-"));
  temps.push(dir);
  await mkdir(join(dir, "profile"), { recursive: true });
  // The demo candidate's profile (fictional), with the old Settings fields filled in as an older profile would have them.
  const demo = JSON.parse(await readFile("examples/demo-workspace/profile/candidate.json", "utf8"));
  const voicePath = opts.voicePath ?? "context/application_voice_profile.md";
  demo.sources.applicationVoicePath = voicePath;
  demo.preferences.voice = { ...demo.preferences.voice, customGuidance: opts.guidance ?? "", narrativeDepth: opts.depth ?? "journey_first" };
  if (opts.focus) demo.preferences.coverLetter = { ...demo.preferences.coverLetter, focus: opts.focus };
  await writeFile(join(dir, "profile", "candidate.json"), JSON.stringify(demo));
  if (opts.voiceText != null) {
    await mkdir(join(dir, voicePath, ".."), { recursive: true });
    await writeFile(join(dir, voicePath), opts.voiceText);
  }
  return { dir, voicePath };
}
const read = (dir: string, path: string) => readFile(join(dir, path), "utf8");
const saved = async (dir: string) => JSON.parse(await read(dir, "profile/candidate.json")).preferences;

describe("custom guidance moves into the voice file (#567)", () => {
  it("appends it under its own heading, clears it from the profile, and never adds it twice", async () => {
    const { dir, voicePath } = await workspace({ guidance: "Short sentences. No exclamation marks.", voiceText: "# My voice\n\n- Plain words.\n" });
    expect(await migrateRemovedVoiceKnobs(dir)).toEqual({ voicePath, technical: false });
    expect(await read(dir, voicePath)).toBe(`# My voice\n\n- Plain words.\n\n${MOVED_GUIDANCE_HEADING}\n\nShort sentences. No exclamation marks.\n`);
    expect((await saved(dir)).voice.customGuidance).toBe("");
    expect(await migrateRemovedVoiceKnobs(dir)).toBeNull();
    expect((await read(dir, voicePath)).split(MOVED_GUIDANCE_HEADING)).toHaveLength(2);
  });

  it("works for a voice file in a folder under context/, and creates it when missing", async () => {
    const { dir, voicePath } = await workspace({ guidance: "Warm, but brief.", voicePath: "context/writing/voice.md" });
    expect((await migrateRemovedVoiceKnobs(dir))?.voicePath).toBe("context/writing/voice.md");
    expect(await read(dir, voicePath)).toBe(`${MOVED_GUIDANCE_HEADING}\n\nWarm, but brief.\n`);
  });

  it("keeps the guidance in the profile when the voice file is outside context/", async () => {
    const { dir } = await workspace({ guidance: "Warm, but brief.", voicePath: "notes/voice.md" });
    expect((await migrateRemovedVoiceKnobs(dir))?.voicePath).toBeNull();
    expect((await saved(dir)).voice.customGuidance).toBe("Warm, but brief.");
  });

  it("touches nothing when no removed knob holds a choice", async () => {
    const { dir, voicePath } = await workspace({ guidance: "  ", voiceText: "# My voice\n" });
    expect(await migrateRemovedVoiceKnobs(dir)).toBeNull();
    expect(await read(dir, voicePath)).toBe("# My voice\n");
  });
});

describe("narrative depth technical_proof becomes the Technical letter style (#567)", () => {
  it("switches a default letter style to Technical, once", async () => {
    const { dir } = await workspace({ depth: "technical_proof" });
    expect((await migrateRemovedVoiceKnobs(dir))?.technical).toBe(true);
    const after = await saved(dir);
    expect(after.coverLetter.focus).toBe("technical");
    expect(after.voice.narrativeDepth).toBe("journey_first");
    expect(await migrateRemovedVoiceKnobs(dir)).toBeNull();
  });

  it("keeps a letter style the user picked", async () => {
    const { dir } = await workspace({ depth: "technical_proof", focus: "examples" });
    await migrateRemovedVoiceKnobs(dir);
    expect((await saved(dir)).coverLetter.focus).toBe("examples");
  });
});
