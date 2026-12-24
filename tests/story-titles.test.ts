// Get better names the stories its items cite (U207): display only, from the story bank. Fictional stories only.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseStoryBank, withStoryTitles } from "../src/shared/story-bank";

const bank = `## S1 · Northstar Labs onboarding rebuild
- Themes: ownership

## S3 · Calming a late shipment escalation
- Themes: hard customer

## S6 · Weekly data-quality review
- Themes: process
`;
const titles = Object.fromEntries(parseStoryBank(bank).map((story) => [story.id, story.title]));

describe("story codes with their titles", () => {
  it("names the codes Agy writes, in parentheses and in slash groups", () => {
    expect(withStoryTitles("Lead with the outcome (S6).", titles)).toBe("Lead with the outcome (S6 · Weekly data-quality review).");
    expect(withStoryTitles("Don't spend S1/S3 on the same answer.", titles)).toBe("Don't spend S1 · Northstar Labs onboarding rebuild / S3 · Calming a late shipment escalation on the same answer.");
  });

  it("leaves a code with no story, and words that only look like codes, as written", () => {
    expect(withStoryTitles("Say my ownership once (S4).", titles)).toBe("Say my ownership once (S4).");
    expect(withStoryTitles("Mention the AWS S3 migration.", titles)).toBe("Mention the AWS S3 migration.");
  });

  it("only changes what is shown: the page draws titles, the saved list is read as is", () => {
    const page = readFileSync("src/renderer/GetBetter.tsx", "utf8");
    expect(page).toContain("withStoryTitles(withoutCodeLists(item.how), titles)");
    // A headline drops the code instead: the title would make it longer than the advice (U208).
    expect(page).toContain("{withoutCodes(item.better)}");
    expect(readFileSync("electron/get-better-read.ts", "utf8")).not.toContain("withStoryTitles");
  });
});
