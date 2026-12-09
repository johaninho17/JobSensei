// A small fictional workspace (Alex Morgan, Northstar Labs) with one job, ready for a snapshot.
import { mkdtemp, mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildContextManifest } from "../../electron/context";

export async function workspace(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "sensei-stale-"));
  for (const dir of [".sensei", "context/structured", "resumes", "jobs/sample-role", "profile"]) await mkdir(join(root, dir), { recursive: true });
  const bullets = ["Supported API integrations.", "Documented integration setup.", "Tested SDK examples.", "Troubleshot authentication failures.", "Translated customer requirements.", "Coordinated implementation feedback.", "Built internal workflow tools.", "Reviewed data mappings.", "Added automated checks.", "Supported deployment validation."];
  await Promise.all([
    writeFile(join(root, "resumes", "base.md"), `# **ALEX MORGAN**\nalex@example.com\n\n## **SKILLS**\n**Engineering:** TypeScript\n\n## **PROFESSIONAL EXPERIENCE**\n### **Northstar Labs**\n*Solutions Engineer* | *2024 - Present*\n${bullets.map((bullet) => `- ${bullet}`).join("\n")}\n\n## **EDUCATION**\n### **Example University**\nBachelor of Science\n`),
    writeFile(join(root, "context", "denylist.md"), "# Career Claim Denylist\n"),
    writeFile(join(root, "context", "structured", "work.md"), `# Work\n\n- source_role: direct project notes\n- confidence: high\n\n| Evidence ID | Year | Project | Explicit claim | Scope note | Source locator | Confidence | Public use |\n| --- | --- | --- | --- | --- | --- | --- | --- |\n| context:work:api | 2025 | Northstar Labs | Configured and tested API integrations for customer workflows. | Configuration and testing scope. | Notes | high | eligible |\n| context:work:docs | 2025 | Northstar Labs | Wrote setup guides for customer integrations. | Documentation scope. | Notes | high | eligible |\n`),
    writeFile(join(root, "profile", "candidate.json"), JSON.stringify({ schemaVersion: 1, identity: { fullName: "Alex Morgan", artifactPrefix: "Alex_Morgan" }, sources: { baseResumePath: "resumes/base.md" }, career: {}, preferences: { resume: {}, coverLetter: {} }, truth: {}, updatedAt: "2026-11-10T00:00:00.000Z" })),
    writeFile(join(root, "jobs", "sample-role", "job.json"), JSON.stringify({ company: "Sample", title: "Engineer" })),
    writeFile(join(root, "jobs", "sample-role", "original_jd.txt"), "Sample needs API integration and customer workflow experience."),
  ]);
  await buildContextManifest(root, { structuredPaths: ["context/structured/work.md"], broadPaths: [], careerPaths: [], jobPaths: [], jobIds: [] }, { baseResumePath: "resumes/base.md", secondaryResumePaths: [], linkedinProfilePath: null });
  return root;
}
