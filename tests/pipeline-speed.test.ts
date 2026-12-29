import { mkdtemp, readFile, rm, utimes, writeFile, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { expandBundleBaselines, recordRunDuration } from "../electron/application-finalize";
import { extractJobDescription, fetchJobDescription, htmlToText, suggestJobId } from "../electron/jd-fetch";
import { stageFetchedJobDescription, writeRunTiming } from "../electron/evidence-snapshot";
import type { ApplicationBundle, ApplicationContext, EvidenceSnapshot } from "../src/shared/schemas";

const temps: string[] = [];
async function temp(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "sensei-speed-"));
  temps.push(dir);
  return dir;
}
afterEach(async () => { await Promise.all(temps.splice(0).map((dir) => rm(dir, { recursive: true, force: true }))); });

const canonical = {
  employers: [
    { name: "Northstar Labs", originalBulletCount: 3, originalBullets: ["Built API integrations.", "Supported onboarding.", "Wrote runbooks."] },
    { name: "Earlier Co", originalBulletCount: 2, originalBullets: ["Built dashboards.", "Maintained ETL jobs."] },
  ],
} as unknown as NonNullable<EvidenceSnapshot["canonicalResume"]>;

const context = {
  schemaVersion: 2,
  resumeTemplate: {
    employers: [
      { name: "Northstar Labs", baselineBullets: [
        { text: "Built API integrations.", evidenceIds: ["context:bank:api"] },
        { text: "Supported onboarding.", evidenceIds: [] },
        { text: "Wrote runbooks.", evidenceIds: [] },
      ] },
      { name: "Earlier Co", baselineBullets: [
        { text: "Built dashboards.", evidenceIds: [] },
        { text: "Maintained ETL jobs.", evidenceIds: [] },
      ] },
    ],
  },
} as unknown as ApplicationContext;

function bundle(employers: ApplicationBundle["resume"]["employers"]): ApplicationBundle {
  return {
    schemaVersion: 1, applicationRunId: "run", evidenceSnapshotId: "snap", canonicalBaselineId: "base", evaluationMarkdown: "# Eval",
    resume: { skillsLines: [{ text: "**Engineering:** APIs", evidenceIds: ["context:a"] }], employers },
    coverLetter: { date: "Today", recipientLines: ["Hiring Manager"], salutation: "Dear Hiring Manager,", bodyParagraphs: [{ sentences: [{ text: "I build things.", evidenceIds: [] }] }], closing: "Sincerely," },
    excludedClaims: [], warnings: [],
  };
}

describe("smaller bundles: baseline references and omitted employers", () => {
  it("expands { baseline: N } and fills omitted employers from the base resume, in base-resume order", () => {
    const expanded = expandBundleBaselines(bundle([
      { name: "Northstar Labs", bullets: [{ text: "Led partner onboarding for enterprise clients.", evidenceIds: ["context:x"] }, { baseline: 1 }, { baseline: 3 }] },
    ]), canonical, context);

    expect(expanded.resume.employers.map((employer) => employer.name)).toEqual(["Northstar Labs", "Earlier Co"]);
    expect(expanded.resume.employers[0]!.bullets).toEqual([
      { text: "Led partner onboarding for enterprise clients.", evidenceIds: ["context:x"] },
      { text: "Built API integrations.", evidenceIds: ["context:bank:api"] },
      { text: "Wrote runbooks.", evidenceIds: [] },
    ]);
    expect(expanded.resume.employers[1]!.bullets.map((bullet) => bullet.text)).toEqual(["Built dashboards.", "Maintained ETL jobs."]);
  });

  it("rejects a reference to a base-resume bullet that doesn't exist", () => {
    expect(() => expandBundleBaselines(bundle([{ name: "Northstar Labs", bullets: [{ baseline: 9 }] }]), canonical, context)).toThrow();
  });
});

