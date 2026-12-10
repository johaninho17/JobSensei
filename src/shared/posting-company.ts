/**
 * The company of a posting (#415), one owner: a job site is never the company, a recruiting agency makes the company
 * unknown (the agency is kept as `via`), and an employer the user doesn't know is saved as "Unnamed client".
 * Job sites themselves are listed once in `src/shared/boards.ts`.
 */
import { isJobSiteName } from "./boards";
export { isJobSiteName, jobSiteOf } from "./boards";

/** What the app saves as the company when an agency posting hides the employer and the user doesn't know it. */
export const UNNAMED_CLIENT = "Unnamed client";
export const isUnnamedClient = (name: string | null | undefined): boolean => (name ?? "").trim().toLowerCase() === UNNAMED_CLIENT.toLowerCase();

/** Wording that says the poster is hiring for someone else ("on behalf of our client", "our client is"). */
const AGENCY_WORDING = [
  /\bon behalf of (?:our|a|an|one of our) (?:\w+ ){0,2}client\b/i,
  /\b(?:partner(?:ing|ed)? with|recruiting for|hiring for|representing|searching for|retained by) (?:our|a|an) (?:\w+ ){0,2}client\b/i,
  /\bour client,? (?:is|a|an|has|seeks|needs|wants|requires|based|located|specializes|operates)\b/i,
  /\b(?:confidential|undisclosed|unnamed) client\b/i,
];

/** Whether a posting comes from a recruiting agency hiring for an employer it doesn't name. */
export const isAgencyPosting = (text: string): boolean => AGENCY_WORDING.some((pattern) => pattern.test(text));

/**
 * The recruiting agency behind an agency posting: the name the page gave as the company, or the one the text names
 * ("Brightpath Talent is recruiting for this role…"). Null when the posting isn't from an agency.
 */
export function agencyName(text: string, named: string | null): string | null {
  if (!isAgencyPosting(text)) return null;
  if (named?.trim() && !isJobSiteName(named) && !isUnnamedClient(named)) return named.trim();
  const said = text.match(/(?:^|[.\n]\s*)([A-Z][\w&'.-]*(?: [A-Z][\w&'.-]*){0,3}) (?:is|are) (?:recruiting|hiring|partnering|searching|retained)\b/)?.[1];
  return said && !/^(?:We|Our|The|This)$/.test(said) && !isJobSiteName(said) ? said : null;
}

/** The name a job ID starts with: an unnamed client takes its agency's name, so two such jobs don't collide. */
export function companyForJobId(company: string | null, via: string | null | undefined): string | null {
  if (!isUnnamedClient(company)) return company;
  return via ? `${via} client` : "unnamed client";
}

/** A posting's Markdown with its one Company line set to `company` (removed when null). */
export function withCompanyLine(markdown: string, company: string | null): string {
  const line = company ? `**Company:** ${company}  ` : null;
  if (/^\*\*Company:\*\*.*$/m.test(markdown)) return markdown.replace(/^\*\*Company:\*\*.*\n?/m, line ? `${line}\n` : "");
  return line ? markdown.replace(/^(#\s[^\n]*\n\n?)/, `$1${line}\n`) : markdown;
}
