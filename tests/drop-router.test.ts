// One drop zone (#349, #350): anything dropped or pasted on any page is filed by kind. Fictional names only.
import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { isTypingTarget, routeFile, routePaste } from "../src/shared/drop-router";

const solo = { interviews: true };
const recruiter = { interviews: false };

describe("drop router: files", () => {
  it("files interview transcripts and captions as recordings, mocks as practice", () => {
    expect(routeFile("/Users/alex/Downloads/northstar-recruiter-transcript.txt", solo)).toEqual({ to: "recording", kind: "interview" });
    expect(routeFile("C:\\notes\\call.vtt", solo)).toEqual({ to: "recording", kind: "interview" });
    expect(routeFile("/tmp/mock_interview_2.md", solo)).toEqual({ to: "recording", kind: "practice" });
  });

  it("files work records as structured career files and other documents as broad ones", () => {
    expect(routeFile("/tmp/Alex_Morgan_Resume.docx", solo)).toEqual({ to: "career", kind: "structured" });
    expect(routeFile("/tmp/2025-performance-review.pdf", solo)).toEqual({ to: "career", kind: "structured" });
    expect(routeFile("/tmp/linkedin-post.md", solo)).toEqual({ to: "career", kind: "broad" });
  });

  it("says when it doesn't know a file, and sends no recordings where interviews are off", () => {
    expect(routeFile("/tmp/photo.png", solo)).toEqual({ to: "unknown" });
    expect(routeFile("/tmp/call.vtt", recruiter)).toEqual({ to: "unknown" });
    expect(routeFile("/tmp/interview-notes.md", recruiter)).toEqual({ to: "career", kind: "broad" });
  });
});

describe("drop router: pastes", () => {
  it("queues job links once each", () => {
    expect(routePaste(" https://jobs.example.com/1 \n https://jobs.example.com/2 https://jobs.example.com/1", solo)).toEqual({ to: "job-links", urls: ["https://jobs.example.com/1", "https://jobs.example.com/2"] });
  });

  it("reads a long text with posting sections as a job posting", () => {
    const posting = `Solutions Engineer, Northstar Labs\nLocation: Remote\nSalary: $120k\n\nAbout the role\n${"You will help customers launch. ".repeat(10)}\n\nResponsibilities\n- Run onboarding\n\nRequirements\n- 3 years of experience with APIs`;
    expect(routePaste(posting, solo)).toEqual({ to: "job-posting", text: posting });
  });

  it("reads speaker turns as interview notes", () => {
    const transcript = "Interviewer: Tell me about yourself.\nAlex: I started in support.\nInterviewer: Why this team?\nAlex: The onboarding work.";
    expect(routePaste(transcript, solo)).toEqual({ to: "recording-text", text: transcript });
    expect(routePaste(transcript, recruiter)).toEqual({ to: "unknown" });
  });

  it("leaves a short or ordinary paste alone", () => {
    expect(routePaste("hello there", solo)).toEqual({ to: "unknown" });
    expect(routePaste("see https://example.com for details", solo)).toEqual({ to: "unknown" });
  });

  it("never takes a paste from a text field or the terminal", () => {
    expect(isTypingTarget({ tagName: "TEXTAREA" })).toBe(true);
    expect(isTypingTarget({ tagName: "INPUT" })).toBe(true);
    expect(isTypingTarget({ tagName: "DIV", isContentEditable: true })).toBe(true);
    expect(isTypingTarget({ tagName: "DIV", closest: (selector: string) => selector.includes(".xterm") ? {} : null })).toBe(true);
    expect(isTypingTarget({ tagName: "MAIN", closest: () => null })).toBe(false);
  });
});

describe("drop router wiring", () => {
  it("the window files drops and pastes through the router and leaves page drop areas first", async () => {
    const app = await readFile("src/renderer/App.tsx", "utf8");
    expect(app).toContain("routeFile(path");
    expect(app).toContain("routePaste(text");
    expect(app).toContain("const handled = event.defaultPrevented;");
    expect(app).toMatch(/isTypingTarget\(event\.target/);
  });
});
