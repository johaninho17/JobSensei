// Recruiter Edition: the one way the open candidate changes (#717). Opening, adding, archiving, or deleting a candidate,
// and going back to the list, all pass through `changeCandidate`: it saves the box being typed in, asks about unsaved
// text, and only then tells the main process. Every change reloads the window, so no screen keeps the previous
// candidate's jobs, files, or drafts. Nothing else calls these bridge functions (tests/switch-candidate.test.ts).
import { agyChat } from "./agy-chat";
import { askConfirm, confirmDiscard, confirmQueue } from "./confirm";
import { dropTypedDrafts, hasTypedDraft, typedDraftNames } from "./ui-state";
import { dropEdits, hasUnsavedEdits, leaveBox, stopCloseWarnings } from "./unsaved";

type Candidates = typeof window.sensei.candidates;
let changing = false;

/**
 * Runs `act`, then reloads the window. False when the user stays, or when a change is already under way. When `act`
 * fails the page stays as it was, with its unsaved text, and the error is thrown: the main process keeps the same
 * candidate open. `leaves`: the open candidate's Agy stops, so an answer it is still writing is asked about.
 */
export async function changeCandidate(act: () => Promise<unknown>, options: { ask?: boolean; reload?: boolean; leaves?: boolean } = {}): Promise<boolean> {
  const { ask = true, reload = true, leaves = false } = options;
  // One question at a time: the one on screen is answered first.
  if (changing || confirmQueue.size() > 0) return false;
  changing = true;
  let leaving = false;
  try {
    const box = leaveBox();
    const stay = () => { box?.focus(); return false; };
    if (hasUnsavedEdits() || hasTypedDraft()) {
      const typed = typedDraftNames();
      // One kind of text is named; with an editor or two kinds it is "your unsaved changes".
      if (!ask || !(await confirmDiscard(!hasUnsavedEdits() && typed.length === 1 ? typed[0] : undefined))) return stay();
    }
    if (leaves && (agyChat.answering || agyChat.consoleSentAt !== null)) {
      if (!ask || !(await askConfirm({ title: "Stop Agy's answer?", body: "Agy is still working on what you sent in its panel. Leaving this candidate stops it.", confirmLabel: "Stop and leave", risk: "loses" }))) return stay();
    }
    // Nothing can be typed or clicked while the folder changes: it would belong to nobody.
    document.body.inert = true;
    await act();
    // Only now: when the change is refused, the text is still there.
    dropEdits();
    dropTypedDrafts();
    if (reload) { leaving = true; reloadWindow(); }
    return true;
  } finally {
    if (!leaving) { changing = false; document.body.inert = false; }
  }
}

/** Leaving the open candidate: a running job is told at once, before any question about unsaved text. */
async function leaveCandidate(act: () => Promise<unknown>): Promise<boolean> {
  const busy = await window.sensei.candidates.busy();
  if (busy) throw new Error(busy);
  return changeCandidate(act, { leaves: true });
}

function reloadWindow(): void {
  stopCloseWarnings();
  window.location.reload();
}

/** Asks first, like the others, but changes nothing: after a rename or a status the list is read again. */
export const reloadCandidates = () => changeCandidate(async () => undefined);
export const openCandidate = (id: string) => leaveCandidate(() => window.sensei.candidates.switchTo(id));
/** The queue moving on by itself never asks: with unsaved text on screen it stays. */
export const moveToCandidate = (id: string) => changeCandidate(() => window.sensei.candidates.switchTo(id), { ask: false, leaves: true });
export const showAllCandidates = () => leaveCandidate(() => window.sensei.candidates.showAll());
export const addCandidate = (...input: Parameters<Candidates["add"]>) => leaveCandidate(() => window.sensei.candidates.add(...input));
export const setCandidateStatus = (...input: Parameters<Candidates["setStatus"]>) => changeCandidate(() => window.sensei.candidates.setStatus(...input), { leaves: input[1] === "archived" });
export const renameCandidate = (...input: Parameters<Candidates["rename"]>) => changeCandidate(() => window.sensei.candidates.rename(...input));

/** Deletes a candidate and returns what was removed, which the page shows before it reloads; null when the user stays. */
export async function deleteCandidate(...input: Parameters<Candidates["deleteCandidate"]>): Promise<string[] | null> {
  let removed: string[] | null = null;
  await changeCandidate(async () => { removed = (await window.sensei.candidates.deleteCandidate(...input)).removed; }, { reload: false, leaves: true });
  return removed;
}
