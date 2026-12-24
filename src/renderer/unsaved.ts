// Unsaved edits, in one place (#450). An editor says it holds unsaved text with `useUnsavedEdits(dirty)`; anything
// that would take it off the screen goes through `leaveEdits` or `whenSaved`. It used to be a callback each page had
// to pass along, and the job page passed one that did nothing, so a resume edit was lost on the next click.
import { useEffect } from "react";
import { confirmDiscard } from "./confirm";

const holding = new Set<symbol>();

export function holdEdits(): () => void {
  const id = Symbol("unsaved");
  holding.add(id);
  return () => { holding.delete(id); };
}

export const hasUnsavedEdits = () => holding.size > 0;

/** Marks this component as holding unsaved text until it is saved or gone. Closing the window asks too. */
export function useUnsavedEdits(dirty: boolean): void {
  useEffect(() => {
    if (!dirty) return;
    const release = holdEdits();
    const warnBeforeClosing = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", warnBeforeClosing);
    return () => { release(); window.removeEventListener("beforeunload", warnBeforeClosing); };
  }, [dirty]);
}

/** True when nothing is unsaved, or the user chose to discard it. Discarded text is let go, so one move asks once. */
export async function leaveEdits(): Promise<boolean> {
  if (!hasUnsavedEdits()) return true;
  const discard = await confirmDiscard();
  if (discard) holding.clear();
  return discard;
}

/** Does it at once when nothing is unsaved; asks first otherwise. */
export function whenSaved(act: () => void): void {
  if (!hasUnsavedEdits()) act();
  else void leaveEdits().then((leave) => { if (leave) act(); });
}
