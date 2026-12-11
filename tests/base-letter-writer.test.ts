// A base letter written for a candidate who has none (#469). Fictional candidate only.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { BASE_LETTER_PATH, baseLetterStatus, buildBaseLetterPrompt, checkBaseLetter, writeBaseLetter } from "../electron/base-letter-writer";
import { readCandidateProfile } from "../electron/candidate-profile";
import { workspace } from "./fixtures/sample-workspace";

const para = (topic: string) => `I ${topic} and learned to keep people on both sides clear about what works and what does not yet, which is how I still work today with every team I join, whether the problem is a stubborn setup, a confused customer, or a plan that needs saying plainly before anyone builds the wrong thing.`;
const GOOD = [para("started out writing code for small teams"), para("moved into helping customers get set up"), para("care most about seeing a problem through"), para("want my next team to trust me with the hard calls")];
const reply = (paragraphs: string[]) => async () => ({ response: JSON.stringify({ paragraphs }), conversationId: null });
const words = { min: 200, max: 280 };

describe("whether a base letter is needed (#469)", () => {
  it("is needed with letters on and no base letter, and never when the candidate chose None", async () => {
    const root = await workspace();
    expect(await baseLetterStatus(root)).toBe("needed");
    const profile = (await readCandidateProfile(root))!;
    expect(await baseLetterStatus(root, { ...profile, preferences: { ...profile.preferences, coverLetter: { ...profile.preferences.coverLetter, baseLetter: "none" } } })).toBe("off");
    expect(await baseLetterStatus(root, { ...profile, preferences: { ...profile.preferences, coverLetter: { ...profile.preferences.coverLetter, enabled: false } } })).toBe("off");
  });
});

describe("the base letter is the candidate's, for any company (#469)", () => {
  it("the prompt carries the candidate's story and voice and asks for no company, role, or placeholder", () => {
    const prompt = buildBaseLetterPrompt({ name: "Alex Morgan", transitionSummary: "Moved from building software to helping customers use it.", pillars: ["Likes owning problems"], voiceGuidance: ["Plain words"], voiceProfile: "", phrases: ["meet people where they are"], stories: [{ title: "The integration that kept failing", cues: ["found the cause"] }], style: "Career story", styleRules: [], words, neverName: ["Acme Health"] });
    expect(prompt).toContain("Moved from building software");
    expect(prompt).toContain("meet people where they are");
    expect(prompt).toContain("Name no company they'd apply to, no role title, no posting, and no placeholder");
    expect(prompt).toContain("Never name: Acme Health");
  });
  it("rejects a placeholder, a saved job's company, a confidential name, or the wrong length", () => {
    expect(checkBaseLetter(GOOD, { words, neverName: [] }, [])).toHaveLength(4);
    expect(() => checkBaseLetter([...GOOD.slice(0, 3), para("want to join [Company]")], { words, neverName: [] }, [])).toThrow(/placeholder/);
    expect(() => checkBaseLetter([...GOOD.slice(0, 3), para("want to join Northstar Labs")], { words, neverName: [] }, ["Northstar Labs"])).toThrow(/Northstar Labs/);
    expect(() => checkBaseLetter([...GOOD.slice(0, 3), para("helped Acme Health")], { words, neverName: ["Acme Health"] }, [])).toThrow(/Acme Health/);
    expect(() => checkBaseLetter(GOOD, { words: { min: 500, max: 600 }, neverName: [] }, [])).toThrow(/words/);
  });
});

describe("writing it (#469)", () => {
  it("saves the letter in cover-letters/, selects it, and later letters find it", async () => {
    const root = await workspace();
    expect(await writeBaseLetter(root, reply(GOOD))).toEqual({ path: BASE_LETTER_PATH });
    const text = await readFile(join(root, BASE_LETTER_PATH), "utf8");
    expect(text).toMatch(/^Dear Hiring Team,\n\nI started out/);
    expect(text).toContain("Sincerely,\nAlex Morgan");
    expect((await readCandidateProfile(root))!.preferences.coverLetter.baseLetter).toBe(BASE_LETTER_PATH);
    expect(await baseLetterStatus(root)).toBe("present");
  });
  it("never writes over a letter that exists, and asks Agy nothing once there is one", async () => {
    const root = await workspace();
    await mkdir(join(root, "cover-letters"), { recursive: true });
    await writeFile(join(root, BASE_LETTER_PATH), `Dear Hiring Team,\n\n${GOOD.join("\n\n")}\n\nSincerely,\nAlex Morgan\n`);
    let asked = false;
    expect(await writeBaseLetter(root, async () => { asked = true; return { response: "{}", conversationId: null }; })).toBeNull();
    expect(asked).toBe(false);
  });
});
