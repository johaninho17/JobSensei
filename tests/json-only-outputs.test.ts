// Agy writes JSON only (#379): every run hands over data in the shape its skill gives, and the app writes every visible
// file from it, the same way for every candidate. No skill may ask Agy for a Markdown output.
import { readFileSync, readdirSync, statSync } from "node:fs";
import { mkdtemp, mkdir, readdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { RETIRED_WORKSPACE_ENTRIES, syncWorkspaceAgentFiles } from "../electron/workspace-init";

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path) : path.endsWith(".md") ? [path] : [];
  });
}
const agyFiles = ["AGENTS.md", ...files(".agents")];

describe("Agy writes JSON only (#379)", () => {
  it("no skill, workflow, or AGENTS.md line asks for a Markdown output", () => {
    for (const path of agyFiles) {
      const text = readFileSync(path, "utf8");
      expect(text, path).not.toMatch(/(?:Update or create|Save requested outputs|write a human-readable)[^\n]*\.md`/i);
      expect(text, path).not.toMatch(/mock_interview_<n>\.md|feedback_<n>\.md|career_evidence\.md/);
    }
    expect(readFileSync("AGENTS.md", "utf8")).toMatch(/Agy writes JSON only/);
  });

  it("the letter and resume revisions read the run and context, never the posting or evaluation.md", () => {
    for (const skill of ["jobsensei-application-writer", "jobsensei-resume-tailor"]) {
      const text = readFileSync(`.agents/skills/${skill}/SKILL.md`, "utf8");
      const reads = text.slice(text.indexOf("read `.sensei/application_run.json`"), text.indexOf("\n", text.indexOf("read `.sensei/application_run.json`")));
      expect(reads, skill).not.toMatch(/`original_jd\.md`|`evaluation\.md`,/);
    }
  });

  it("retired skills are gone from the repo and removed from existing workspaces", async () => {
    for (const name of ["jobsensei-job-match", "jobsensei-job-intake", "jobsensei-interview-coach"]) {
      expect(RETIRED_WORKSPACE_ENTRIES).toContain(`skills/${name}`);
      expect(() => statSync(`.agents/skills/${name}`)).toThrow();
    }
    const workspace = await mkdtemp(join(tmpdir(), "sensei-retired-"));
    await mkdir(join(workspace, ".agents", "skills", "jobsensei-job-match"), { recursive: true });
    await writeFile(join(workspace, ".agents", "skills", "jobsensei-job-match", "SKILL.md"), "old copy");
    await syncWorkspaceAgentFiles(workspace, { sourceRoots: [process.cwd()] });
    expect(await readdir(join(workspace, ".agents", "skills"))).not.toContain("jobsensei-job-match");
  });
});
