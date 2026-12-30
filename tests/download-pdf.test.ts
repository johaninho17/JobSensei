// One document's PDF is saved in the job's own folder (jobs/<id>/pdfs/), never copied elsewhere (#236, #303, U136).
import { readFile } from "node:fs/promises";
import { afterEach, describe, expect, it, vi } from "vitest";

afterEach(() => { vi.unstubAllGlobals(); vi.resetModules(); });

function sensei(state: "current" | "stale" | "none") {
  const calls: string[] = [];
  vi.stubGlobal("window", {
    addEventListener: () => undefined, removeEventListener: () => undefined, dispatchEvent: () => true,
    sensei: { jobs: { oldContactDetails: async () => [], lines: async () => null }, files: {
      pdfFreshness: async () => [{ source: "jobs/northwind/Alex_Northwind_Resume.md", kind: "resume", pdf: state === "none" ? null : "jobs/northwind/pdfs/Alex_Northwind_Resume.pdf", state }],
      exportMarkdownPdf: async (source: string) => { calls.push(`export ${source}`); return { relativePath: "jobs/northwind/pdfs/Alex_Northwind_Resume.pdf" }; },
    } },
  });
  vi.stubGlobal("CustomEvent", class { constructor(public type: string, public init?: unknown) {} });
  return calls;
}

describe("Save PDF (#236, #303)", () => {
  it("leaves a current PDF as it is, in the job", async () => {
    const calls = sensei("current");
    const { saveDocumentPdf } = await import("../src/renderer/Documents");
    expect(await saveDocumentPdf("jobs/northwind/Alex_Northwind_Resume.md")).toBe("jobs/northwind/pdfs/Alex_Northwind_Resume.pdf");
    expect(calls).toEqual([]);
  });

  it("makes an out-of-date or missing PDF in the job's PDFs folder", async () => {
    for (const state of ["stale", "none"] as const) {
      const calls = sensei(state);
      const { saveDocumentPdf } = await import("../src/renderer/Documents");
      expect(await saveDocumentPdf("jobs/northwind/Alex_Northwind_Resume.md")).toBe("jobs/northwind/pdfs/Alex_Northwind_Resume.pdf");
      expect(calls).toEqual(["export jobs/northwind/Alex_Northwind_Resume.md"]);
      vi.resetModules();
    }
  });

  it("copies nothing outside the workspace: no Downloads copy and no save dialog", async () => {
    const main = await readFile("electron/main.ts", "utf8");
    const preload = await readFile("electron/preload.ts", "utf8");
    expect(main).not.toContain("files:save-pdf-as");
    expect(main).not.toContain("freeDownloadPath");
    expect(preload).not.toContain("savePdfAs");
  });

  it("with Continue one conversation on, starting Agy resumes the last conversation", async () => {
    const main = await readFile("electron/main.ts", "utf8");
    expect(main).toContain("terminal.setContinueConversation(Boolean(agyHomeName) || behavior.continueAcrossJobs);");
  });
});

describe("one PDF chip drags a PDF into an application (#536)", () => {
  it("only PdfChip starts a PDF drag, and the job header shows both, on every tab (#823)", async () => {
    const { readdir } = await import("node:fs/promises");
    const files = (await readdir("src/renderer")).filter((name) => /\.tsx$/.test(name));
    const starters: string[] = [];
    for (const name of files) if ((await readFile(`src/renderer/${name}`, "utf8")).includes("startPdfDrag(")) starters.push(name);
    expect(starters).toEqual(["Documents.tsx"]);
    const documents = await readFile("src/renderer/Documents.tsx", "utf8");
    expect(documents.match(/startPdfDrag\(/g)).toHaveLength(1);
    expect(await readFile("src/renderer/JobWorkspace.tsx", "utf8")).toContain("<PdfChips jobId={job.id} onOpen={onSelect} />");
  });
});
