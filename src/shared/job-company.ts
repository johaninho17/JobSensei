// The one owner of the company a job shows (#628). A missing company is said, never guessed from the job's folder,
// which is named after the title when a match had no company. A folder with no details at all is all there is to show.
export const NO_COMPANY = "Company not recorded";

type Named = { company: string | null; title: string | null; name: string };

export function displayJobName(value: string): string {
  return value.replaceAll(/[_-]+/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}

export function jobCompany(job: Named): string {
  return job.company?.trim() || (job.title ? NO_COMPANY : displayJobName(job.name));
}

/** "Northwind, Help Desk Analyst"; the title alone when the company is missing. For requests to Agy, `separator` is a space. */
export function jobLabel(job: Named, separator = ", "): string {
  return [job.company?.trim(), job.title].filter(Boolean).join(separator) || displayJobName(job.name);
}
