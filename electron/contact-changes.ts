// A phone, email or place the user changes in their details replaces the base resume's own (#705). Only an edit of that
// very detail counts: a difference that was already there is the user's, and is never touched or mentioned. Changes are
// kept with the resume they were made on (resume-additions.ts), so another base resume, or a changed file, starts
// without them. contact-details.ts puts them in the header.
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { extname } from "node:path";
import type { CandidateProfile, ContactKind, SavedProfile } from "../src/shared/schemas";
import { loadCanonicalResumeBaseline } from "./canonical-resume";
import { readCandidateProfile } from "./candidate-profile";
import { applyContactChanges, CONTACT_KINDS, sameDetail, type ContactChanges } from "./contact-details";
import { readResumeAdditions, saveContactChanges } from "./resume-additions";
import { workspaceFile } from "./layout";

type Details = Record<ContactKind, string | null>;

/** The files a base resume may be read from, in the loader's order: a PDF's Word or Markdown copy comes first. */
function readFrom(resumePath: string): string[] {
  const extension = extname(resumePath);
  const stem = resumePath.slice(0, -extension.length);
  return extension.toLowerCase() === ".pdf" ? [`${stem}.docx`, `${stem}.md`, resumePath] : [resumePath];
}

/** Saves the profile, remembers the details this save changed, and says which ones the resume doesn't clearly show. */
export async function savingContactChanges(workspace: string, save: () => Promise<CandidateProfile>, shown: (profile: CandidateProfile) => Details = (profile) => profile.identity): Promise<SavedProfile> {
  const before = await readCandidateProfile(workspace);
  const next = await save();
  const keptOnResume = before ? await recordChanges(workspace, next.sources.baseResumePath, shown(before), next.identity) : [];
  return keptOnResume.length ? { ...next, keptOnResume } : next;
}

async function recordChanges(workspace: string, resumePath: string | null, before: Details, after: Details): Promise<ContactKind[]> {
  const edited = CONTACT_KINDS.filter((kind) => !sameDetail(kind, before[kind] ?? "", after[kind] ?? ""));
  if (!edited.length || !resumePath) return [];
  for (const path of readFrom(resumePath)) {
    const baseline = await loadCanonicalResumeBaseline(workspace, path, true).catch(() => null);
    if (!baseline) continue;
    const changes: ContactChanges = { ...(await readResumeAdditions(workspace, path, baseline.sourceSha256)).contact };
    const kept: ContactKind[] = [];
    for (const kind of edited) {
      const to = after[kind]?.replace(/\s+/g, " ").trim();
      // Cleared in Settings: there is nothing to put on the resume, so its own detail stands.
      if (!to) { delete changes[kind]; continue; }
      const was = [...changes[kind]?.was ?? [], changes[kind]?.to, before[kind]?.trim()].filter((value): value is string => Boolean(value));
      const { missing, found } = applyContactChanges(baseline.headerLines, { [kind]: { to, was } });
      if (missing.length) { kept.push(kind); continue; }
      changes[kind] = { to, was: [...new Set([...was, found[kind]!])].filter((value) => !sameDetail(kind, value, to)) };
    }
    await saveContactChanges(workspace, path, baseline.sourceSha256, changes);
    return kept;
  }
  // A resume that can't be read says so in Setup, and no draft is made from it.
  return [];
}

/** The changes that are on new resumes and letters now. */
export async function currentContactChanges(workspace: string, resumePath: string | null | undefined): Promise<ContactChanges> {
  for (const path of resumePath ? readFrom(resumePath) : []) {
    const source = await readFile(workspaceFile(workspace, path)).catch(() => null);
    if (source) return (await readResumeAdditions(workspace, path, createHash("sha256").update(source).digest("hex"))).contact ?? {};
  }
  return {};
}
