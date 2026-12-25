// Candidate list IPC (Recruiter Edition, recruiter plan R1). Loaded only when the edition has `features.candidates`.
import { localDay } from "../src/shared/dates";
import { ipcMain } from "electron";
import { artifactPrefixFor, candidateStatusSchema, type CandidateOverview, type CandidatesState } from "../src/shared/candidates";
import { effectiveStatus, readyToSend } from "../src/shared/tracker";
import { listJobFolders } from "./job-folders";
import { readCandidateProfile } from "./candidate-profile";
import { createCandidateProfile } from "./candidate-profile";
import { addCandidate, candidatePath, clearActiveCandidate, deleteCandidate, readRecruiterNotes, saveRecruiterNotes, readRecruiterSettings, readRoster, saveRecruiterSettings, renameCandidate, setActiveCandidate, setCandidateStatus } from "./candidates";
import { SettingsStore } from "./settings";
import { readJobQueue } from "./job-queue";
import { listPipeline, setPipelineStatus } from "./pipeline";
import { zipFolder } from "./zip-folder";
import { skipInBackup } from "./pdf-file-actions";
import { applyIntake, type CandidateIntake } from "./candidate-intake";
import { applicationReview } from "./application-review";
import { savingContactChanges } from "./contact-changes";
import { saveApplicationFacts, type FactsInput } from "./candidate-facts";
import { attachConfirmation, readSubmission, recordSubmission, undoSubmission } from "./submission";
import { exportMarkdownPdf } from "./pdf-export";
import { approveProposal, declineProposal, readProposals } from "./proposals";
import { candidateInsight, reportRows } from "../src/shared/recruiter-insight";
import { statusLabel } from "../src/shared/tracker";
import { removeCandidateHistory } from "./agy-home";
import { nextQueuedCandidate, sendPosting, setLibraryCompany, stageLibraryLink, stageLibraryPaste, suggestCandidates, listLibrary } from "./posting-library";
import { join } from "node:path";

export type CandidateContext = {
  /** The recruiter folder that holds `recruiter/` and `candidates/`. */
  root: () => string;
  /** The open candidate's folder, or undefined when none is open. */
  openFolder: () => string | undefined;
  /** Runs work that may change the open candidate, once nothing is under way for them (electron/candidate-pages.ts). */
  change: <T>(work: () => Promise<T>) => Promise<T>;
  /** Re-points the app at a candidate's folder: settings, watcher, caches, Agy home. The renderer then reloads. */
  openCandidate: (folder: string) => Promise<void>;
  /** Leaves no candidate open (after archiving the active one). */
  closeCandidate: () => Promise<void>;
  /** Why the open candidate can't be left now (a job running), or null. */
  busyReason: () => Promise<string | null>;
  /** The app's data folder, which holds each candidate's Agy home. */
  userDataPath: () => string;
  /** Asks where to save a file; null when the user cancels. */
  chooseSavePath: (defaultName: string) => Promise<string | null>;
  /** Asks for a resume (one file) or extra candidate files (several); empty when cancelled. */
  chooseFiles: (kind: "resume" | "files" | "image") => Promise<string[]>;
};

/** Settings for one candidate live in their own folder, never in the recruiter's app settings. */
export function candidateSettingsStore(folder: string): SettingsStore {
  return new SettingsStore(join(folder, ".sensei", "app"));
}

const text = (value: unknown, field: string) => {
  if (typeof value !== "string" || !value.trim() || value.length > 120) throw new Error(`Enter the ${field}.`);
  return value.trim();
};

