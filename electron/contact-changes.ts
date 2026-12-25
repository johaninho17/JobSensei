// A phone, email or place the user changes in their details replaces the base resume's own (#705). Only an edit of that
// very detail counts: a difference that was already there is the user's, and is never touched or mentioned. An edit
// stands wherever a base resume still shows the detail it replaced, also after the file is changed or another one is
// chosen; a file that shows something else for it is newer, and wins. Kept per candidate (resume-additions.ts);
// contact-details.ts puts the edits in the header.
import type { CandidateProfile, ContactKind, SavedProfile } from "../src/shared/schemas";
import { loadCanonicalResumeBaseline } from "./canonical-resume";
import { readCandidateProfile } from "./candidate-profile";
import { applyContactChanges, CONTACT_KINDS, sameDetail, usableDetail } from "./contact-details";
import { readContactChanges, saveContactChanges } from "./resume-additions";

type Details = Record<ContactKind, string | null>;

/** Saves the profile (always in the folder it was read from), remembers the details this save changed, and says which ones new resumes don't get. */
export async function savingContactChanges(workspace: string, save: (workspace: string) => Promise<CandidateProfile>, shown: (profile: CandidateProfile) => Details = (profile) => profile.identity): Promise<SavedProfile> {
  const before = await readCandidateProfile(workspace);
  const next = await save(workspace);
  const keptOnResume = before ? await recordChanges(workspace, next.sources.baseResumePath, shown(before), next.identity) : [];
  return keptOnResume.length ? { ...next, keptOnResume } : next;
}

async function recordChanges(workspace: string, resumePath: string | null, before: Details, after: Details): Promise<ContactKind[]> {
  const edited = CONTACT_KINDS.filter((kind) => !sameDetail(kind, before[kind] ?? "", after[kind] ?? ""));
  if (!edited.length) return [];
  // Without a resume that can be read there is no header to look in; Setup says so, and no draft is made from it.
  const baseline = resumePath ? await loadCanonicalResumeBaseline(workspace, resumePath, true).catch(() => null) : null;
  const changes = await readContactChanges(workspace);
  const kept: ContactKind[] = [];
  for (const kind of edited) {
    const to = after[kind]?.replace(/\s+/g, " ").trim();
    // Cleared in Settings: there is nothing to put on the resume, so its own detail stands, and the user is told.
    if (!to) { delete changes[kind]; if (baseline) kept.push(kind); continue; }
    const was = [...changes[kind]?.was ?? [], changes[kind]?.to, before[kind]?.trim()].filter((value): value is string => Boolean(value));
    const found = baseline ? applyContactChanges(baseline.headerLines, { [kind]: { to, was } }, "edit").found[kind] : undefined;
    if (baseline && !found) kept.push(kind);
    const replaced = [...new Set([...was, ...(found ? [found] : [])])].filter((value) => !sameDetail(kind, value, to));
    if (usableDetail(kind, to) && replaced.length) changes[kind] = { to, was: replaced };
    else delete changes[kind];
  }
  await saveContactChanges(workspace, changes);
  return kept;
}
