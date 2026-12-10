/**
 * Public job boards (Ashby, Greenhouse, Lever, BambooHR, Breezy, Personio, Rippling) publish every company's live
 * postings as JSON (Personio as XML), free and without sign-in. Job Search uses them to swap a dead link for the company's live posting with the same title, to read
 * posted dates, and to check watched companies without Agy.
 */

import { boardKey, boardRef, type BoardId, type BoardRef } from "../src/shared/boards";
import { leverPay } from "../src/shared/pay";
export { leverPay };
import { appFetch } from "./app-fetch";
import { bambooPosting, iso, personioJobs, place, record, str, texts, workplaceOf, type BoardJob } from "./ats-feeds";
export { bambooPosting, personioJobs, type BoardJob };

export { boardKey, boardRef, type BoardId, type BoardRef };

/** Ashby's compensation panel ("$145K – $175K • Offers Equity"): the salary summary, else the tier summary. */
export function ashbyPay(value: unknown): string | null {
  const fields = (value ?? {}) as { scrapeableCompensationSalarySummary?: unknown; compensationTierSummary?: unknown };
  const text = [fields.scrapeableCompensationSalarySummary, fields.compensationTierSummary].find((entry): entry is string => typeof entry === "string" && /\d/.test(entry));
  return text ? text.replace(/\s+/g, " ").trim() : null;
}

/** Every live posting on one company's board. Throws when the board can't be read. */
export async function listBoardJobs(ref: BoardRef, fetcher: typeof fetch = appFetch): Promise<BoardJob[]> {
  const get = async (url: string) => {
    const response = await fetcher(url, { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(15_000) });
    if (!response.ok) throw new Error(`The ${ref.board} board for ${ref.slug} returned HTTP ${response.status}.`);
    return response.json() as Promise<unknown>;
  };
  const slug = encodeURIComponent(ref.slug);
  if (ref.board === "bamboohr") return bambooJobs(ref.slug, await get(`https://${slug}.bamboohr.com/careers/list`));
  if (ref.board === "breezy") return breezyJobs(await get(`https://${slug}.breezy.hr/json`));
  if (ref.board === "personio") {
    const response = await fetcher(`https://${slug}.jobs.personio.de/xml?language=en`, { headers: { Accept: "application/xml" }, signal: AbortSignal.timeout(15_000) });
    if (!response.ok) throw new Error(`The personio board for ${ref.slug} returned HTTP ${response.status}.`);
    return personioJobs(await response.text());
  }
  if (ref.board === "rippling") {
    // Paged (100 a page), one row per place: rows of the same job are merged. Capped so a huge board stays quick.
    const rows: unknown[] = [];
    for (let page = 0, pages = 1; page < Math.min(pages, RIPPLING_MAX_PAGES); page += 1) {
      const data = await get(`https://ats.rippling.com/api/v2/board/${slug}/jobs?page=${page}&pageSize=100`) as { items?: unknown[]; totalPages?: number };
      rows.push(...(data.items ?? []));
      pages = typeof data.totalPages === "number" ? data.totalPages : 1;
    }
    return ripplingJobs(rows);
  }
  if (ref.board === "ashby") {
    const data = await get(`https://api.ashbyhq.com/posting-api/job-board/${slug}?includeCompensation=true`) as { jobs?: Array<Record<string, unknown>> };
    return (data.jobs ?? []).filter((job) => job.isListed !== false && typeof job.title === "string" && typeof job.jobUrl === "string").map((job) => ({
      title: String(job.title).trim(), url: String(job.jobUrl), location: typeof job.location === "string" ? job.location : null,
      locations: texts(job.location, ((job.secondaryLocations as Array<{ location?: string }> | undefined) ?? []).map((place) => place.location)),
      workplace: workplaceOf(job.workplaceType) ?? (job.isRemote === true ? "remote" : null),
      postedAt: iso(job.publishedAt), company: null,
      descriptionHtml: typeof job.descriptionHtml === "string" ? job.descriptionHtml : typeof job.descriptionPlain === "string" ? String(job.descriptionPlain).replace(/\n/g, "<br>") : null,
      postingId: null,
      pay: ashbyPay(job.compensation),
    }));
  }
  if (ref.board === "greenhouse") {
    const data = await get(`https://boards-api.greenhouse.io/v1/boards/${slug}/jobs`) as { jobs?: Array<Record<string, unknown>> };
    return (data.jobs ?? []).filter((job) => typeof job.title === "string" && typeof job.absolute_url === "string").map((job) => {
      const location = (job.location as { name?: string } | null)?.name ?? null;
      return {
        title: String(job.title).trim(), url: String(job.absolute_url), location, locations: texts(location), workplace: workplaceOf(location),
        postedAt: iso(job.first_published ?? job.updated_at), company: typeof job.company_name === "string" ? job.company_name : null,
        descriptionHtml: null, postingId: job.id === undefined ? null : String(job.id),
      };
    });
  }
  const data = await get(`https://api.lever.co/v0/postings/${slug}?mode=json`) as Array<Record<string, unknown>>;
  return (Array.isArray(data) ? data : []).filter((job) => typeof job.text === "string" && typeof job.hostedUrl === "string").map((job) => {
    const categories = (job.categories as { location?: string; allLocations?: string[] } | undefined) ?? {};
    const lists = ((job.lists as Array<{ text?: string; content?: string }> | undefined) ?? []).map((list) => `<h2>${list.text ?? ""}</h2><ul>${list.content ?? ""}</ul>`).join("");
    const pay = job.salaryDescription ?? "";
    return {
      title: String(job.text).trim(), url: String(job.hostedUrl), location: categories.location ?? null, locations: texts(categories.location, categories.allLocations ?? []),
      workplace: workplaceOf(job.workplaceType), postedAt: iso(job.createdAt), company: null,
      descriptionHtml: `${job.description ?? ""}${lists}${job.additional ?? ""}${pay}` || null, postingId: null, pay: leverPay(job.salaryRange),
    };
  });
}

