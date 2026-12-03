import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { RECORD_TABLE_HEADER } from "../electron/answer-filing";
import { buildBrief, decideFinding, readAnalysis, readNewFiles, runAnalysis } from "../electron/data-analysis";
import { documentText, rtfToText } from "../electron/document-text";
import { evidenceRows } from "../electron/evidence-snapshot";

// U145 (#336): a career file added without an evidence table is read into rows the candidate approves.
// Fictional candidate (Alex Morgan, Northstar Labs).
const RECORD = ["# Evidence: Northstar Labs", "", "- source_path: `context/broad/northstar_notes.txt`", "", ...RECORD_TABLE_HEADER,
  "| context:northstar:2023:webhooks | 2023 | Northstar Labs | Built webhook retries for partner integrations | Owned end to end | notes | high | eligible |", ""].join("\n");
const NOTES = "Side project, 2024: I built a small CLI that exports Jira tickets to CSV for my team. About 40 people used it.\nI also mentored two interns.";

async function workspace() {
  const root = await mkdtemp(join(tmpdir(), "sensei-import-"));
  await mkdir(join(root, "context/structured/company"), { recursive: true });
  await mkdir(join(root, "context/broad"), { recursive: true });
  await writeFile(join(root, "context/structured/northstar.md"), RECORD);
  await writeFile(join(root, "context/broad/northstar_notes.txt"), "Northstar notes the record above was built from.");
  await writeFile(join(root, "context/broad/side-project.txt"), NOTES);
  await writeFile(join(root, "context/structured/company/northstar-labs.txt"), "Northstar Labs sells support tools.");
  await writeFile(join(root, "context/structured/README.md"), "How to use this folder.");
  return root;
}
const finding = (over: Record<string, unknown> = {}) => ({
  id: "fnd-1", kind: "import", subject: "Jira export CLI", file: "context/structured/side-project-records.md", rowId: null,
  issue: "This side project is in your notes but not in your records.",
  basis: [{ file: "context/broad/side-project.txt", quote: "I built a small CLI that exports Jira tickets to CSV for my team. About 40 people used it." }],
  fix: { action: "add", row: { evidenceId: "", year: "2024", project: "Side project", claim: "Built a CLI that exports Jira tickets to CSV, used by about 40 people", scope: "Built it alone", publicUse: "eligible" }, question: null },
  ...over,
});
const runner = (findings: unknown[]) => async () => ({ response: JSON.stringify({ findings, skipped: [] }), conversationId: null });

describe("reading new career files (U145)", () => {
  it("reads every career file type through one reader", async () => {
    expect(rtfToText("{\\rtf1\\ansi{\\fonttbl\\f0 Arial;}\\f0 Led the \\b migration\\b0 .\\par Mentored two interns.}")).toBe("Led the migration.\nMentored two interns.");
    expect(await documentText("a.csv", Buffer.from("year,project\n2024,CLI"))).toContain("2024,CLI");
    expect(await documentText("a.png", Buffer.from("x"))).toBeUndefined();
  });

  it("lists only files without rows: not records, sources of records, employer context, or the README", async () => {
    const root = await workspace();
    const files = await readNewFiles(root);
    expect(files.map((file) => [file.path, file.recordFile])).toEqual([["context/broad/side-project.txt", "context/structured/side-project-records.md"]]);
    expect(files[0]!.text).toContain("exports Jira tickets");
  });

  it("keeps a row that quotes the file, drops invented numbers and rows aimed elsewhere, and reads each file once", async () => {
    const root = await workspace();
    const invented = finding({ id: "fnd-2", subject: "Interns", basis: [{ file: "context/broad/side-project.txt", quote: "I also mentored two interns." }], fix: { action: "add", row: { evidenceId: "", year: "2024", project: "Side project", claim: "Mentored 5 interns", scope: "", publicUse: "eligible" }, question: null } });
    const elsewhere = finding({ id: "fnd-3", subject: "Jira CLI again", file: "context/structured/northstar.md" });
    const view = await runAnalysis(root, runner([finding(), invented, elsewhere]), { jobs: [], profile: null });
    expect(view.findings.map((item) => item.subject)).toEqual(["Jira export CLI"]);
    expect(view.dropped.map((item) => item.reason).join(" | ")).toMatch(/number 5 is not in the quoted text.*import row must quote its new file/);
    expect(await readNewFiles(root)).toEqual([]);
    await writeFile(join(root, "context/broad/side-project.txt"), `${NOTES}\nAdded later.`);
    expect((await readNewFiles(root)).map((file) => file.path)).toEqual(["context/broad/side-project.txt"]);
  });

  it("an accepted row creates the record file with the standard table and becomes a record row; the file is untouched", async () => {
    const root = await workspace();
    // Agy may word Public use its own way ("Safe"); an accepted row is citable regardless.
    await runAnalysis(root, runner([finding({ fix: { ...finding().fix, row: { ...finding().fix.row, publicUse: "Safe" } } })]), { jobs: [], profile: null });
    const open = (await readAnalysis(root)).findings.find((item) => item.status === "open")!;
    expect(await readFile(join(root, "context/structured/side-project-records.md"), "utf8").catch(() => null)).toBeNull();
    expect((await decideFinding(root, open.id, "accept")).changed).toBe("context/structured/side-project-records.md");
    const record = await readFile(join(root, "context/structured/side-project-records.md"), "utf8");
    expect(record).toContain("- source_path: `context/broad/side-project.txt`");
    expect(record).toContain(RECORD_TABLE_HEADER[0]);
    expect(record).toMatch(/\| context:side-project:jira-export-cli \| 2024 \| Side project \| Built a CLI that exports Jira tickets to CSV, used by about 40 people \| Built it alone \| From side-project\.txt \| high \| eligible \|/);
    expect(await readFile(join(root, "context/broad/side-project.txt"), "utf8")).toBe(NOTES);
    // The next snapshot reads it as citable evidence.
    expect(evidenceRows(record, "context/structured/side-project-records.md", null)).toEqual([expect.objectContaining({ evidenceId: "context:side-project:jira-export-cli", classification: "verified", eligibility: "eligible" })]);
    const { files } = await buildBrief(root, { jobs: [], profile: null });
    expect(files.map((file) => file.path)).toContain("context/structured/side-project-records.md");
  });
});
