// The company of a posting (#415): a job site is never the company, a recruiting agency makes the company unknown
// (kept as `via`), and the saved file and its details always name the same company. Every company is fictional.
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { extractJobDescription, setStagedCompany, stageLinkJobDescription, stagePastedJobDescription } from "../electron/jd-fetch";
import { splitPageTitle } from "../electron/posting-clean";
import { agencyName, companyForJobId, isJobSiteName, UNNAMED_CLIENT } from "../src/shared/posting-company";
import { buildCoverLetterBrief } from "../electron/evidence-snapshot";

const DUTIES = Array.from({ length: 10 }, (_, index) => `<li>Run technical discovery and build demo ${index + 1} for prospective customers with the sales team.</li>`).join("");
const REQUIREMENTS = "<h2>Requirements</h2><ul><li>3+ years in a customer-facing technical role</li><li>Comfort with APIs and SQL</li></ul>";

/** A job site's page with no structured data: the company only appears in the title and the page text. */
const sitePage = (title: string, intro = "") => `<html><head><title>${title}</title></head><body><main>
<h1>Solutions Engineer</h1><p>Northwind Analytics</p>${intro}<h2>About the role</h2><ul>${DUTIES}</ul>${REQUIREMENTS}
<footer>Built In is the online community for startups and tech companies. Find jobs on Built In.</footer></main></body></html>`;

const AGENCY = "<p>Brightpath Talent is recruiting for this role on behalf of our client. Our client is a fast-growing software company.</p>";

function fakeFetch(pages: Record<string, string>): typeof fetch {
  return (async (input: string | URL | Request) => {
    const body = pages[String(input)];
    return body === undefined ? new Response("not found", { status: 404 }) : new Response(body, { status: 200 });
  }) as typeof fetch;
}

const temps: string[] = [];
async function workspace(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "posting-company-"));
  temps.push(dir);
  return dir;
}
afterEach(async () => { await Promise.all(temps.splice(0).map((dir) => rm(dir, { recursive: true, force: true }))); });

const headerCompany = (markdown: string) => markdown.match(/^\*\*Company:\*\*\s*(.+?)\s*$/m)?.[1] ?? null;

describe("job sites are never the company", () => {
  it("knows job sites by name, with or without spacing and case", () => {
    for (const name of ["Built In", "builtin", "LinkedIn", "Indeed", "Glassdoor", "Wellfound", "Dice", "ZipRecruiter", "Welcome to the Jungle"]) expect(isJobSiteName(name)).toBe(true);
    for (const name of ["Northwind Analytics", "Indeedly", "Built Interiors"]) expect(isJobSiteName(name)).toBe(false);
  });

  it("splits \"Role - Company | Site\" into the role and the company", () => {
    expect(splitPageTitle("Solutions Engineer - Northwind Analytics | Built In")).toEqual({ title: "Solutions Engineer", company: "Northwind Analytics" });
    expect(splitPageTitle("Northwind Analytics hiring Solutions Engineer in Denver, CO | LinkedIn")).toEqual({ title: "Solutions Engineer", company: "Northwind Analytics" });
    expect(splitPageTitle("Solutions Engineer at Northwind Analytics | Wellfound")).toEqual({ title: "Solutions Engineer", company: "Northwind Analytics" });
    // A site suffix alone leaves the title without a company.
    expect(splitPageTitle("Solutions Engineer | Dice")).toEqual({ title: "Solutions Engineer", company: null });
  });

  it("reads a Built In-style page: the employer from the title, never the site", () => {
    const extracted = extractJobDescription(sitePage("Solutions Engineer - Northwind Analytics | Built In"), "https://builtin.com/job/solutions-engineer/100");
    expect(extracted.title).toBe("Solutions Engineer");
    expect(extracted.company).toBe("Northwind Analytics");
    expect(headerCompany(extracted.markdown)).toBe("Northwind Analytics");
  });

  it("drops a job site named as the hiring organization in structured data", () => {
    const html = `<html><head><title>Solutions Engineer | Dice</title><script type="application/ld+json">${JSON.stringify({ "@type": "JobPosting", title: "Solutions Engineer", hiringOrganization: { name: "Dice" }, description: `<ul>${DUTIES}</ul>${REQUIREMENTS}` })}</script></head><body></body></html>`;
    expect(extractJobDescription(html, "https://www.dice.com/job-detail/abc").company).toBeNull();
  });
});

