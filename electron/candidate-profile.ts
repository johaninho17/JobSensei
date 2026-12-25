import { delimiter, join, resolve, sep } from "node:path";
import { readFile, stat } from "node:fs/promises";
import type { CandidateProfile, CandidateProfileCreate, InterviewLogistics, Settings } from "../src/shared/schemas";
import { EMPTY_INTERVIEW_LOGISTICS, candidateProfileCreateSchema, candidateProfileSchema } from "../src/shared/schemas";
import { readJson, writeJsonAtomic, writeTextAtomic } from "./persistence";
import { clearContactChanges } from "./resume-additions";
import { recruiterBehaviorFor } from "./recruiter-defaults";
import { candidateAreas, defaultSearchPlaces } from "../src/shared/job-search";

export const candidateProfileRelativePath = "profile/candidate.json";

function safeWorkspacePath(workspacePath: string, relativePath: string): string {
  const root = resolve(workspacePath);
  const candidate = resolve(root, relativePath);
  if (candidate !== root && !candidate.startsWith(`${root}${sep}`)) throw new Error("Candidate profile contains a path outside the workspace.");
  return candidate;
}

export async function readCandidateProfile(workspacePath: string): Promise<CandidateProfile | null> {
  const value = await readJson<unknown>(join(workspacePath, candidateProfileRelativePath));
  const parsed = candidateProfileSchema.safeParse(value);
  if (!parsed.success) return null;
  // Recruiter Edition (ledger U62): how Agy drafts is the recruiter's setting for every candidate, so it replaces the
  // candidate's own. Every reader of preferences.agy (snapshot, finalize, models, usage) gets it through here.
  const recruiter = await recruiterBehaviorFor(workspacePath);
  return recruiter ? { ...parsed.data, preferences: { ...parsed.data.preferences, agy: recruiter } } : parsed.data;
}

/** The heading custom tone guidance is moved under in the voice file (#567). */
export const MOVED_GUIDANCE_HEADING = "## My own guidance (moved from Settings)";

/** Where a writing-voice file may live: a Markdown file anywhere under context/ (nested folders allowed). */
const VOICE_PATH = /^context\/(?:[^/]+\/)*[^/]+\.md$/;

/**
 * Two voice knobs left Settings in #567 (ledger U206); what a user chose in them is carried over once, then cleared:
 * - Custom tone guidance is appended to the writing-voice file, which Agy already reads, under its own heading.
 * - Narrative depth "technical_proof" becomes the Technical letter style when the style was still the default, so the
 *   journey framing line (sent unless the style is Technical) does not reach a candidate who asked for the opposite.
 * Clearing both makes this run at most once; the voice file is never given the same text twice.
 */
export async function migrateRemovedVoiceKnobs(workspacePath: string): Promise<{ voicePath: string | null; technical: boolean } | null> {
  const raw = await readJson<unknown>(join(workspacePath, candidateProfileRelativePath));
  const parsed = candidateProfileSchema.safeParse(raw);
  if (!parsed.success) return null;
  const { voice, coverLetter } = parsed.data.preferences;
  const guidance = voice.customGuidance.trim();
  const technical = voice.narrativeDepth === "technical_proof";
  if (!guidance && !technical) return null;
  let voicePath: string | null = null;
  if (guidance) {
    const relativePath = parsed.data.sources.applicationVoicePath ?? "context/application_voice_profile.md";
    // A voice file outside context/ is left alone, and the guidance stays in the profile rather than being lost.
    if (VOICE_PATH.test(relativePath) && !relativePath.split("/").some((part) => part === "." || part === "..")) {
      const path = safeWorkspacePath(workspacePath, relativePath);
      const current = await readFile(path, "utf8").catch(() => "");
      if (!current.includes(guidance)) {
        const before = current.trimEnd();
        await writeTextAtomic(path, `${before ? `${before}\n\n` : ""}${MOVED_GUIDANCE_HEADING}\n\n${guidance}\n`);
      }
      voicePath = relativePath;
    }
  }
  await writeJsonAtomic(join(workspacePath, candidateProfileRelativePath), {
    ...parsed.data,
    preferences: {
      ...parsed.data.preferences,
      voice: { ...voice, customGuidance: voicePath ? "" : voice.customGuidance, narrativeDepth: technical ? "journey_first" : voice.narrativeDepth },
      coverLetter: technical && (coverLetter.focus ?? "career-story") === "career-story" ? { ...coverLetter, focus: "technical" } : coverLetter,
    },
  });
  return { voicePath, technical };
}

