/**
 * Public job data of applicant systems, read by both job links (`jd-fetch.ts`, always loaded) and Job Search's company
 * boards (`job-boards.ts`, a feature module): the shared job shape and the parsers a single posting link needs (#416).
 */
import { appFetch } from "./app-fetch";

export type BoardJob = {
  title: string;
  url: string;
  location: string | null;
  /** Every place the board lists (main + secondary). */
  locations: string[];
  /** How the job is worked, when the board says (Ashby, Lever). */
  workplace: "remote" | "hybrid" | "onsite" | null;
  postedAt: string | null;
  company: string | null;
  /** The posting's text, when the list includes it (Ashby, Lever, Personio); Greenhouse and BambooHR are read per job (`postingId`). */
  descriptionHtml: string | null;
  /** Pay as the board states it outside the description (Ashby's compensation panel, Lever's salary range). */
  pay?: string | null;
  postingId: string | null;
};

export const workplaceOf = (value: unknown): BoardJob["workplace"] => {
  const text = typeof value === "string" ? value.toLowerCase().replace(/_/g, "-") : "";
  return text.includes("remote") ? "remote" : text.includes("hybrid") ? "hybrid" : /on-?site|in.?office/.test(text) ? "onsite" : null;
};
export const texts = (...values: unknown[]) => [...new Set(values.flat().filter((value): value is string => typeof value === "string" && value.trim() !== "").map((value) => value.trim()))];

export const iso = (value: unknown): string | null => {
  const time = typeof value === "number" ? value : typeof value === "string" ? Date.parse(value) : NaN;
  return Number.isFinite(time) ? new Date(time).toISOString().slice(0, 10) : null;
};
export const record = (value: unknown) => (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
export const str = (value: unknown) => typeof value === "string" && value.trim() ? value.trim() : null;
export const place = (...parts: unknown[]) => parts.map(str).filter(Boolean).join(", ") || null;

const xmlText = (block: string, tag: string) => {
  const raw = block.match(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`))?.[1] ?? "";
  const text = raw.replace(/^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/, "$1").trim();
  return text ? text.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, "\"").replace(/&#0?39;/g, "'") : null;
};

/** Personio's `/xml` feed: every posting with its full text (`jobDescriptionCombined`), company, and offices. */
export function personioJobs(xml: string): BoardJob[] {
  return [...xml.matchAll(/<position>([\s\S]*?)<\/position>/g)].map((match) => match[1]!).flatMap((block) => {
    // Facts read from the position itself, never from its description sections (which have their own <name>).
    const head = block.replace(/<jobDescriptions>[\s\S]*?<\/jobDescriptions>/, "").replace(/<jobDescriptionCombined>[\s\S]*?<\/jobDescriptionCombined>/, "");
    const title = xmlText(head, "name");
    const id = xmlText(head, "id");
    const url = xmlText(head, "applyUrl");
    if (!title || !id || !url) return [];
    const office = xmlText(head.replace(/<additionalOffices>[\s\S]*?<\/additionalOffices>/, ""), "office");
    const extra = [...(block.match(/<additionalOffices>([\s\S]*?)<\/additionalOffices>/)?.[1] ?? "").matchAll(/<office>([\s\S]*?)<\/office>/g)].map((entry) => entry[1]!.trim());
    const description = xmlText(block.replace(/<jobDescriptions>[\s\S]*?<\/jobDescriptions>/, "").replace(/<additionalOffices>[\s\S]*?<\/additionalOffices>/, ""), "jobDescriptionCombined");
    return [{
      title, url: url.replace(/\?.*$/, ""), location: office, locations: texts(office, extra), workplace: workplaceOf(office),
      postedAt: iso(xmlText(head, "createdAt")), company: xmlText(head, "subcompany"), descriptionHtml: description, postingId: id,
    }];
  });
}

/** BambooHR's posting text and facts (`/careers/<id>/detail`); null when it can't be read. */
export async function bambooPosting(slug: string, id: string, fetcher: typeof fetch = appFetch): Promise<{ title: string; html: string; location: string | null; pay: string | null; posted: string | null } | null> {
  const response = await fetcher(`https://${encodeURIComponent(slug)}.bamboohr.com/careers/${encodeURIComponent(id)}/detail`, { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(15_000) }).catch(() => null);
  if (!response?.ok) return null;
  const opening = record(record(record(await response.json().catch(() => null)).result).jobOpening);
  const title = str(opening.jobOpeningName);
  const html = str(opening.description);
  if (!title || !html) return null;
  const where = record(opening.location);
  return { title, html, location: place(where.city, where.state, where.addressCountry), pay: str(opening.compensation), posted: str(opening.datePosted) };
}

