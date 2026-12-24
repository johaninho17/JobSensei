import { describe, expect, it } from "vitest";
import { callSheet, recruiterCall, resumeFile } from "../src/shared/call-sheet";
import { NO_COMPANY } from "../src/shared/job-company";
import { EMPTY_INTERVIEW_LOGISTICS } from "../src/shared/schemas";

const job = { title: "Support Engineer", company: "Northwind", name: "northwind-support-engineer", location: "Denver, CO", role: null };
const sheet = (over: Partial<Parameters<typeof callSheet>[0]> = {}) => callSheet({ job, logistics: null, points: [], stories: {}, questions: [], ...over });

describe("call sheet (#643)", () => {
  it("gives the logistics word for word and lists the blank ones as missing, never filled in", () => {
    const result = sheet({ logistics: { ...EMPTY_INTERVIEW_LOGISTICS, compensation: "$120,000 – $130,000 base", noticePeriod: "two weeks' notice" } });
    expect(result.answers).toEqual([{ label: "Pay", value: "$120,000 – $130,000 base" }, { label: "Notice", value: "two weeks' notice" }]);
    expect(result.missing).toEqual(["Location", "Work setup", "Work authorization"]);
  });

  it("shows neither answers nor missing ones before the profile is read", () => {
    expect(sheet()).toMatchObject({ answers: [], missing: [], points: [], questions: [], postedPay: null });
  });

  it("never puts the title where a missing company goes", () => {
    expect(sheet({ job: { ...job, company: null } })).toMatchObject({ role: "Support Engineer", company: NO_COMPANY });
  });

  it("names stories by title, not code, and keeps three points and three questions", () => {
    const result = sheet({
      stories: { S1: "Webhook retries" },
      points: [{ text: "Calm in outages", ids: ["S1", "resume:acme:1"] }, { text: "", ids: ["S1"] }, { text: "Lead with S1", ids: [] }, { text: "A fourth", ids: [] }],
      questions: ["One?", "Two?", "Three?", "Four?"],
    });
    expect(result.points).toEqual([{ text: "Calm in outages", stories: ["Webhook retries"] }, { text: "Webhook retries", stories: [] }, { text: "Lead with Webhook retries", stories: [] }]);
    expect(result.questions).toEqual(["One?", "Two?", "Three?"]);
  });

  it("picks the tailored resume over another resume file", () => {
    expect(resumeFile([{ name: "resume.md" }, { name: "Alex_Morgan_Resume.md" }])?.name).toBe("Alex_Morgan_Resume.md");
    expect(resumeFile([{ name: "cover_letter.md" }])).toBeUndefined();
  });

  it("is for calls a recruiter is on, by stage or by the round's name", () => {
    expect(recruiterCall({ stage: "recruiter_screen", label: "First call" })).toBe(true);
    expect(recruiterCall({ stage: "hiring_manager", label: "Recruiter / hiring manager call" })).toBe(true);
    expect(recruiterCall({ stage: "hiring_manager", label: "Hiring manager" })).toBe(false);
  });
});