export async function createCandidateProfile(
  workspacePath: string,
  input: CandidateProfileCreate,
  settings: Settings,
): Promise<CandidateProfile> {
  const value = candidateProfileCreateSchema.parse(input);
  const existing = await readCandidateProfile(workspacePath);
  if (existing) return existing;
  const profile = candidateProfileSchema.parse({
    schemaVersion: 1,
    identity: {
      fullName: value.fullName,
      artifactPrefix: value.artifactPrefix,
      email: null,
      phone: null,
      location: null,
      links: [],
    },
    sources: {
      baseResumePath: settings.baseResumePath,
      secondaryResumePaths: settings.secondaryResumePaths,
      linkedinProfilePath: settings.linkedinProfilePath,
      structuredContextRoots: ["context/structured"],
      broadContextRoots: ["context/broad"],
      denylistPath: "context/denylist.md",
      applicationVoicePath: "context/application_voice_profile.md",
    },
    career: {
      employers: [],
      education: [],
      transitionSummary: value.transitionSummary ?? "",
      preferredRoleFamilies: [],
    },
    preferences: {
      resume: {
        includeSummary: null,
        totalExperienceBullets: { min: 10, max: 14 },
        currentEmployerBullets: { min: 6, max: 8 },
      },
      coverLetter: {
        storyGuidance: [],
        voiceGuidance: [],
        narrativePillars: value.narrativePillars,
      },
    },
    truth: {
      factualAuthority: "Selected structured career evidence",
      boundaries: ["Never invent candidate facts, dates, metrics, ownership, credentials, or outcomes."],
    },
    updatedAt: new Date().toISOString(),
  });
  await writeJsonAtomic(join(workspacePath, candidateProfileRelativePath), profile);
  return profile;
}

export async function updateCandidateProfileSources(workspacePath: string, settings: Settings): Promise<void> {
  const current = await readCandidateProfile(workspacePath);
  if (!current) return;
  if (settings.baseResumePath !== current.sources.baseResumePath) await clearContactChanges(workspacePath);
  await writeJsonAtomic(join(workspacePath, candidateProfileRelativePath), candidateProfileSchema.parse({
    ...current,
    sources: {
      ...current.sources,
      baseResumePath: settings.baseResumePath,
      secondaryResumePaths: settings.secondaryResumePaths,
      linkedinProfilePath: settings.linkedinProfilePath,
    },
    updatedAt: new Date().toISOString(),
  }));
}

export async function updateCandidateProfilePreferences(
  workspacePath: string,
  preferences: CandidateProfile["preferences"],
): Promise<CandidateProfile> {
  const current = await readCandidateProfile(workspacePath);
  if (!current) throw new Error("No candidate profile found to update.");
  const next = candidateProfileSchema.parse({
    ...current,
    preferences: {
      ...current.preferences,
      ...preferences,
      voice: {
        ...current.preferences.voice,
        ...preferences.voice,
      },
      resume: {
        ...current.preferences.resume,
        ...preferences.resume,
      },
      coverLetter: {
        ...current.preferences.coverLetter,
        ...preferences.coverLetter,
      },
    },
    updatedAt: new Date().toISOString(),
  });
  await writeJsonAtomic(join(workspacePath, candidateProfileRelativePath), next);
  return next;
}

