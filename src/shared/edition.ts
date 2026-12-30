// Editions: one codebase, chosen at build time (ledger U15). This file is the single owner of what each edition
// contains. Code checks `features.*`, never the edition name, so every left-out area has exactly one switch.

export const EDITIONS = ["solo", "recruiter"] as const;
export type Edition = (typeof EDITIONS)[number];

export type Features = {
  /** Interview prep: rounds, technical challenge, live window, "What happened?", recorded interviews. */
  interviews: boolean;
  /** Application questions answered by the background Agy. */
  applicationQuestions: boolean;
  /** Interview content refresh from new recordings (debrief folder). */
  contentRefresh: boolean;
  /** Interviews → Learnings. */
  learnings: boolean;
  /** Story bank and interview voice. */
  interviewProfile: boolean;
  /** "New since you last looked" for career files on Profile. */
  newFilesNotice: boolean;
  /** Job Search: finding postings on boards, watched companies, and scheduled searches. */
  jobSearch: boolean;
  /** Several candidates in one folder (recruiter plan R1). */
  candidates: boolean;
  /** Every checked candidate file is eligible evidence on its own, including files without evidence tables (recruiter plan R4). */
  candidateFilesEligible: boolean;
  /** Cover letters. The Recruiter Edition writes resumes only: recruiters send the resume and their own note (#444). */
  coverLetters: boolean;
  /** Questions for you on the Profile page, from real gaps; skill answers are filed into the career records by Agy. */
  profileQuestions: boolean;
  /** Data analysis on the Profile page (#200): findings about the career records the user accepts, edits, asks, or refuses. */
  dataAnalysis: boolean;
  /** Spoken mock interviews with Gemini Live as the interviewer (#255–#258); Agy reviews each one. */
  mockInterview: boolean;
  /** Making the PDFs marks a drafted job applied; off where a recruiter sends and marks it. `src/shared/tracker.ts` owns the rule. */
  pdfsMarkApplied: boolean;
  /** The Agy page: actions as buttons and how Agy works (`src/shared/agy-actions.ts`). Regular app first. */
  agyPage: boolean;
  /** Profile → Tailor: a resume and letter for a kind of job, without a posting (#836). */
  tailor: boolean;
  /** The Dashboard page: your numbers, what needs you, Agy quota (#490). */
  overview: boolean;
};

const FEATURES: Record<Edition, Features> = {
  solo: { interviews: true, applicationQuestions: true, contentRefresh: true, learnings: true, interviewProfile: true, newFilesNotice: true, jobSearch: true, candidates: false, candidateFilesEligible: false, coverLetters: true, profileQuestions: true, dataAnalysis: true, mockInterview: true, pdfsMarkApplied: true, agyPage: true, tailor: true, overview: true },
  recruiter: { interviews: false, applicationQuestions: false, contentRefresh: false, learnings: false, interviewProfile: false, newFilesNotice: false, jobSearch: false, candidates: true, candidateFilesEligible: true, coverLetters: false, profileQuestions: false, dataAnalysis: false, mockInterview: false, pdfsMarkApplied: false, agyPage: false, tailor: false, overview: false },
};

export type EditionInfo = {
  edition: Edition;
  /** Window title and installer name. */
  productName: string;
  appId: string;
  /** Small print under "JobSensei" (null in solo). */
  subtitle: string | null;
  /** Short mark where space is short (null in solo). */
  badge: string | null;
  /** Port of the dev server (`npm run dev`), different per edition so both can run side by side. */
  devPort: number;
  /** Default folder under Documents in an installed app. */
  defaultFolder: string;
  /** Prefix of installer file names. */
  artifactName: string;
};

export const EDITION_INFO: Record<Edition, EditionInfo> = {
  solo: { edition: "solo", productName: "JobSensei", appId: "com.jobsensei.desktop", subtitle: null, badge: null, devPort: 5173, defaultFolder: "JobSensei", artifactName: "JobSensei" },
  recruiter: { edition: "recruiter", productName: "JobSensei Recruiter Edition", appId: "com.jobsensei.recruiter", subtitle: "Recruiter Edition", badge: "RE", devPort: 5174, defaultFolder: "JobSensei Recruiter", artifactName: "JobSensei-Recruiter-Edition" },
};

export function featuresFor(edition: Edition): Features {
  return FEATURES[edition];
}

export function parseEdition(value: unknown): Edition {
  return value === "recruiter" ? "recruiter" : "solo";
}

/**
 * Agy runtime files that belong to a feature. The workspace sync seeds an entry only when its feature is on, and
 * removes it otherwise; the recruiter build leaves them out of its resources too (scripts/edition-build.mjs).
 */
