// More applicant systems (#416): BambooHR, Breezy, Personio, and Rippling, for job links and Job Search's company
// boards. Fixtures follow each system's real public data shape (checked on live boards 2026-12-09); every company,
// job, and slug here is fictional.
import { describe, expect, it } from "vitest";
import { boardRef, boardUrl, singlePosting, boardOf } from "../src/shared/boards";
import { listBoardJobs, boardPostingHtml } from "../electron/job-boards";
import { fetchAndClean } from "../electron/jd-fetch";
import { jobSearchSettingsSchema } from "../src/shared/job-search";

const DUTIES = Array.from({ length: 10 }, (_, i) => `<li>Plan and run onboarding step ${i + 1} for new customers with the support team.</li>`).join("");
const DESCRIPTION = `<p><strong>About the role</strong></p><ul>${DUTIES}</ul><p><strong>Qualifications</strong></p><ul><li>3+ years in customer onboarding</li></ul>`;

function fakeFetch(pages: Record<string, string>, seen: string[] = []): typeof fetch {
  return (async (input: string | URL | Request) => {
    const url = String(input);
    seen.push(url);
    const body = pages[url];
    return body === undefined ? new Response("not found", { status: 404 }) : new Response(body, { status: 200 });
  }) as typeof fetch;
}

const BAMBOO_LIST = JSON.stringify({ meta: { totalCount: 2 }, result: [
  { id: "41", jobOpeningName: "Onboarding Specialist", departmentLabel: "Support", location: { city: "Denver", state: "Colorado" }, isRemote: null, locationType: "2" },
  { id: "42", jobOpeningName: "Support Lead", location: { city: null, state: null }, isRemote: true, locationType: "1" },
] });
const BAMBOO_DETAIL = JSON.stringify({ meta: {}, result: { jobOpening: { jobOpeningShareUrl: "https://northwind.bamboohr.com/careers/41", jobOpeningName: "Onboarding Specialist", location: { city: "Denver", state: "Colorado", addressCountry: "United States" }, description: DESCRIPTION, compensation: "$70K - $85K", datePosted: "2026-11-30" } } });
const BREEZY_LIST = JSON.stringify([{ id: "a1b2c3", friendly_id: "a1b2c3-onboarding-specialist", name: "Onboarding Specialist", url: "https://northwind.breezy.hr/p/a1b2c3-onboarding-specialist", published_date: "2026-12-02T19:41:25.596Z", location: { name: "Denver, CO", is_remote: false }, locations: [{ name: "Denver, CO", is_remote: false }, { name: "Austin, TX", is_remote: false }], salary: "$35 / hour", company: { name: "Northwind Analytics", friendly_id: "northwind" } }]);
const PERSONIO_XML = `<?xml version="1.0" encoding="UTF-8"?><workzag-jobs><position><id>9001</id><subcompany>Northwind Analytics GmbH</subcompany><office>Berlin</office><additionalOffices><office>Munich</office></additionalOffices><department>Support</department><name>Onboarding Specialist (d/f/m)</name><jobDescriptions><jobDescription><name>The Role</name><value><![CDATA[<p>Short intro</p>]]></value></jobDescription></jobDescriptions><jobDescriptionCombined><![CDATA[ <h1>The Role</h1>${DESCRIPTION} ]]></jobDescriptionCombined><employmentType>permanent</employmentType><createdAt>2026-12-03T10:48:56+00:00</createdAt><applyUrl>https://northwind.jobs.personio.de/job/9001</applyUrl></position></workzag-jobs>`;
const RIPPLING_PAGE = (page: number) => JSON.stringify({ items: page === 0
  ? [{ id: "6b1f0c2e-1111-4a2b-9c3d-000000000001", name: "Onboarding Specialist", url: "https://ats.rippling.com/northwind/jobs/6b1f0c2e-1111-4a2b-9c3d-000000000001", locations: [{ name: "Denver, CO", workplaceType: "HYBRID" }] },
     { id: "6b1f0c2e-1111-4a2b-9c3d-000000000001", name: "Onboarding Specialist", url: "https://ats.rippling.com/northwind/jobs/6b1f0c2e-1111-4a2b-9c3d-000000000001", locations: [{ name: "Austin, TX", workplaceType: "HYBRID" }] }]
  : [{ id: "6b1f0c2e-1111-4a2b-9c3d-000000000002", name: "Support Lead", url: "https://ats.rippling.com/northwind/jobs/6b1f0c2e-1111-4a2b-9c3d-000000000002", locations: [{ name: "Remote (US)", workplaceType: "REMOTE" }] }],
  page, pageSize: 100, totalItems: 3, totalPages: 2 });

