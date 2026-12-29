// Computes setup readiness (src/shared/readiness.ts): the single owner of what JobSensei needs before it runs and
// what improves its drafts. Read by Get Started, the Setup page, the job queue, and the evidence snapshot.
import { workspaceFile } from "./workspace";
import { readdir, stat } from "node:fs/promises";
import { dirname, extname, join, resolve, sep } from "node:path";
import { readinessSchema, RESUME_FORMAT_HELP, RESUME_PROBLEM, resumeJobsNote, type Readiness, type ReadinessItem, type ResumeRead } from "../src/shared/readiness";
import type { CandidateProfile, CanonicalResumeEmployer, ContextManifest, Settings } from "../src/shared/schemas";
import { BaseResumeProblem, baselineOtherParts, loadCanonicalResumeBaseline, nameOnResume } from "./canonical-resume";
import { RESUME_ADDITIONS_PATH, readResumeAdditions, type ResumeAdditions } from "./resume-additions";
import { doubtfulPlace, jobReadBack, type OtherPart } from "./resume-heading";
import { displayText } from "./resume-sections";
import { knownLogistics } from "../src/shared/profile-fields";
import { featuresFor, type Features } from "../src/shared/edition";
import { currentEdition } from "./edition";

export type ReadinessInput = {
  workspacePath: string;
  profile: CandidateProfile | null;
  settings: Settings | null;
  manifest: ContextManifest | null;
  contextFileCount: number;
  agy: { installed: boolean; /** Google's installer is running. */ installing?: boolean; signedIn: boolean | null; /** From `agy models` in the app's Agy home, once signed in. */ plan?: string | null };
  /** Defaults to this build's edition; items for left-out features are not listed. */
  features?: Features;
};

/** `copy`: the file with the same name that was read instead of the chosen PDF (#593). */
type ResumeCheck = { ok: true; employers: number; copy: string | null; lines: string[]; read: ResumeRead } | { ok: false; message: string; read: ResumeRead | null };
const resumeCache = new Map<string, { key: string; check: ResumeCheck }>();

/** Whether the base resume's structure can be read, cached by path and modification time. */
export async function checkBaseResume(workspacePath: string, relativePath: string): Promise<ResumeCheck> {
  const absolute = resolve(workspacePath, relativePath);
  if (absolute !== resolve(workspacePath) && !absolute.startsWith(`${resolve(workspacePath)}${sep}`)) return { ok: false, read: null, message: "The base resume must be inside the workspace's resumes folder. Choose it again." };
  const info = await stat(absolute).catch(() => null);
  if (!info?.isFile()) return { ok: false, read: null, message: `The base resume file is missing (${relativePath}). Choose it again.` };
  // A PDF's structure comes from the .docx/.md with its name beside it, so those files are part of the cache key.
  const companions = extname(absolute).toLowerCase() === ".pdf"
    ? await Promise.all((await readdir(dirname(absolute)).catch(() => [] as string[])).filter((name) => /\.(?:md|docx)$/i.test(name)).sort().map(async (name) => `${name}@${(await stat(join(dirname(absolute), name)).catch(() => null))?.mtimeMs ?? 0}`))
    : [];
  // Skills or education typed in setup are part of what was read.
  const typed = (await stat(workspaceFile(workspacePath, RESUME_ADDITIONS_PATH)).catch(() => null))?.mtimeMs ?? 0;
  const key = `${info.mtimeMs}:${info.size}:${typed}:${companions.join("|")}`;
  const cached = resumeCache.get(absolute);
  if (cached?.key === key) return cached.check;
  const additions = await readResumeAdditions(workspacePath, relativePath);
  let check: ResumeCheck;
  try {
    const baseline = await loadCanonicalResumeBaseline(workspacePath, relativePath);
    // What the app read, so the user can confirm it before any job runs.
    const notes = baseline.warnings.slice(0, 3).map((warning) => `Note: ${warning}`);
    const copy = baseline.warnings[0]?.match(/^Read from (.+), the file with the same name as this PDF\.$/)?.[1] ?? null;
    const lines = [
      ...(copy ? notes.splice(0, 1) : []),
      ...baseline.employers.map((employer) => {
        const { title, detail } = jobReadBack(employer.protectedLines);
        return `${[title, detail].filter(Boolean).join(" · ")} (${employer.originalBulletCount} bullet${employer.originalBulletCount === 1 ? "" : "s"})`;
      }),
      `Skills: ${baseline.originalSkillsLines.length} line${baseline.originalSkillsLines.length === 1 ? "" : "s"} · Education: ${baseline.educationHeadingLine ? `${baseline.educationLines.length} line${baseline.educationLines.length === 1 ? "" : "s"}` : "none"}${baseline.originalSummaryLines?.length ? " · Summary" : ""}`,
      ...[jobsNote(baseline.employers, baselineOtherParts(baseline), copy ?? relativePath)].flatMap((note) => note ? [`Note: ${note}`] : []),
      ...notes,
    ];
    check = { ok: true, employers: baseline.employers.length, copy, lines, read: readBack({ headerLines: baseline.headerLines, employers: baseline.employers, skillsLines: baseline.originalSkillsLines, educationLines: baseline.educationLines, otherParts: baselineOtherParts(baseline) }, null, additions, copy ?? relativePath) };
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    // A known problem names the one thing to fix (#579); anything else says the file couldn't be opened and what can be.
    check = error instanceof BaseResumeProblem
      ? { ok: false, message: reason, read: error.read && (error.code === "skills" || error.code === "education") ? readBack(error.read, error.code, additions, relativePath) : null }
      : { ok: false, read: null, message: reason === RESUME_PROBLEM.scan || reason === RESUME_FORMAT_HELP ? reason : `JobSensei couldn't open this resume. ${RESUME_FORMAT_HELP}` };
  }
  resumeCache.set(absolute, { key, check });
  return check;
}