const RIPPLING_MAX_PAGES = 10;

/** BambooHR's `/careers/list`: titles and places only; the text comes from each job's `/careers/<id>/detail`. */
export function bambooJobs(slug: string, data: unknown): BoardJob[] {
  const rows = (record(data).result as unknown[] | undefined) ?? [];
  return rows.map(record).filter((job) => str(job.jobOpeningName) && job.id !== undefined).map((job) => {
    const where = record(job.location);
    const location = place(where.city, where.state);
    return {
      title: str(job.jobOpeningName)!, url: `https://${slug}.bamboohr.com/careers/${String(job.id)}`, location, locations: texts(location),
      // locationType: 0 on-site, 1 remote, 2 hybrid (BambooHR's codes).
      workplace: job.isRemote === true || job.locationType === "1" ? "remote" : job.locationType === "2" ? "hybrid" : job.locationType === "0" ? "onsite" : null,
      postedAt: null, company: null, descriptionHtml: null, postingId: String(job.id),
    };
  });
}

/** Breezy's `/json`: every live posting with its company, places, and pay; the text is on the posting page. */
export function breezyJobs(data: unknown): BoardJob[] {
  return (Array.isArray(data) ? data : []).map(record).filter((job) => str(job.name) && str(job.url)).map((job) => {
    const main = record(job.location);
    const all = ((job.locations as unknown[] | undefined) ?? []).map(record);
    return {
      title: str(job.name)!, url: str(job.url)!, location: str(main.name), locations: texts(main.name, all.map((entry) => entry.name)),
      workplace: main.is_remote === true || all.some((entry) => entry.is_remote === true) ? "remote" : null,
      postedAt: iso(job.published_date), company: str(record(job.company).name), descriptionHtml: null, postingId: str(job.id), pay: str(job.salary),
    };
  });
}