describe("links on the new applicant systems", () => {
  it("knows each system's company board and single postings", () => {
    expect(boardRef("https://northwind.bamboohr.com/careers/41")).toEqual({ board: "bamboohr", slug: "northwind" });
    expect(boardRef("https://northwind.breezy.hr/p/a1b2c3-onboarding-specialist")).toEqual({ board: "breezy", slug: "northwind" });
    expect(boardRef("https://northwind.jobs.personio.de/job/9001")).toEqual({ board: "personio", slug: "northwind" });
    expect(boardRef("https://northwind.jobs.personio.com/")).toEqual({ board: "personio", slug: "northwind" });
    expect(boardRef("https://ats.rippling.com/northwind/jobs/6b1f0c2e-1111-4a2b-9c3d-000000000001")).toEqual({ board: "rippling", slug: "northwind" });
    expect(boardRef("https://www.bamboohr.com/careers")).toBeNull();
    expect(boardUrl({ board: "personio", slug: "northwind" })).toBe("https://northwind.jobs.personio.de");
    expect(singlePosting("https://northwind.bamboohr.com/careers")).toBe(false);
    expect(singlePosting("https://northwind.bamboohr.com/careers/41")).toBe(true);
    expect(singlePosting("https://northwind.breezy.hr/")).toBe(false);
    expect(singlePosting("https://ats.rippling.com/northwind/jobs")).toBe(false);
    expect(boardOf("https://northwind.breezy.hr/p/x")).toBe("breezy");
  });

  it("Job Search accepts the new boards as watched companies", () => {
    const settings = jobSearchSettingsSchema.parse({ watched: [{ board: "personio", slug: "northwind" }, { board: "rippling", slug: "northwind" }] });
    expect(settings.watched.map((company) => company.board)).toEqual(["personio", "rippling"]);
  });
});

describe("company boards for Job Search", () => {
  it("BambooHR: the list, then each job's text from its detail data", async () => {
    const fetcher = fakeFetch({ "https://northwind.bamboohr.com/careers/list": BAMBOO_LIST, "https://northwind.bamboohr.com/careers/41/detail": BAMBOO_DETAIL });
    const jobs = await listBoardJobs({ board: "bamboohr", slug: "northwind" }, fetcher);
    expect(jobs.map((job) => [job.title, job.url, job.location, job.workplace])).toEqual([
      ["Onboarding Specialist", "https://northwind.bamboohr.com/careers/41", "Denver, Colorado", "hybrid"],
      ["Support Lead", "https://northwind.bamboohr.com/careers/42", null, "remote"],
    ]);
    expect(await boardPostingHtml({ board: "bamboohr", slug: "northwind" }, jobs[0]!, fetcher)).toContain("onboarding step 10");
  });

  it("Breezy: company, places, pay, and date from the list", async () => {
    const [job] = await listBoardJobs({ board: "breezy", slug: "northwind" }, fakeFetch({ "https://northwind.breezy.hr/json": BREEZY_LIST }));
    expect(job).toMatchObject({ title: "Onboarding Specialist", company: "Northwind Analytics", locations: ["Denver, CO", "Austin, TX"], pay: "$35 / hour", postedAt: "2026-12-02", descriptionHtml: null });
  });

  it("Personio: the feed's own name, company, offices, and full text, never a section heading", async () => {
    const [job] = await listBoardJobs({ board: "personio", slug: "northwind" }, fakeFetch({ "https://northwind.jobs.personio.de/xml?language=en": PERSONIO_XML }));
    expect(job).toMatchObject({ title: "Onboarding Specialist (d/f/m)", company: "Northwind Analytics GmbH", location: "Berlin", locations: ["Berlin", "Munich"], url: "https://northwind.jobs.personio.de/job/9001", postedAt: "2026-12-03", postingId: "9001" });
    expect(job!.descriptionHtml).toContain("onboarding step 10");
  });

  it("Rippling: every page read, one job per posting with all its places", async () => {
    const seen: string[] = [];
    const jobs = await listBoardJobs({ board: "rippling", slug: "northwind" }, fakeFetch({
      "https://ats.rippling.com/api/v2/board/northwind/jobs?page=0&pageSize=100": RIPPLING_PAGE(0),
      "https://ats.rippling.com/api/v2/board/northwind/jobs?page=1&pageSize=100": RIPPLING_PAGE(1),
    }, seen));
    expect(seen).toHaveLength(2);
    expect(jobs.map((job) => [job.title, job.locations, job.workplace])).toEqual([
      ["Onboarding Specialist", ["Denver, CO", "Austin, TX"], "hybrid"],
      ["Support Lead", ["Remote (US)"], "remote"],
    ]);
  });
});

describe("single posting links", () => {
  it("reads a BambooHR link from its detail data; the company stays unknown (the page is titled BambooHR)", async () => {
    const url = "https://northwind.bamboohr.com/careers/41";
    const { extracted } = await fetchAndClean(url, fakeFetch({ "https://northwind.bamboohr.com/careers/41/detail": BAMBOO_DETAIL }), { render: false });
    expect(extracted).toMatchObject({ title: "Onboarding Specialist", company: null, url });
    expect(extracted.markdown).toContain("onboarding step 10");
    expect(extracted.markdown).toContain("$70K");
  });

  it("reads a Personio link from the company's feed, with its company", async () => {
    const url = "https://northwind.jobs.personio.de/job/9001";
    const { extracted } = await fetchAndClean(url, fakeFetch({ "https://northwind.jobs.personio.de/xml?language=en": PERSONIO_XML }), { render: false });
    expect(extracted).toMatchObject({ title: "Onboarding Specialist (d/f/m)", company: "Northwind Analytics GmbH", url });
    expect(extracted.markdown).toContain("onboarding step 10");
  });
});
