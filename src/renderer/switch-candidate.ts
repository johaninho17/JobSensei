// Recruiter Edition: the one way the open candidate changes (#717). Opening, adding, archiving, or deleting a candidate,
// and going back to the list, all pass through `changeCandidate`: it saves the box being typed in, asks about unsaved
// text, and only then tells the main process. Every change reloads the window, so no screen keeps the previous
// candidate's jobs, files, or drafts. Nothing else calls these bridge functions (tests/switch-candidate.test.ts).
import { confirmDiscard, confirmQueue } from "./confirm";
import { dropTypedDrafts, hasTypedDraft } from "./ui-state";
import { hasUnsavedEdits, leaveBox, leaveEdits, stopCloseWarnings } from "./unsaved";

type Candidates = typeof window.sensei.candidates;
let changing = false;

/**
 * Runs `act`, then reloads the window. False when the user stays, or when a change is already under way. When `act`
 * fails the page stays as it was and the error is thrown: the main process keeps the same candidate open.
 */
export async function changeCandidate(act: () => Promise<unknown>, options: { ask?: boolean; reload?: boolean } = {}): Promise<boolean> {
  const { ask = true, reload = true } = options;
  // One question at a time: the one on screen is answered first.
  if (changing || confirmQueue.size() > 0) return false;
  changing = true;
  let leaving = false;
  try {
    const box = leaveBox();
    const free = !hasUnsavedEdits() && !hasTypedDraft();
    if (!free && !(ask && await (hasUnsavedEdits() ? leaveEdits() : confirmDiscard("the text in Add jobs")))) { box?.focus(); return false; }
    // Nothing can be typed or clicked while the folder changes: it would belong to nobody.
    document.body.inert = true;
    await act();
    dropTypedDrafts();
    if (reload) { leaving = true; reloadWindow(); }
    return true;
  } finally {
    if (!leaving) { changing = false; document.body.inert = false; }
  }
}

function reloadWindow(): void {
  stopCloseWarnings();
  window.location.reload();
}

/** Asks first, like the others, but changes nothing: after a rename or a status the list is read again. */
export const reloadCandidates = () => changeCandidate(async () => undefined);
export const openCandidate = (id: string) => changeCandidate(() => window.sensei.candidates.switchTo(id));
/** The queue moving on by itself never asks: with unsaved text on screen it stays. */
export const moveToCandidate = (id: string) => changeCandidate(() => window.sensei.candidates.switchTo(id), { ask: false });
export const showAllCandidates = () => changeCandidate(() => window.sensei.candidates.showAll());
export const addCandidate = (...input: Parameters<Candidates["add"]>) => changeCandidate(() => window.sensei.candidates.add(...input));
export const setCandidateStatus = (...input: Parameters<Candidates["setStatus"]>) => changeCandidate(() => window.sensei.candidates.setStatus(...input));
export const renameCandidate = (...input: Parameters<Candidates["rename"]>) => changeCandidate(() => window.sensei.candidates.rename(...input));

/** Deletes a candidate and returns what was removed, which the page shows before it reloads; null when the user stays. */
export async function deleteCandidate(...input: Parameters<Candidates["deleteCandidate"]>): Promise<string[] | null> {
  let removed: string[] | null = null;
  await changeCandidate(async () => { removed = (await window.sensei.candidates.deleteCandidate(...input)).removed; }, { reload: false });
  return removed;
}
