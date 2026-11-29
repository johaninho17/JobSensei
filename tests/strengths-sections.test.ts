import { describe, expect, it } from "vitest";
import { buildPostingRecord } from "../electron/posting-record";

// #265: a requirements section headed "Your Strengths", and a heading glued to the sentence before it.
const POSTING = [
  "# Customer Success Engineer",
  "",
  "**Company:** Northwind",
  "",
  "## **About the Role**",
  "We help support teams find answers faster.",
  "",
  "**This is a hybrid role based in our Austin office 3x per week.Your Impact**",
  "- Diagnose and troubleshoot integration issues for customers",
  "- Lead technical onboarding for a portfolio of mid-market customers",
  "",
  "**Your Strengths**",
  "- 3+ years of experience as a support engineer",
  "- Strong troubleshooting skills across APIs and SDKs",
  "",
].join("\n");

describe("posting sections by meaning", () => {
  const record = buildPostingRecord(POSTING);
  it("reads 'Your Strengths' as the requirements", () => {
    expect(record.requiredItems).toEqual(["3+ years of experience as a support engineer", "Strong troubleshooting skills across APIs and SDKs"]);
  });
  it("splits a heading glued to a sentence, so its list is the responsibilities", () => {
    expect(record.responsibilities).toEqual(["Diagnose and troubleshoot integration issues for customers", "Lead technical onboarding for a portfolio of mid-market customers"]);
  });
});