/** Settings fields that live outside `preferences`: career direction and the candidate's truth rules. */
export async function updateCandidateProfileDetails(
  workspacePath: string,
  details: { transitionSummary?: string; confidentialNames?: string[]; boundaries?: string[]; interviewLogistics?: Partial<InterviewLogistics>; practiceInterviewsAsEvidence?: boolean; identity?: { fullName?: string; artifactPrefix?: string; email?: string; phone?: string; location?: string } },
): Promise<CandidateProfile> {
  const current = await readCandidateProfile(workspacePath);
  if (!current) throw new Error("No candidate profile found to update.");
  const clean = (values: string[] | undefined) => values?.map((value) => value.trim()).filter(Boolean);
  const next = candidateProfileSchema.parse({
    ...current,
    career: {
      ...current.career,
      ...(details.transitionSummary !== undefined ? { transitionSummary: details.transitionSummary.trim() } : {}),
    },
    // Identity edited in Settings (#22): blank optional fields clear; name and prefix keep their old value when blank.
    ...(details.identity ? { identity: {
      ...current.identity,
      ...(details.identity.fullName?.trim() ? { fullName: details.identity.fullName.trim() } : {}),
      ...(details.identity.artifactPrefix?.trim() ? { artifactPrefix: details.identity.artifactPrefix.trim() } : {}),
      ...Object.fromEntries((["email", "phone", "location"] as const).filter((key) => typeof details.identity![key] === "string").map((key) => [key, details.identity![key]!.trim() || null])),
    } } : {}),
    ...(details.interviewLogistics ? {
      preferences: {
        ...current.preferences,
        interview: {
          ...current.preferences.interview,
          ...Object.fromEntries(Object.entries(details.interviewLogistics)
            .filter(([key, value]) => Object.hasOwn(EMPTY_INTERVIEW_LOGISTICS, key) && typeof value === "string")
            .map(([key, value]) => [key, (value as string).trim()])),
        },
      },
    } : {}),
    truth: {
      ...current.truth,
      ...(details.confidentialNames ? { confidentialNames: clean(details.confidentialNames) } : {}),
      ...(details.boundaries ? { boundaries: clean(details.boundaries) } : {}),
      ...(typeof details.practiceInterviewsAsEvidence === "boolean" ? { practiceInterviewsAsEvidence: details.practiceInterviewsAsEvidence } : {}),
    },
    updatedAt: new Date().toISOString(),
  });
  await writeJsonAtomic(join(workspacePath, candidateProfileRelativePath), next);
  return next;
}

export async function profileHasBaseResume(workspacePath: string, profile: CandidateProfile | null, settings: Settings): Promise<boolean> {
  const candidate = profile?.sources.baseResumePath ?? settings.baseResumePath;
  if (!candidate) return false;
  try {
    const path = safeWorkspacePath(workspacePath, candidate);
    return Boolean((await stat(path).catch(() => null))?.isFile());
  } catch {
    return false;
  }
}

export async function executableAvailable(name: string): Promise<boolean> {
  const pathEntries = (process.env.PATH ?? "").split(delimiter).filter(Boolean);
  const extensions = process.platform === "win32"
    ? (process.env.PATHEXT ?? ".EXE;.CMD;.BAT").split(";")
    : [""];
  for (const directory of pathEntries) {
    for (const extension of extensions) {
      const candidate = join(directory, process.platform === "win32" ? `${name}${extension.toLowerCase()}` : name);
      const alternate = process.platform === "win32" ? join(directory, `${name}${extension.toUpperCase()}`) : candidate;
      if ((await stat(candidate).catch(() => null))?.isFile() || (await stat(alternate).catch(() => null))?.isFile()) return true;
    }
  }
  return false;
}

/**
 * The candidate's areas for checking a posting's place lines (#347): Job Search places (or the profile's default ones)
 * plus the profile's home and interview locations. One owner, used by the finalizer and the job list.
 */
export async function readCandidateAreas(workspacePath: string, profile?: CandidateProfile | null): Promise<string[]> {
  const known = profile === undefined ? await readCandidateProfile(workspacePath).catch(() => null) : profile;
  const saved = await readJson<{ locations?: unknown }>(join(workspacePath, ".sensei", "job-search", "settings.json")).catch(() => null);
  const places = Array.isArray(saved?.locations) ? saved.locations.filter((place): place is string => typeof place === "string") : defaultSearchPlaces(known);
  return candidateAreas(places, [known?.identity.location, known?.preferences.interview.location]);
}
