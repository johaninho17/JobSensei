/**
 * The sections of About you (U229), in order: what is missing first, then the person's own facts, then their
 * interviews. One table behind the page's list and the search's "Go to" entries.
 */
export type AboutSection = "missing" | "resume" | "files" | "resumes" | "notes" | "stories" | "answers" | "better" | "recordings" | "mocks" | "past" | "numbers" | "settings";
type AboutFeatures = { candidates: boolean; interviews: boolean; mockInterview: boolean; overview: boolean; contentRefresh: boolean; interviewProfile: boolean };
type Entry = { id: AboutSection; label: string; group?: string; /** For the search: what a person might type for it. */ finds: string; only: (on: AboutFeatures) => boolean };

const FACTS = "Your facts";
const INTERVIEWS = "Your interviews";
const TABLE: Entry[] = [
  { id: "missing", label: "What is missing", finds: "setup profile questions findings approve", only: () => true },
  { id: "resume", label: "Base resume", finds: "resume", only: (on) => on.candidates },
  { id: "files", label: "Your files", group: FACTS, finds: "career sources resumes linkedin job files folders", only: (on) => !on.candidates },
  { id: "files", label: "Files", finds: "sources evidence", only: (on) => on.candidates },
  { id: "resumes", label: "Other resumes", finds: "linkedin resume", only: (on) => on.candidates },
  { id: "notes", label: "Notes", finds: "recruiter notes", only: (on) => on.candidates },
  { id: "settings", label: "Their settings", finds: "candidate settings instructions", only: (on) => on.candidates },
  // The label is left out of a build without a story bank (tests/edition-bundle.test.ts).
  { id: "stories", label: FEATURES.interviewProfile ? "Story bank" : "", group: FACTS, finds: "stories examples", only: (on) => on.interviewProfile && !on.candidates },
  { id: "answers", label: "Answers and bullets", group: FACTS, finds: "saved answers reusable bullets", only: (on) => !on.candidates },
  { id: "better", label: "Get better", group: INTERVIEWS, finds: "coach practice work on", only: (on) => on.interviews },
  { id: "recordings", label: "Recordings", group: INTERVIEWS, finds: "debrief transcript notes", only: (on) => on.interviews && on.contentRefresh },
  { id: "mocks", label: "Mock interviews", group: INTERVIEWS, finds: "practice voice out loud", only: (on) => on.mockInterview },
  { id: "past", label: "Past interviews", group: INTERVIEWS, finds: "over rejected rounds", only: (on) => on.interviews },
  { id: "numbers", label: "Numbers", group: INTERVIEWS, finds: "overview statistics learnings deleted applications quota", only: (on) => on.overview },
];

export const aboutSections = (on: AboutFeatures): Entry[] => TABLE.filter((entry) => entry.only(on));
export const ABOUT_SECTIONS = aboutSections({ candidates: FEATURES.candidates, interviews: FEATURES.interviews, mockInterview: FEATURES.mockInterview, overview: FEATURES.overview, contentRefresh: FEATURES.contentRefresh, interviewProfile: FEATURES.interviewProfile });
