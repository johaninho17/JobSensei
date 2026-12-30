import { describe, expect, it } from "vitest";
import { factFor } from "../src/shared/profile-answers";

describe("which profile fact a question asks for", () => {
  it.each([
    ["Will you now or in the future require sponsorship for employment visa status?", "sponsorship"],
    ["Are you legally authorized to work in the United States?", "workAuthorization"],
    ["What are your salary expectations?", "compensation"],
    ["When can you start?", "noticePeriod"],
    ["Are you open to relocating to Austin?", "relocation"],
    ["Are you able to work onsite three days a week?", "workArrangement"],
    ["Where are you currently located?", "location"],
    ["How did you hear about this role?", "heardAbout"],
    ["What are your pronouns?", "pronouns"],
    ["How many years of professional experience do you have?", "yearsExperience"],
    ["How many years of post-graduate work experience do you have?", "yearsExperience"],
    ["Please select the country where you currently reside.", "location"],
    ["Are you legally authorized to work in the country where the job is located?", "workAuthorization"],
    ["Have you held a security clearance?", null],
    // A contract question that mentions a start date is about the contract (#467).
    ["Do you have any non-compete, garden leave, or restrictive covenant that could affect your start date?", null],
    ["Are you bound by a non-solicitation agreement?", null],
  ])("%s → %s", (label, key) => expect(factFor(label)).toBe(key));
});