export const FEATURE_AGENT_ENTRIES: Record<string, keyof Features> = {
  "skills/jobsensei-interview-pipeline": "interviews",
  "skills/jobsensei-technical-challenge": "interviews",
  "workflows/jobsensei-challenge.md": "interviews",
  "workflows/jobsensei-debrief-review.md": "contentRefresh",
  "workflows/jobsensei-get-better.md": "contentRefresh",
  "workflows/jobsensei-story-bank.md": "interviewProfile",
  "workflows/jobsensei-file-answers.md": "profileQuestions",
  "workflows/jobsensei-data-analysis.md": "dataAnalysis",
  "workflows/jobsensei-mock-review.md": "mockInterview",
};

/** `sensei` pipeline commands that belong to a feature (all others are in every edition). */
export const FEATURE_COMMANDS: Record<string, keyof Features> = {
  "interview:context": "interviews",
  "interview:check": "interviews",
};

/** Compiled main-process modules that only a feature uses; the recruiter build leaves them out. */
export const FEATURE_MODULES: Record<string, keyof Features> = {
  "interviews/interview-ipc": "interviews",
  "interviews/interviews": "interviews",
  "interviews/interview-context": "interviews",
  "calendar-event": "interviews",
  "interviews/interview-check": "interviews",
  "interviews/interview-render": "interviews",
  "interviews/interview-backfill": "interviews",
  "question-ipc": "applicationQuestions",
  "question-agent": "applicationQuestions",
  "base-letter-ipc": "applicationQuestions",
  "base-letter-writer": "applicationQuestions",
  "application-questions": "applicationQuestions",
  "content-ipc": "contentRefresh",
  "content-refresh": "contentRefresh",
  "story-bank-write": "contentRefresh",
  "content-waiting": "contentRefresh",
  "profile-questions-ipc": "profileQuestions",
  "profile-questions": "profileQuestions",
  "answer-filing": "profileQuestions",
  "tool-answers": "profileQuestions",
  "data-analysis-ipc": "dataAnalysis",
  "data-analysis": "dataAnalysis",
  "mock-interview-ipc": "mockInterview",
  "gemini-key": "mockInterview",
  "mock-interview": "mockInterview",
  "mock-review": "mockInterview",
  "general-mock": "mockInterview",
  "debrief-review": "contentRefresh",
  "get-better": "contentRefresh",
  "review-queue": "contentRefresh",
  "recording-dates": "contentRefresh",
  "recording-import": "contentRefresh",
  "search-ipc": "jobSearch",
  "job-search": "jobSearch",
  "job-search-runner": "jobSearch",
  "job-boards": "jobSearch",
  "search-schedule": "jobSearch",
  "scheduled-search": "jobSearch",
  "candidate-ipc": "candidates",
  "posting-library": "candidates",
  pipeline: "candidates",
  "candidate-intake": "candidates",
  "application-review": "candidates",
  "candidate-facts": "candidates",
  submission: "candidates",
  proposals: "candidates",
};

export function includedAgentEntry(features: Features, entry: string): boolean {
  const feature = FEATURE_AGENT_ENTRIES[entry];
  return !feature || features[feature];
}

export function includedCommand(features: Features, name: string): boolean {
  const feature = FEATURE_COMMANDS[name];
  return !feature || features[feature];
}

/**
 * AGENTS.md, PRIVACY.md, and TERMS.md mark feature-only text with `<!-- feature:<name> -->` … `<!-- /feature -->`
 * (whole sections or a few words). Text whose feature is off is removed; the markers stay out of every copy.
 */
/**
 * Keeps each edition's own text: `<!-- feature:name -->…<!-- /feature -->` stays only when the feature is on, and
 * `<!-- feature:!name -->…` only when it is off (e.g. the regular app's wording beside the Recruiter Edition's).
 */
export function featureText(features: Features, text: string): string {
  return text
    .replace(/<!-- feature:(!?)(\w+) -->\n?([\s\S]*?)<!-- \/feature -->\n?/g, (_match, not: string, name: string, body: string) => {
      const on = features[name as keyof Features] !== false;
      return (not ? !on : on) ? body : "";
    })
    .replace(/\n{3,}/g, "\n\n");
}
export const agentsMdFor = featureText;

/** Marker written into a workspace so each edition can tell its own folders apart (`.sensei/edition.json`). */
export const EDITION_MARKER = ".sensei/edition.json";

export function folderMismatchMessage(current: Edition, folder: Edition): string | null {
  if (current === folder) return null;
  return `This folder belongs to ${EDITION_INFO[folder].productName}. Open it there, or choose another folder.`;
}