/** `file`: the one that was read, so the advice fits it. */
function jobsNote(employers: CanonicalResumeEmployer[], others: OtherPart[], file: string): string | null {
  const doubtful = doubtfulPlace(employers, others);
  return doubtful ? resumeJobsNote(doubtful.heading, extname(file).toLowerCase() === ".pdf", doubtful.doubt) : null;
}

function readBack(read: NonNullable<BaseResumeProblem["read"]>, missing: ResumeRead["missing"], additions: ResumeAdditions, file: string): ResumeRead {
  const text = (lines: string[]) => lines.map((line) => displayText(line.replace(/^[-*+]\s+/, ""))).filter(Boolean).join(" · ");
  // A typed section counts only while the resume lacks its own, so it must be what was read.
  const used = (value: string | null | undefined, lines: string[]) => value && text(value.split("\n")) === text(lines) ? value : undefined;
  const typed = { skills: used(additions.skills, read.skillsLines), education: additions.education === null && !read.educationLines.length ? null : used(additions.education, read.educationLines) };
  return { typed, name: nameOnResume(read.headerLines), jobs: read.employers.map((employer) => jobReadBack(employer.protectedLines)), skills: text(read.skillsLines), education: text(read.educationLines), note: jobsNote(read.employers, read.otherParts, file), missing };
}

const filled = (value: string | null | undefined) => Boolean(value && value.trim());
const exists = (path: string) => stat(path).then((info) => info.isFile() && info.size > 0, () => false);

