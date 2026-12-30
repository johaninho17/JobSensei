/**
 * Someone who works with the keyboard keeps their place (#797). A row that moves to another group is drawn anew, and a
 * button is off while it works; both drop the focus to the top of the page. This gives it back to the same control, for
 * the whole app; main.tsx installs it once. It never takes the focus from something else, and a click beside it lets go of it.
 * A control that is gone for good (Make PDFs once they are made, Draft now once the job is first) leaves the focus on the
 * first control of the group it stood in: the nearest element marked `data-keep-focus` (#827).
 */
/** How long a group may take to show what replaces a control. */
const SETTLES_MS = 400;
const CONTROLS = "button:not(:disabled), summary, select:not(:disabled), a[href], input:not(:disabled)";
/** How long a control that was taken away may take to come back. */
const COMES_BACK_MS = 1500;

type Control = { isConnected: boolean; disabled?: boolean };
/** What gets the focus back: the control itself once it is on again, or the one of the same name that replaced it. */
export function controlToFocus<T extends Control>(last: T, goneFor: number, sameName: () => T | undefined): T | undefined {
  if (last.isConnected) return last.disabled ? undefined : last;
  return goneFor <= COMES_BACK_MS ? sameName() : undefined;
}

export function installKeepFocus(root: Document = document): void {
  let last: HTMLElement | null = null;
  let goneAt = 0;
  let groups: HTMLElement[] = [];
  const toGroup = (gone: HTMLElement) => {
    if (last !== gone || gone.isConnected || (root.activeElement && root.activeElement !== root.body) || root.querySelector("[aria-modal='true']")) return;
    groups.filter((group) => group.isConnected).flatMap((group) => [...group.querySelectorAll<HTMLElement>(CONTROLS)]).find((control) => control.getClientRects().length > 0)?.focus();
  };
  root.addEventListener("focusin", (event) => { last = event.target as HTMLElement; goneAt = 0;
    groups = [];
    for (let group = last.closest<HTMLElement>("[data-keep-focus]"); group; group = group.parentElement?.closest<HTMLElement>("[data-keep-focus]") ?? null) groups.push(group);
  });
  // The person left it, with a click beside it: it is still there and on, and nothing else has the focus.
  root.addEventListener("focusout", () => window.setTimeout(() => {
    if (root.activeElement === root.body && last?.isConnected && !(last as HTMLButtonElement).disabled) last = null;
  }));
  new MutationObserver(() => {
    if (!last || (root.activeElement && root.activeElement !== root.body)) return;
    if (!last.isConnected && !goneAt) { goneAt = Date.now(); const gone = last; if (groups.length) window.setTimeout(() => toGroup(gone), SETTLES_MS); }
    const name = last.getAttribute("aria-label");
    const tag = last.tagName;
    const to = controlToFocus(last as HTMLButtonElement, goneAt ? Date.now() - goneAt : 0, () =>
      name ? [...root.querySelectorAll<HTMLButtonElement>(tag)].find((element) => element.getAttribute("aria-label") === name && !element.disabled) : undefined);
    const modal = [...root.querySelectorAll("[aria-modal='true']")].at(-1);
    if (to && (!modal || modal.contains(to))) to.focus();
  }).observe(root.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["disabled"] });
}
