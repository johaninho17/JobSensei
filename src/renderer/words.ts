// The words of the redesign that show in more than one place (U229). Changing one here changes it everywhere, the top
// bar and the shared parts included; nothing else writes them out (tests/redesign-rules.test.ts).

/** The place with everything about the person. The Recruiter Edition shows the open candidate's name instead. */
export const RECORD_PLACE = "Your facts";
/** Takes back "applied" on a job marked today. */
export const NOT_SENT = "I didn't send it";
/** The page where the app looks for jobs. */
export const JOB_SEARCH = "Job search";
/** Where a line or a request is backed, in the line card. */
export const FILES_LABEL = "Your files";
/** How a request of the posting stands against the person's files. Only these get words; a met one gets a check mark (#789). */
export const REQUEST_WORDS = {
  close: "Close to something in your files",
  missing: "Not in your files",
  unused: "In your files, not on this resume",
} as const;
/** What a screen reader says for the check mark of a met request; also its tooltip. */
export const REQUEST_MET = "Your resume or letter answers this";
export const REQUEST_GROUPS = { required: "Requirements", responsibility: "Duties" } as const;
export type RequestState = keyof typeof REQUEST_WORDS | "met";
/** The screen's one line when there is nothing to do next. */
export const NOTHING_NEXT = "Nothing needs you right now.";