describe("jd:fetch", () => {
  const posting = `<html><head><title>Careers</title>
    <script type="application/ld+json">${JSON.stringify({
      "@context": "https://schema.org", "@type": "JobPosting", title: "Solutions Engineer",
      hiringOrganization: { name: "Acme, Inc." },
      jobLocation: { address: { addressLocality: "Portland", addressRegion: "OR", addressCountry: "US" } },
      description: `<p>We help teams ship.</p><h2>What you'll do</h2><ul><li>Guide customers through onboarding &amp; setup.</li><li>${"Partner with engineering on integrations. ".repeat(12)}</li></ul>`,
    })}</script></head><body><div id="app"></div></body></html>`;

  it("prefers embedded JobPosting data and produces readable Markdown", () => {
    const extracted = extractJobDescription(posting, "https://jobs.example.com/1");
    expect(extracted.title).toBe("Solutions Engineer");
    expect(extracted.company).toBe("Acme, Inc.");
    expect(extracted.location).toBe("Portland, OR, US");
    expect(extracted.suggestedJobId).toBe("acme-solutions-engineer");
    expect(extracted.markdown).toContain("# Solutions Engineer");
    expect(extracted.markdown).toContain("- Guide customers through onboarding & setup.");
    expect(extracted.markdown).not.toContain("<li>");
  });

  it("strips scripts and tags from plain pages", () => {
    expect(htmlToText("<script>evil()</script><p>Hello <b>world</b></p>")).toBe("Hello **world**");
    // Lever-style escaped line breaks in the text become real ones, not a literal "\n".
    expect(htmlToText("<p>First part.</p>\\n<p>Pay: $120,000 a year</p>")).toBe("First part.\n\nPay: $120,000 a year");
    expect(suggestJobId("Northstar Labs LLC", "Data Analyst II")).toBe("northstar-labs-data-analyst-ii");
  });

  it("stages the posting, then the snapshot step creates the job folder from it", async () => {
    const workspace = await temp();
    const fetcher = (async () => new Response(posting, { status: 200 })) as unknown as typeof fetch;
    const fetched = await fetchJobDescription(workspace, "https://jobs.example.com/1", fetcher);
    const startedAt = await stageFetchedJobDescription(workspace, "acme-solutions-engineer");
    expect(startedAt).toBe(fetched.fetchedAt);
    expect(await readFile(join(workspace, "jobs", "acme-solutions-engineer", "original_jd.md"), "utf8")).toContain("# Solutions Engineer");
  });

  it("reads Oracle Cloud career-site postings through their public job API", async () => {
    const workspace = await temp();
    const requested: string[] = [];
    const fetcher = (async (input: string) => {
      requested.push(String(input));
      return new Response(JSON.stringify({ items: [{
        Title: "Support Analyst III",
        PrimaryLocation: "Remote, United States",
        ExternalDescriptionStr: "<div><p>Help customers connect their data.</p><ul>" + "<li>Fix sync issues across integrations and explain the cause.</li>".repeat(10) + "</ul></div>",
        ExternalResponsibilitiesStr: "",
        ExternalQualificationsStr: "<p>3+ years supporting SaaS customers.</p>",
      }] }), { status: 200, headers: { "Content-Type": "application/json" } });
    }) as unknown as typeof fetch;
    const fetched = await fetchJobDescription(workspace, "https://northstar.fa.oraclecloud.com/hcmUI/CandidateExperience/en/sites/CX_1001/job/123456?location=Remote", fetcher);
    expect(requested[0]).toContain("https://northstar.fa.oraclecloud.com/hcmRestApi/resources/latest/recruitingCEJobRequisitionDetails?");
    expect(decodeURIComponent(requested[0]!)).toContain('finder=ById;Id="123456",siteNumber=CX_1001');
    expect(fetched).toMatchObject({ title: "Support Analyst III", location: "Remote, United States", company: null });
    expect(fetched.markdown).toContain("# Support Analyst III");
    expect(fetched.markdown).toContain("Fix sync issues across integrations");
    expect(fetched.markdown).toContain("3+ years supporting SaaS customers.");
  });

  it("refuses JavaScript-only pages so the user is asked to paste the JD", async () => {
    const workspace = await temp();
    const fetcher = (async () => new Response("<html><body><div id='root'></div></body></html>", { status: 200 })) as unknown as typeof fetch;
    await expect(fetchJobDescription(workspace, "https://jobs.example.com/2", fetcher)).rejects.toThrow(/Stop here: ask the user to paste the job description/);
  });
});

describe("run timing", () => {
  it("records the end-to-end duration at finalize", async () => {
    const workspace = await temp();
    const state = join(workspace, "jobs", "job-1", ".sensei");
    await mkdir(state, { recursive: true });
    await writeFile(join(state, "run_timing.json"), JSON.stringify({ startedAt: "2026-10-24T10:00:00.000Z", snapshotAt: "2026-10-24T10:00:05.000Z" }));
    expect(await recordRunDuration(workspace, "job-1", new Date("2026-10-24T10:00:52.000Z"))).toBe(52);
    expect(JSON.parse(await readFile(join(state, "run_timing.json"), "utf8")).durationSeconds).toBe(52);
  });

  it("starts the clock when the draft starts, never at an old posting's date (#458)", async () => {
    const workspace = await temp();
    const job = join(workspace, "jobs", "job-old");
    await mkdir(job, { recursive: true });
    await writeFile(join(job, "original_jd.md"), "# Old posting");
    await utimes(join(job, "original_jd.md"), new Date("2026-08-08T00:00:00Z"), new Date("2026-08-08T00:00:00Z"));
    const now = new Date();
    await writeRunTiming(workspace, "job-old", "2026-08-08T00:00:00.000Z", now);
    const timing = JSON.parse(await readFile(join(job, ".sensei", "run_timing.json"), "utf8"));
    expect(timing).toMatchObject({ startedAt: now.toISOString(), fetchedAt: "2026-08-08T00:00:00.000Z" });
    expect(await recordRunDuration(workspace, "job-old", new Date(now.getTime() + 90_000))).toBe(90);
    // A posting Agy loaded a minute ago: the run started then.
    await mkdir(join(workspace, ".sensei"), { recursive: true });
    await writeFile(join(workspace, ".sensei", "fetched_jd.md"), "# Posting");
    const loaded = new Date(Date.now() - 60_000);
    await utimes(join(workspace, ".sensei", "fetched_jd.md"), loaded, loaded);
    await writeRunTiming(workspace, "job-old", null, new Date());
    expect(Math.abs(Date.parse(JSON.parse(await readFile(join(job, ".sensei", "run_timing.json"), "utf8")).startedAt) - loaded.getTime())).toBeLessThan(1500);
  });
});

describe("slim application context", () => {
  it("drops duplicated and unused model-facing fields but keeps what the finalizer needs", async () => {
    const { serializeCompactApplicationContext } = await import("../electron/evidence-snapshot");
    const slim = JSON.parse(serializeCompactApplicationContext({
      schemaVersion: 2,
      candidate: { fullName: "Alex Morgan", artifactPrefix: "Alex_Morgan", transitionSummary: "", preferredRoleFamilies: [], storyGuidance: ["dup"], voiceGuidance: ["dup"] },
      resumeTemplate: { baselineId: "b", originalSkillsLines: [], editableSkillCategories: [], employers: [
        { name: "Northstar Labs", originalBulletCount: 1, originalBullets: ["Built APIs."], baselineBullets: [{ text: "Built APIs.", evidenceIds: [] }] },
      ] },
      evidenceRows: [{ evidenceId: "context:a", claim: "Built APIs.", scope: "", employer: "Northstar Labs", project: "API", sourcePath: "context/structured/work.md", sourceFamily: null, timeline: "current", eligibility: "eligible", maximumClassification: "direct", sourceAuthority: "primary" }],
    } as never));
    expect(slim.candidate.storyGuidance).toBeUndefined();
    expect(slim.resumeTemplate.employers[0].originalBullets).toBeUndefined();
    expect(slim.resumeTemplate.employers[0].baselineBullets).toHaveLength(1);
    expect(slim.evidenceRows[0].sourcePath).toBeUndefined();
    expect(slim.evidenceRows[0].evidenceId).toBe("context:a");
  });
});

describe("one plain bullet instruction (speed, 2026-11-11)", () => {
  it("tells Agy per role what to rewrite and keep, with no competing targets", async () => {
    const { bulletPlanLine } = await import("../electron/evidence-snapshot");
    const { applicationResumePlanSchema } = await import("../src/shared/schemas");
    const plan = applicationResumePlanSchema.parse({
      employerTargets: [
        // An older plan's "targetBullets" still reads as the maximum.
        { employer: "Northstar Labs", baseBullets: 5, targetBullets: 6, rewriteUpTo: 4 },
        { employer: "Acme Corp", baseBullets: 3, maxBullets: 3, rewriteUpTo: 0 },
      ],
      // Fields the old plan sent are dropped, so Agy never sees them again.
      targetTailoredBulletMin: 4, targetCareerAnchorBullets: 7,
    });
    expect(Object.keys(plan)).not.toContain("targetTailoredBulletMin");
    expect(Object.keys(plan)).not.toContain("targetCareerAnchorBullets");
    const line = bulletPlanLine(plan);
    expect(line).toContain("Northstar Labs has 5 base bullets. Rewriting is the exception. Rewrite a bullet (as text) only when it shows a requirement or keyword");
    expect(line).toContain("At most 4; this is a limit, not a target");
    expect(line).toContain("add 1 new supported bullet (6 at most) when a row about this role shows a required item of this job that none of its bullets shows");
    expect(plan.employerTargets[0]).toMatchObject({ maxBullets: 6 });
    expect(line).toContain("Acme Corp: leave out of the bundle");
    const { readFileSync } = await import("node:fs");
    const skill = readFileSync(new URL("../.agents/skills/jobsensei-application-pipeline/SKILL.md", import.meta.url), "utf8");
    expect(skill).not.toMatch(/16[–-]20 words/);
    expect(skill).toContain("The app writes the must-have table");
    expect(skill).not.toMatch(/create only `\.sensei\/application_bundle\.json`/);
  });
});
