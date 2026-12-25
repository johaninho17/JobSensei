// Unsaved edits, in one place (#450). An editor says it holds unsaved text with `useUnsavedEdits(dirty)`; anything
// that would take it off the screen goes through `leaveEdits` or `whenSaved`. It used to be a callback each page had
// to pass along, and the job page passed one that did nothing, so a resume edit was lost on the next click.
import { useEffect, useRef } from "react";
import { confirmDiscard } from "./confirm";

const holding = new Map<symbol, () => void>();
let warnsOnClose = true;

/** The window reloads after `leaveEdits` was answered (switch-candidate.ts), so it doesn't ask a second time. */
export function stopCloseWarnings(): void { warnsOnClose = false; }

/** `discard` puts the saved text back. */
export function holdEdits(discard: () => void): () => void {
  const id = Symbol("unsaved");
  holding.set(id, discard);
  return () => { holding.delete(id); };
}

export const hasUnsavedEdits = () => holding.size > 0;

/** Marks this component as holding unsaved text until it is saved or gone. Closing the window asks too. */
export function useUnsavedEdits(dirty: boolean, discard: () => void): void {
  const latest = useRef(discard);
  latest.current = discard;
  useEffect(() => {
    if (!dirty) return;
    const release = holdEdits(() => latest.current());
    const warnBeforeClosing = (event: BeforeUnloadEvent) => { if (!warnsOnClose) return; event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", warnBeforeClosing);
    return () => { release(); window.removeEventListener("beforeunload", warnBeforeClosing); };
  }, [dirty]);
}

/** A draft kept while the app is open (useUiState) is lost only by closing the window, so only that asks (#687). */
export function useCloseWarning(dirty: boolean): void {
  useEffect(() => {
    if (!dirty) return;
    const warnBeforeClosing = (event: BeforeUnloadEvent) => { if (!warnsOnClose) return; event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", warnBeforeClosing);
    return () => window.removeEventListener("beforeunload", warnBeforeClosing);
  }, [dirty]);
}

/**
 * Closing the window leaves the box being typed in (#687), so a box that saves when it is left saves as always: Tracking
 * notes, tags, an interview's note, why a job ended. The app waits for that save before it quits (electron/main.ts).
 */
export function leaveBoxOnClose(): () => void {
  window.addEventListener("beforeunload", leaveBox);
  return () => window.removeEventListener("beforeunload", leaveBox);
}

/** Leaves the box being typed in and returns it, or null when none is. */
export function leaveBox(): HTMLInputElement | HTMLTextAreaElement | null {
  const box = document.activeElement;
  if (!(box instanceof HTMLInputElement || box instanceof HTMLTextAreaElement)) return null;
  box.blur();
  return box;
}

/** True when nothing is unsaved, or the user chose to discard it. Discarding puts the
 *  saved text back, so an editor that stays on screen is not left with text nobody warns about. */
export async function leaveEdits(): Promise<boolean> {
  if (!hasUnsavedEdits()) return true;
  const discard = await confirmDiscard();
  if (discard) dropEdits();
  return discard;
}

/** Puts the saved text back in every editor. Asked for by itself only once what the user agreed to has really happened. */
export function dropEdits(): void {
  const editors = [...holding.values()];
  holding.clear();
  for (const reset of editors) reset();
}

/** Does it at once when nothing is unsaved; asks first otherwise. */
export function whenSaved(act: () => void): void {
  if (!hasUnsavedEdits()) act();
  else void leaveEdits().then((leave) => { if (leave) act(); });
}