export async function computeReadiness(input: ReadinessInput): Promise<Readiness> {
  const { profile, settings, manifest } = input;
  const features = input.features ?? featuresFor(currentEdition());
  const root = resolve(input.workspacePath);
  const items: ReadinessItem[] = [];
  const add = (item: Omit<ReadinessItem, "lines" | "missing"> & { lines?: string[]; missing?: string[] }) => items.push({ lines: [], missing: [], ...item });

  // Required -----------------------------------------------------------------------------------------------
  add({
    id: "profile", level: "required", state: profile ? "done" : "missing", action: "profile", path: "profile",
    title: "Your name and file prefix",
    detail: profile ? `${profile.identity.fullName} · files start with ${profile.identity.artifactPrefix}` : "Not set yet.",
    improves: "Your name on every resume and letter, and how the files are named.",
  });

  const resumePath = profile?.sources.baseResumePath ?? settings?.baseResumePath ?? null;
  const resume = resumePath ? await checkBaseResume(root, resumePath) : null;
  add({
    id: "resume", level: "required", state: !resumePath ? "missing" : resume?.ok ? "done" : "problem", action: "resume", path: resumePath ?? "resumes",
    title: "Base resume (Word or Markdown)",
    detail: !resumePath ? `Not chosen yet. ${RESUME_FORMAT_HELP}` : resume?.ok ? `${resumePath.split("/").pop()}: read ${resume.employers} job${resume.employers === 1 ? "" : "s"}${resume.read.typed.education === null ? " and skills" : ", skills, and education"}${resume.copy ? ` from ${resume.copy}, which has the same name` : ""}.` : (resume as { message: string }).message,
    improves: "Every tailored resume keeps its layout, section order, dates, and length (its number of pages).",
    lines: resume?.ok ? resume.lines : [],
  });

  add({
    id: "agy", level: "required", state: !input.agy.installed ? "missing" : input.agy.signedIn === true ? "done" : input.agy.signedIn === false ? "problem" : "missing", action: "agy", path: null,
    title: "Agy signed in",
    detail: input.agy.installing ? "Getting Agy from Google. This can take a few minutes." : !input.agy.installed ? "Agy isn't on this computer yet. Open the Agy panel and press Get Agy from Google."
      : input.agy.signedIn === true ? (input.agy.plan ? `Agy is ready. ${input.agy.plan}.` : "Agy is ready.")
      : input.agy.signedIn === false ? "Agy is waiting for you: open the Agy panel and finish signing in."
      : "Installed. Open the Agy panel and sign in once.",
    improves: "Agy writes the drafts and interview prep.",
  });

  // Recommended --------------------------------------------------------------------------------------------
  const careerPaths = (manifest?.selectedCareerPaths ?? []).filter((path) => path.startsWith("context/") && !/README\.md$/i.test(path));
  add({
    id: "context", level: "recommended", state: careerPaths.length ? "done" : "missing", action: "context", path: "context",
    title: features.candidates ? "Their work records" : "Your work records",
    detail: careerPaths.length ? `${careerPaths.length} file${careerPaths.length === 1 ? "" : "s"} checked for Agy${input.contextFileCount > careerPaths.length ? ` (${input.contextFileCount - careerPaths.length} more not checked)` : ""}.`
      : input.contextFileCount ? `${input.contextFileCount} file${input.contextFileCount === 1 ? "" : "s"} in the context folder, none checked for Agy. Tick them in ${features.candidates ? "Files" : "Profile → Sources"}.`
      : `None yet. Add work records in ${features.candidates ? "Files" : "Profile → Sources"}: projects, results, performance reviews.`,
    improves: "What Agy is allowed to claim. Without it, drafts can only reuse your base resume's wording.",
  });

  const pillars = [profile?.career.narrativePillars, profile?.preferences.coverLetter.narrativePillars].flatMap((value) => value ? Object.values(value) : []);
  const hasStory = filled(profile?.career.transitionSummary) || pillars.some(filled);
  add({
    id: "story", level: "recommended", state: hasStory ? "done" : "missing", action: "story", path: null,
    title: "Career story (3 short questions)",
    detail: hasStory ? "Filled in." : "Not filled in yet.",
    improves: "Cover letters about you and your path, not a summary of the job posting.",
  });

  if (features.interviews) {
    const logistics = profile ? knownLogistics(profile) : null;
    const blanks = logistics ? Object.entries({ location: logistics.location, "work authorization": logistics.workAuthorization, "pay target": logistics.compensation, "notice period": logistics.noticePeriod, "work setup": logistics.workArrangement }).filter(([, value]) => !filled(value)).map(([label]) => label) : ["all"];
    add({
      id: "logistics", level: "recommended", state: blanks.length ? "missing" : "done", action: "logistics", path: null,
      title: "Interview logistics",
      detail: blanks.length ? `Missing: ${blanks.join(", ")}.` : "All filled in.",
      improves: "Interview prep and application answers use your words for pay, location, and start date; blanks are flagged, never guessed.",
      missing: logistics ? blanks.map((label) => label[0]!.toUpperCase() + label.slice(1)) : [],
    });
  }

  if (features.candidates) {
    const targets = profile?.preferences.targets;
    const set = targets ? [targets.roles.length && "roles", targets.workModes.length && "work setup", targets.locations.length && "locations", targets.level && "level", targets.salaryFloor && "pay floor", targets.skipCompanies.length && "companies to skip"].filter(Boolean) as string[] : [];
    add({
      id: "targets", level: "recommended", state: set.length ? "done" : "missing", action: "targets", path: null,
      title: "Brief",
      detail: set.length ? `Set: ${set.join(", ")}.` : "Not set yet: roles, work setup, locations, level, pay floor, companies to skip.",
      improves: "\"Who is this for?\" suggests this candidate for postings that fit, says why, and warns about companies to skip.",
      missing: set.length ? [] : ["Roles", "Work setup", "Locations", "Level", "Pay floor", "Companies to skip"],
    });
    const identity = profile?.identity;
    const logistics = profile?.preferences.interview;
    const answers = Object.entries({ Email: identity?.email, Phone: identity?.phone, Location: identity?.location || logistics?.location, "Work authorization": logistics?.workAuthorization, "Pay expectation": logistics?.compensation, "Start date": logistics?.noticePeriod });
    const emptyFacts = answers.filter(([, value]) => !filled(value)).map(([label]) => label);
    const facts = answers.length - emptyFacts.length;
    add({
      id: "facts", level: "recommended", state: facts >= 4 ? "done" : "missing", action: "facts", path: null,
      title: "Application facts",
      detail: facts ? `${facts} of 6 common form answers filled in.` : "Not filled in yet: email, phone, location, work authorization, pay expectation, start date.",
      improves: "The details every employer form asks for, with copy buttons on each job. A phone, email or location you change here also goes on every new resume. Never sent to Agy.",
      missing: facts >= 4 ? [] : emptyFacts,
    });
  }

  const names = profile?.truth.confidentialNames ?? [];
  add({
    id: "private-names", level: "recommended", state: names.length ? "done" : "missing", action: "private-names", path: null,
    title: "Names to keep private",
    detail: names.length ? `${names.length} name${names.length === 1 ? "" : "s"} kept out of ${features.coverLetters ? "resumes and letters" : "resumes"}.` : "None listed yet. Add client, partner, or project names that must not appear in public documents.",
    improves: features.coverLetters ? "Keeps confidential clients out of resumes and cover letters." : "Keeps confidential clients out of resumes.",
  });

  const voicePath = profile?.sources.applicationVoicePath ?? "context/application_voice_profile.md";
  const hasVoice = await exists(workspaceFile(root, voicePath));
  add({
    id: "voice", level: "recommended", state: hasVoice ? "done" : "missing", action: "voice", path: voicePath,
    title: "Your writing voice",
    detail: hasVoice ? `${voicePath} is set.` : "No voice profile yet. Write a few lines about how you sound (a starting template is provided).",
    improves: "Letters and answers sound like you.",
  });

  const others = (profile?.sources.secondaryResumePaths ?? settings?.secondaryResumePaths ?? []).length + Number(Boolean(profile?.sources.linkedinProfilePath ?? settings?.linkedinProfilePath));
  add({
    id: "other-resumes", level: "recommended", state: others ? "done" : "missing", action: "other-resumes", path: "resumes",
    title: "LinkedIn export or other resumes",
    detail: others ? `${others} added.` : "None added yet.",
    improves: "Cross-checks your dates, titles, and wording.",
  });

  if (features.interviewProfile) {
    const hasStoryBank = await exists(workspaceFile(root, "profile/story_bank.md"));
    add({
      id: "story-bank", level: "recommended", state: hasStoryBank ? "done" : "later", action: "none", path: "profile/story_bank.md",
      title: "Story bank",
      detail: hasStoryBank ? "Ready." : "Made automatically on your first interview prep.",
      improves: "Interview answers use your best real examples, without repeats.",
    });
  }

  // Recruiter Edition (plan R8): candidates are records the recruiter fills in, not users describing themselves.
  // The name comes from adding the candidate and Agy is signed in once for the app. The career story and voice
  // feed only cover letters, which this edition doesn't write (#444).
  if (features.candidates) {
    const leftOut = new Set(["profile", "other-resumes", "story", "voice"]);
    for (let index = items.length - 1; index >= 0; index -= 1) if (leftOut.has(items[index]!.id)) items.splice(index, 1);
    const reword = (id: string, change: Partial<ReadinessItem>) => { const item = items.find((entry) => entry.id === id); if (item) Object.assign(item, change); };
    reword("resume", { title: "Base resume", improves: "Every tailored resume keeps this resume's layout, section order, dates, and length." });
    reword("agy", { title: "Agy signed in (once for all candidates)", improves: "Agy writes the tailored drafts." });
    const context = items.find((entry) => entry.id === "context");
    if (context) Object.assign(context, {
      title: "Candidate files and notes",
      detail: careerPaths.length ? `${careerPaths.length} file${careerPaths.length === 1 ? "" : "s"} used for tailoring.` : "None yet. Add older resumes, a LinkedIn export, notes, or recruiter notes.",
      improves: "Everything here counts as the candidate's evidence; with only a resume, drafts reword the resume's own lines.",
    });
  }

  const required = items.filter((item) => item.level === "required");
  // Jobs may be added once Agy is installed: the queue itself waits until Agy is signed in and idle.
  const firstMissing = required.find((item) => item.state !== "done" && !(item.id === "agy" && input.agy.installed));
  return readinessSchema.parse({
    items,
    ready: !firstMissing,
    blocker: firstMissing ? firstMissing.id === "agy" ? `Finish setup first. ${firstMissing.detail}` : `Finish setup first: ${firstMissing.title.charAt(0).toLowerCase()}${firstMissing.title.slice(1)}. ${firstMissing.detail}` : null,
    done: items.filter((item) => item.state === "done").length,
    total: items.length,
    resume: resume?.read ?? null,
    agyInstalled: input.agy.installed,
    agyInstalling: input.agy.installing ?? false,
  });
}