/** Rippling's board API: one row per job and place, merged into one job with every place; the text is on the page. */
export function ripplingJobs(rows: unknown[]): BoardJob[] {
  const jobs = new Map<string, BoardJob>();
  for (const job of rows.map(record)) {
    const id = str(job.id);
    const title = str(job.name);
    const url = str(job.url);
    if (!id || !title || !url) continue;
    const places = ((job.locations as unknown[] | undefined) ?? []).map(record);
    const known = jobs.get(id);
    const names = places.map((entry) => entry.name);
    const workplace = places.map((entry) => workplaceOf(entry.workplaceType)).find(Boolean) ?? null;
    if (known) { known.locations = texts(known.locations, names); known.workplace ??= workplace; continue; }
    jobs.set(id, { title, url, location: str(places[0]?.name), locations: texts(names), workplace, postedAt: null, company: null, descriptionHtml: null, postingId: id });
  }
  return [...jobs.values()];
}

/** A board job's posting HTML: from the list (Ashby, Lever, Personio) or the board's per-job API (Greenhouse, BambooHR). Null when it can't be read. */
export async function boardPostingHtml(ref: BoardRef, job: BoardJob, fetcher: typeof fetch = appFetch): Promise<string | null> {
  if (job.descriptionHtml) return job.descriptionHtml;
  if (ref.board === "bamboohr" && job.postingId) return (await bambooPosting(ref.slug, job.postingId, fetcher))?.html ?? null;
  if (ref.board !== "greenhouse" || !job.postingId) return null;
  const response = await fetcher(`https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(ref.slug)}/jobs/${encodeURIComponent(job.postingId)}`, { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(15_000) }).catch(() => null);
  if (!response?.ok) return null;
  const data = await response.json().catch(() => null) as { content?: string } | null;
  return typeof data?.content === "string" ? data.content : null;
}

const TITLE_NOISE = new Set(["the", "and", "of", "for", "a", "an", "i", "ii", "iii", "iv", "us", "usa", "remote", "hybrid", "onsite", "east", "west", "central", "sr", "jr"]);
const titleWords = (title: string) => title.toLowerCase().replace(/\([^)]*\)/g, " ").split(/[^a-z0-9+#]+/).filter((word) => word.length > 1 && !TITLE_NOISE.has(word));

/** How alike two job titles are (0..1), ignoring levels, locations, and parentheses. */
export function titleSimilarity(a: string, b: string): number {
  const left = new Set(titleWords(a));
  const right = new Set(titleWords(b));
  if (!left.size || !right.size) return 0;
  const shared = [...left].filter((word) => right.has(word)).length;
  return (2 * shared) / (left.size + right.size);
}

/** The live posting on the board that best matches a title, or null below the bar. */
export function bestMatch(jobs: BoardJob[], title: string, minimum = 0.6): BoardJob | null {
  let best: BoardJob | null = null;
  let score = minimum;
  for (const job of jobs) {
    const similarity = titleSimilarity(job.title, title);
    if (similarity >= score) { best = job; score = similarity; }
  }
  return best;
}

/** Whether a board title fits one of the user's search titles (most of the search title's words appear). */
/**
 * Whether a board title fits one of the user's search titles: most of the search title's words appear in one part of
 * the title ("Sr. Software Engineer - Investor Solutions" is two parts, so it doesn't fit "solutions engineering").
 */
export function fitsSearchTitles(title: string, searchTitles: string[]): boolean {
  const stem = (word: string) => word.replace(/ing$/, "").replace(/s$/, "");
  const parts = title.split(/\s[-–|]\s|[,(/):]/).map((part) => new Set(titleWords(part).map(stem))).filter((part) => part.size);
  return searchTitles.some((search) => {
    const wanted = titleWords(search).map(stem);
    if (!wanted.length) return false;
    return parts.some((part) => wanted.filter((word) => part.has(word)).length / wanted.length >= 0.75);
  });
}
