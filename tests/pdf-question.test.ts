// A PDF that would go out with an old phone, email or location is asked about before it is made (#705). Fictional people only.
import { readdirSync, readFileSync } from "node:fs";
import { afterEach, expect, it, vi } from "vitest";
import { confirmQueue } from "../src/renderer/confirm";
import { saveDocumentPdf } from "../src/renderer/Documents";
import { mayMakePdfs } from "../src/renderer/pdf-question";

const RESUME = "jobs/northwind/Alex_Northwind_Resume.md";
const LETTER = "jobs/northwind/cover_letter.md";
const finding = (document: "resume" | "letter", details = "phone") => ({ code: "OLD_CONTACT_DETAILS", artifact: (document === "resume" ? RESUME : LETTER).split("/")[2], message: `The ${document} still shows the old ${details}.` });

const toFix = (code: string, artifact: string, message: string) => ({ code, artifact, message, repairHint: "", severity: "error" });

function sensei(findings: unknown[], issues: unknown[] = [], sent = false) {
  const made: string[] = [];
  vi.stubGlobal("window", { addEventListener: () => undefined, removeEventListener: () => undefined, dispatchEvent: () => true, sensei: {
    jobs: { oldContactDetails: async () => findings, validateApplication: async () => ({ sent, issues }) },
    files: { pdfFreshness: async () => [], exportMarkdownPdf: async (source: string) => { made.push(source); return { relativePath: "jobs/northwind/pdfs/Alex_Resume.pdf" }; } },
  } });
  vi.stubGlobal("CustomEvent", class { constructor(public type: string, public init?: unknown) {} });
  return made;
}
const asked = () => vi.waitFor(() => { const first = confirmQueue.first(); if (!first) throw new Error("not asked"); return first; });
afterEach(() => { while (confirmQueue.size()) confirmQueue.answer(false); vi.unstubAllGlobals(); });

it("both PDFs: one question for both documents, with the document to open first", async () => {
  sensei([finding("resume"), finding("letter")]);
  const opened: string[] = [];
  const answer = mayMakePdfs([RESUME, LETTER], (document) => opened.push(document));
  const question = await asked();
  expect(question).toMatchObject({ title: "The resume and letter still show your old phone.", confirmLabel: "Make the PDFs anyway", instead: { label: "Open the resume" } });
  expect(confirmQueue.size()).toBe(1);
  question.instead!.act();
  confirmQueue.answer(true);
  expect(await answer).toBe(true);
  expect(opened).toEqual(["resume"]);
});

it("names what each one shows when they differ, and opens the letter when only it is old", async () => {
  sensei([finding("resume", "phone and location"), finding("letter")]);
  void mayMakePdfs([RESUME, LETTER], () => undefined);
  expect((await asked()).title).toBe("The resume still shows your old phone and location. The letter still shows your old phone.");
  confirmQueue.answer(false);
  sensei([finding("letter")]);
  void mayMakePdfs([RESUME, LETTER], () => undefined);
  expect(await asked()).toMatchObject({ title: "The letter still shows your old phone.", instead: { label: "Open the letter" } });
});

it("nothing to say, another document's finding, or a file outside a job: no question", async () => {
  sensei([]);
  expect(await mayMakePdfs([RESUME, LETTER])).toBe(true);
  sensei([finding("letter")]);
  expect(await mayMakePdfs([RESUME])).toBe(true);
  sensei([finding("resume")]);
  expect(await mayMakePdfs(["resumes/base.md"])).toBe(true);
  expect(confirmQueue.size()).toBe(0);
});

it("one document's PDF and the chip's Update make nothing until the answer is yes", async () => {
  const made = sensei([finding("resume")]);
  const no = saveDocumentPdf(RESUME);
  expect(await asked()).toMatchObject({ title: "The resume still shows your old phone.", confirmLabel: "Make the PDF anyway", cautious: true });
  expect(made).toEqual([]);
  confirmQueue.answer(false);
  expect(await no).toBeNull();
  expect(made).toEqual([]);
  const yes = saveDocumentPdf(RESUME);
  await asked();
  confirmQueue.answer(true);
  await yes;
  expect(made).toEqual([RESUME]);
});

// #718: Mark applied made both PDFs without a word while Checks said to fix the resume first.
const EDUCATION = toFix("EDUCATION_DRIFT", RESUME.split("/")[2]!, "Protected resume content changed: the education.");
it("names what is still to fix, with an old contact detail in the same question", async () => {
  sensei([finding("letter")], [EDUCATION, { ...EDUCATION, code: "RESUME_KEYWORDS_MISSING", severity: "warning" }]);
  const answer = mayMakePdfs([RESUME, LETTER], () => undefined);
  expect(await asked()).toMatchObject({ title: "Fix this before you send it", body: "The education on the resume doesn't match your base resume. The letter still shows your old phone.", cautious: true, instead: { label: "Open the resume" } });
  expect(confirmQueue.size()).toBe(1);
  confirmQueue.answer(false);
  expect(await answer).toBe(false);
});

it("one document's PDF asks only about its own; the whole job's PDFs name everything", async () => {
  sensei([], [EDUCATION, toFix("EVALUATION_MISSING", "evaluation.md", "Missing.")]);
  expect(await mayMakePdfs([LETTER])).toBe(true);
  void mayMakePdfs([RESUME, LETTER], () => undefined);
  expect((await asked()).body).toContain("The evaluation is missing.");
});

it("a warning alone, or an application already sent, asks nothing", async () => {
  sensei([], [{ ...EDUCATION, severity: "warning" }]);
  expect(await mayMakePdfs([RESUME, LETTER], () => undefined)).toBe(true);
  sensei([], [EDUCATION], true);
  expect(await mayMakePdfs([RESUME, LETTER], () => undefined)).toBe(true);
  expect(confirmQueue.size()).toBe(0);
});

// The buttons themselves: Make PDFs (with or without "and mark applied") and the job's menu, one document's PDF and the
// chip, Approve & Export, and the Recruiter Edition's Mark applied.
it("no button makes a job's PDF without coming through the question", () => {
  const ways = readdirSync("src/renderer").filter((name) => /\.tsx?$/.test(name)).flatMap((name) => {
    const text = readFileSync(`src/renderer/${name}`, "utf8");
    return [...text.matchAll(/files\.exportMarkdownPdf\(|candidates\.markApplied\(/g)].map((match) => {
      const before = text.slice(0, match.index);
      return { name, asks: before.slice(before.lastIndexOf("function ")).includes("await mayMakePdfs(") };
    });
  });
  expect(ways.map((way) => way.name).sort()).toEqual(["Documents.tsx", "Documents.tsx", "JobWorkspace.tsx", "JobWorkspace.tsx", "Review.tsx"]);
  expect(ways.filter((way) => !way.asks)).toEqual([]);
});
