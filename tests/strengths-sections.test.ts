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

describe("a 'Who you are' section written as paragraphs (#265)", () => {
  const record = buildPostingRecord([
    "# AI Solutions Consultant", "", "**Company:** Northwind", "",
    "**Who you are:**",
    "You are an engineer who turns AI into products people actually use. You embed directly with clients to build reliable production systems that real teams depend on every day.",
    "You are a builder who is just as comfortable in a client workshop as in a code editor. You thrive in fast-moving, ambiguous environments and explain choices plainly.",
    "", "**The work:**", "- Build rapid prototypes with clients", "- Ship production AI applications", "",
    "**Here's what you'll need:**", "- 3+ years of professional software engineering experience", "- Strong programming skills in Python and SQL", "",
  ].join("\n"));
  it("reads the requirements from the list, not the paragraphs", () => {
    expect(record.requiredItems).toEqual(["3+ years of professional software engineering experience", "Strong programming skills in Python and SQL"]);
  });
  it("reads 'The work' as the responsibilities", () => {
    expect(record.responsibilities).toEqual(["Build rapid prototypes with clients", "Ship production AI applications"]);
  });
});
