/**
 * The sections of Your facts (U229, U236), in order: what is missing first, then the person's own. Interviews are a place of
 * their own. One table behind the page's list and the search's "Go to" entries.
 */
export type AboutSection = "missing" | "resume" | "files" | "resumes" | "notes" | "stories" | "answers" | "numbers" | "settings";
type AboutFeatures = { candidates: boolean; overview: boolean; interviewProfile: boolean };
type Entry = { id: AboutSection; label: string; /** For the search: what a person might type for it. */ finds: string; only: (on: AboutFeatures) => boolean };

const TABLE: Entry[] = [
  { id: "missing", label: "What is missing", finds: "setup profile questions findings approve", only: () => true },
  { id: "resume", label: "Base resume", finds: "resume", only: (on) => on.candidates },
  { id: "files", label: "Your files", finds: "career sources resumes linkedin job files folders", only: (on) => !on.candidates },
  { id: "files", label: "Files", finds: "sources evidence", only: (on) => on.candidates },
  { id: "resumes", label: "Other resumes", finds: "linkedin resume", only: (on) => on.candidates },
  { id: "notes", label: "Notes", finds: "recruiter notes", only: (on) => on.candidates },
  { id: "settings", label: "Their settings", finds: "candidate settings instructions", only: (on) => on.candidates },
  // The label is left out of a build without a story bank (tests/edition-bundle.test.ts).
  { id: "stories", label: FEATURES.interviewProfile ? "Story bank" : "", finds: "stories examples", only: (on) => on.interviewProfile && !on.candidates },
  { id: "answers", label: "Answers and bullets", finds: "saved answers reusable bullets", only: (on) => !on.candidates },
  { id: "numbers", label: "Numbers", finds: "overview statistics learnings deleted applications quota", only: (on) => on.overview },
];

export const aboutSections = (on: AboutFeatures): Entry[] => TABLE.filter((entry) => entry.only(on));
export const ABOUT_SECTIONS = aboutSections({ candidates: FEATURES.candidates, overview: FEATURES.overview, interviewProfile: FEATURES.interviewProfile });
