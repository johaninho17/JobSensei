// The window's name: the page first, so the pages can be told apart in a window list and by a screen reader (#792).

/** The pages as the sidebar names them. */
const PAGE_TITLES: Record<string, string> = {
  "overview-home": "Dashboard", "jobs-home": "Jobs", "search-home": "Job Search", "interviews-home": "Interviews", "mock-home": "Mock Interview", "setup-home": "Profile", "context-home": "Profile",
  "agy-home": "Agy", "docs-home": "Docs", "settings-home": "Settings", "pipeline-home": "Pipeline", "postings-home": "Postings", "reports-home": "Reports",
};
export const pageName = (kind: string): string | null => PAGE_TITLES[kind] ?? null;

/** A page that is named after the person isn't said twice. */
export function windowTitle(page: string | null, person: string | null | undefined, product: string): string {
  return [page, person === page ? null : person, product].filter(Boolean).join(" · ");
}