describe("recruiting agencies", () => {
  it("finds the agency named beside client wording", () => {
    expect(agencyName("Brightpath Talent is recruiting for this role on behalf of our client.", "Brightpath Talent")).toBe("Brightpath Talent");
    expect(agencyName("We are partnering with our client, a fintech, to hire an engineer.", "Brightpath Talent")).toBe("Brightpath Talent");
    expect(agencyName("Northwind builds tools for its clients. Our client success team is growing.", "Northwind")).toBeNull();
  });

  it("an agency posting has no company; the agency is kept as via and the job ID uses it", async () => {
    const root = await workspace();
    const url = "https://builtin.com/job/solutions-engineer/200";
    const page = sitePage("Solutions Engineer - Brightpath Talent | Built In", AGENCY).replace("<p>Northwind Analytics</p>", "<p>Brightpath Talent</p>");
    const meta = await stageLinkJobDescription(root, url, "paste-agency1", fakeFetch({ [url]: page }));
    expect(meta).toMatchObject({ company: null, via: "Brightpath Talent", title: "Solutions Engineer" });
    const markdown = await readFile(join(root, ".sensei", "staged-jds", "paste-agency1.md"), "utf8");
    expect(headerCompany(markdown)).toBeNull();
    // The user doesn't know the client: the job is saved as an unnamed client, its ID kept apart from other agency jobs.
    const named = await setStagedCompany(root, "paste-agency1", UNNAMED_CLIENT);
    expect(named).toMatchObject({ company: UNNAMED_CLIENT, via: "Brightpath Talent", suggestedJobId: "brightpath-talent-client-solutions-engineer" });
    expect(headerCompany(await readFile(join(root, ".sensei", "staged-jds", "paste-agency1.md"), "utf8"))).toBe(UNNAMED_CLIENT);
    expect(companyForJobId(UNNAMED_CLIENT, null)).toBe("unnamed client");
  });

  it("a pasted agency posting is treated the same way", async () => {
    const root = await workspace();
    const text = `Solutions Engineer\nCompany: Brightpath Talent\n\nBrightpath Talent is recruiting for this role on behalf of our client. Our client is a fast-growing software company.\n\nAbout the role\n${Array.from({ length: 8 }, (_, i) => `- Build demo ${i + 1} for prospective customers with the sales team.`).join("\n")}\n\nRequirements\n- 3+ years in a customer-facing technical role`;
    const meta = await stagePastedJobDescription(root, text, "paste-agency2");
    expect(meta).toMatchObject({ company: null, via: "Brightpath Talent" });
  });

  it("the letter brief for an unnamed client never names the agency or a company", () => {
    const jd = `# Solutions Engineer\n\n**Company:** ${UNNAMED_CLIENT}  \n**Source:** https://builtin.com/job/x/1\n\nBrightpath Talent is recruiting for this role on behalf of our client. Our client is a fast-growing software company.\n\n## Requirements\n- APIs\n`;
    const brief = buildCoverLetterBrief(jd, null, null)!;
    const text = JSON.stringify(brief);
    expect(text).not.toContain(`at ${UNNAMED_CLIENT}`);
    expect(brief.prohibitedPatterns).toContain("Brightpath Talent");
    expect(text).toMatch(/kind of company the posting describes/);
  });
});

describe("the company is written once", () => {
  const cases: Array<[string, string, string]> = [
    ["job site title", "https://builtin.com/job/solutions-engineer/300", sitePage("Solutions Engineer - Northwind Analytics | Built In")],
    ["agency", "https://builtin.com/job/solutions-engineer/301", sitePage("Solutions Engineer - Brightpath Talent | Built In", AGENCY)],
    ["company page", "https://careers.northwind.example/jobs/9", sitePage("Solutions Engineer - Northwind Analytics")],
  ];
  for (const [name, url, page] of cases) {
    it(`the saved file and its details agree (${name})`, async () => {
      const root = await workspace();
      const meta = await stageLinkJobDescription(root, url, "paste-once1", fakeFetch({ [url]: page }));
      const markdown = await readFile(join(root, ".sensei", "staged-jds", "paste-once1.md"), "utf8");
      const saved = JSON.parse(await readFile(join(root, ".sensei", "staged-jds", "paste-once1.json"), "utf8"));
      expect(headerCompany(markdown)).toBe(meta.company);
      expect(saved.company).toBe(meta.company);
    });
  }
});