export function registerCandidateIpc(ctx: CandidateContext): void {
  const state = async (): Promise<CandidatesState> => {
    const root = ctx.root();
    const [roster, settings] = await Promise.all([readRoster(root), readRecruiterSettings(root)]);
    const active = roster.candidates.find((candidate) => candidate.id === settings.activeCandidateId && candidate.status !== "archived");
    const waiting: Record<string, number> = {};
    const overview: Record<string, CandidateOverview> = {};
    await Promise.all(roster.candidates.filter((candidate) => candidate.status !== "archived").map(async (candidate) => {
      const folder = await candidatePath(root, candidate.id);
      const [queue, settings, jobs] = await Promise.all([
        readJobQueue(folder).catch(() => null),
        candidateSettingsStore(folder).get().catch(() => null),
        listJobFolders(folder).catch(() => []),
      ]);
      const count = queue?.items.filter((item) => item.status === "queued").length ?? 0;
      if (count) waiting[candidate.id] = count;
      const profile = await readCandidateProfile(folder).catch(() => null);
      overview[candidate.id] = {
        resume: Boolean(settings?.baseResumePath),
        jobs: jobs.length,
        applied: jobs.filter((job) => effectiveStatus(job) === "applied").length,
        ready: jobs.filter((job) => readyToSend(job)).length,
        toApprove: (await readProposals(folder)).length,
        weeklyTarget: profile?.preferences.targets.weeklyTarget ?? null,
        insight: candidateInsight(jobs),
      };
    }));
    return { candidates: roster.candidates, activeId: active?.id ?? null, waiting, overview };
  };
  /** Every change of the open candidate. After an error the one who was open is open again, as the screen still shows (#717). */
  const change = <T>(work: () => Promise<T>): Promise<T> => ctx.change(async () => {
    const before = { id: (await readRecruiterSettings(ctx.root())).activeCandidateId, folder: ctx.openFolder() };
    try { return await work(); } catch (error) {
      await goBack(before).catch(async (caught) => {
        console.error("The candidate who was open couldn't be opened again:", caught);
        await closeOpen().catch(() => undefined);
      });
      throw error;
    }
  });
  const goBack = async (before: { id: string | null; folder: string | undefined }) => {
    const { activeCandidateId } = await readRecruiterSettings(ctx.root());
    if (activeCandidateId === before.id && ctx.openFolder() === before.folder) return;
    if (before.id && before.folder) await ctx.openCandidate(await setActiveCandidate(ctx.root(), before.id));
    else await closeOpen();
  };
  const closeOpen = async () => { await clearActiveCandidate(ctx.root()); await ctx.closeCandidate(); };
  const open = async (id: string) => ctx.openCandidate(await setActiveCandidate(ctx.root(), id));

  ipcMain.handle("candidates:state", state);
  // The recruiter's own settings (plan Q2): name, agency, and defaults every candidate inherits.
  ipcMain.handle("recruiter:settings", async () => readRecruiterSettings(ctx.root()));
  ipcMain.handle("recruiter:save-settings", async (_event, input: unknown) => saveRecruiterSettings(ctx.root(), input));
  /** Adds a candidate (their folder and profile with name and file prefix), then opens them. */
  ipcMain.handle("candidates:choose-files", async (_event, kind: unknown) => ctx.chooseFiles(kind === "resume" ? "resume" : kind === "image" ? "image" : "files"));
  /** Adds a candidate with everything the recruiter has (name, base resume, extra files, notes), then opens them. */
  ipcMain.handle("candidates:add", async (_event, name: unknown, intake: unknown) => change(async () => {
    const displayName = text(name, "candidate's name");
    const input = (intake && typeof intake === "object" ? intake : {}) as CandidateIntake;
    const files = Array.isArray(input.files) ? input.files.filter((path): path is string => typeof path === "string").slice(0, 50) : [];
    const resumePath = typeof input.resumePath === "string" && input.resumePath ? input.resumePath : null;
    const notes = typeof input.notes === "string" ? input.notes.slice(0, 50_000) : null;
    const entry = await addCandidate(ctx.root(), displayName);
    const folder = await candidatePath(ctx.root(), entry.id);
    const store = candidateSettingsStore(folder);
    await createCandidateProfile(folder, { fullName: displayName, artifactPrefix: artifactPrefixFor(displayName) }, await store.get());
    const result = await applyIntake(folder, store, { resumePath, files, notes });
    await open(entry.id);
    return { entry, ...result };
  }));
  const activeFolder = async () => {
    const folder = ctx.openFolder();
    if (!folder) throw new Error("Open a candidate first.");
    return folder;
  };
  ipcMain.handle("candidates:save-facts", async (_event, input: unknown) => {
    const folder = await activeFolder();
    // The form shows the interview location while the details have none, so that is what an edit is compared with (#705).
    return savingContactChanges(folder, () => saveApplicationFacts(folder, (input && typeof input === "object" ? input : {}) as FactsInput),
      ({ identity, preferences }) => ({ ...identity, location: identity.location ?? preferences.interview.location }));
  });
  // Proof of what was sent (recruiter plan R8 P4).
  ipcMain.handle("submission:get", async (_event, jobId: unknown) => readSubmission(await activeFolder(), id(jobId)));
  ipcMain.handle("submission:mark", async (_event, jobId: unknown) => { const folder = await activeFolder(); return recordSubmission(folder, id(jobId), (path) => exportMarkdownPdf(folder, path)); });
  ipcMain.handle("submission:undo", async (_event, jobId: unknown) => undoSubmission(await activeFolder(), id(jobId)));
  ipcMain.handle("submission:confirmation", async (_event, jobId: unknown, path: unknown) => {
    const source = typeof path === "string" && path ? path : (await ctx.chooseFiles("image"))[0];
    return source ? attachConfirmation(await activeFolder(), id(jobId), source) : readSubmission(await activeFolder(), id(jobId));
  });
  // Approval shortlist and weekly report (recruiter plan R8 P5). Approving writes the candidate's queue, so it is
  // done from the Candidates page, while no candidate is open in the window.
  const closedFolder = async (candidateId: string) => {
    if ((await state()).activeId === candidateId) throw new Error("Go to All candidates to approve jobs for this candidate.");
    return candidatePath(ctx.root(), candidateId);
  };
  ipcMain.handle("proposals:list", async (_event, candidateId: unknown) => readProposals(await candidatePath(ctx.root(), id(candidateId))));
  ipcMain.handle("proposals:approve", async (_event, candidateId: unknown, proposalId: unknown) => approveProposal(await closedFolder(id(candidateId)), id(proposalId)));
  ipcMain.handle("proposals:decline", async (_event, candidateId: unknown, proposalId: unknown) => declineProposal(await candidatePath(ctx.root(), id(candidateId)), id(proposalId)));
  ipcMain.handle("report:candidate", async (_event, candidateId: unknown, from: unknown, to: unknown) => {
    const day = (value: unknown) => { if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error("Choose the report's dates."); return value; };
    const rows = (await listPipeline(ctx.root())).filter((row) => row.candidateId === id(candidateId));
    return reportRows(rows.map((row) => ({ ...row, postingUrl: row.role?.source && /^https?:/i.test(row.role.source) ? row.role.source : null, statusText: statusLabel(row) })), day(from), day(to));
  });
  ipcMain.handle("review:get", async (_event, jobId: unknown) => applicationReview(await activeFolder(), id(jobId)));
  ipcMain.handle("candidates:notes", async () => readRecruiterNotes(await activeFolder()));
  /** Saves the open candidate's recruiter notes; returns the context path so the renderer checks it for Agy. */
  ipcMain.handle("candidates:save-notes", async (_event, notes: unknown) => {
    if (typeof notes !== "string") throw new Error("Notes must be text.");
    return saveRecruiterNotes(await activeFolder(), notes);
  });
  // Posting library and "Who is this for?" (recruiter plan R5).
  const id = (value: unknown) => String(value ?? "");
  ipcMain.handle("library:stage-link", async (_event, url: unknown, postingId: unknown) => stageLibraryLink(ctx.root(), id(url), id(postingId)));
  ipcMain.handle("library:stage-paste", async (_event, text: unknown, postingId: unknown) => stageLibraryPaste(ctx.root(), text, id(postingId)));
  ipcMain.handle("library:set-company", async (_event, postingId: unknown, company: unknown) => setLibraryCompany(ctx.root(), id(postingId), id(company)));
  ipcMain.handle("library:suggest", async (_event, postingId: unknown) => suggestCandidates(ctx.root(), id(postingId)));
  ipcMain.handle("library:list", async () => listLibrary(ctx.root()));
  ipcMain.handle("library:send", async (_event, postingId: unknown, candidateIds: unknown) => {
    if (!Array.isArray(candidateIds) || !candidateIds.length || candidateIds.length > 100) throw new Error("Choose at least one candidate.");
    return sendPosting(ctx.root(), id(postingId), candidateIds.map(id), (await state()).activeId);
  });
  // Export and delete (recruiter plan R6).
  ipcMain.handle("candidates:export", async (_event, candidateId: unknown) => {
    const roster = await readRoster(ctx.root());
    const entry = roster.candidates.find((candidate) => candidate.id === id(candidateId));
    if (!entry) throw new Error("That candidate isn't on the list.");
    const stamp = localDay();
    const target = await ctx.chooseSavePath(`${artifactPrefixFor(entry.displayName)}_${stamp}.zip`);
    if (!target) return null;
    const files = await zipFolder(await candidatePath(ctx.root(), entry.id), target, artifactPrefixFor(entry.displayName), skipInBackup);
    return { path: target, files };
  });
  ipcMain.handle("candidates:delete", async (_event, candidateId: unknown, typedName: unknown) => {
    const roster = await readRoster(ctx.root());
    const entry = roster.candidates.find((candidate) => candidate.id === id(candidateId));
    if (!entry) throw new Error("That candidate isn't on the list.");
    if (typeof typedName !== "string" || typedName.trim() !== entry.displayName) throw new Error(`Type ${entry.displayName} exactly to delete them.`);
    const remove = async () => {
      const removed = await deleteCandidate(ctx.root(), entry.id);
      await removeCandidateHistory(ctx.userDataPath(), entry.id);
      return removed;
    };
    const result = (await state()).activeId === entry.id ? await change(async () => { await ctx.closeCandidate(); return remove(); }) : await remove();
    return { ...result, removed: [...result.removed, "Their Agy history"] };
  });
  ipcMain.handle("pipeline:list", async () => listPipeline(ctx.root()));
  ipcMain.handle("pipeline:set-status", async (_event, entries: unknown, status: unknown) => {
    if (!Array.isArray(entries)) throw new Error("Choose the jobs to change.");
    return setPipelineStatus(ctx.root(), entries.map((entry) => ({ candidateId: id((entry as { candidateId?: unknown }).candidateId), jobId: id((entry as { jobId?: unknown }).jobId) })), status);
  });
  ipcMain.handle("candidates:busy", async () => ctx.busyReason());
  ipcMain.handle("candidates:next-queued", async () => nextQueuedCandidate(ctx.root(), (await state()).activeId));
  /** Closes the open candidate so the Candidates page shows (the recruiter's home). */
  ipcMain.handle("candidates:show-all", async () => change(closeOpen));
  ipcMain.handle("candidates:switch", async (_event, id: unknown) => change(() => open(String(id ?? ""))));
  ipcMain.handle("candidates:rename", async (_event, id: unknown, name: unknown) => renameCandidate(ctx.root(), String(id ?? ""), text(name, "candidate's name")));
  ipcMain.handle("candidates:set-status", async (_event, id: unknown, status: unknown) => {
    const next = candidateStatusSchema.parse(status);
    const save = () => setCandidateStatus(ctx.root(), String(id ?? ""), next);
    if (next !== "archived" || (await state()).activeId !== id) return save();
    return change(async () => { await ctx.closeCandidate(); return save(); });
  });
}
