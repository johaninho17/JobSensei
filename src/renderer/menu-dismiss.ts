import { useEffect, useRef, type RefObject } from "react";

/**
 * One rule for every menu and popover (#531): a click anywhere outside closes it, and so does the focus moving outside
 * (Tab), and Escape (focus goes back to its button). `<details>` menus are closed by the listener installed once in main.tsx; menus shown by React state
 * use `useDismiss`. No component adds its own outside-click listener (tests/menu-dismiss.test.ts scans for one).
 */

/** What a popover's body is: the menu template (U141) or an info tip. It is a direct child of its `<details>`. */
export const POPOVER_BODY = ".menu, .info-tip-body";

type Node = { contains(other: unknown): boolean };

/** The open popovers a pointer-down on `target` closes: every one it landed outside of. */
export function popoversToClose<T extends Node>(open: readonly T[], target: unknown): T[] {
  return open.filter((popover) => !popover.contains(target));
}

/** The popover Escape closes: the innermost open one (the last in document order holds any nested inside earlier ones). */
export function popoverForEscape<T>(open: readonly T[]): T | null {
  return open.length ? open[open.length - 1]! : null;
}

/** The popovers no dialog covers. A question asked from a menu is outside it, and Escape answers the question (#717). */
export function notBehind<T extends Node>(open: readonly T[], dialogs: readonly Node[]): T[] {
  return open.filter((popover) => dialogs.every((dialog) => popover.contains(dialog) || dialog.contains(popover)));
}

/** The open popovers the focus left. A question asked from a menu takes the focus and gives it back, so the menu waits. */
export function leftByFocus<T extends Node>(open: readonly T[], target: unknown): T[] {
  const dialog = (target as Element | null)?.closest?.("[aria-modal='true']");
  return popoversToClose(dialog ? notBehind(open, [dialog as Node]) : open, target);
}

function openPopovers(root: Document): HTMLDetailsElement[] {
  return [...root.querySelectorAll<HTMLDetailsElement>("details[open]")].filter((details) =>
    [...details.children].some((child) => child.matches(POPOVER_BODY)));
}

/** Installed once: closes open `<details>` menus and popovers on an outside pointer-down and on Escape. */
export function installMenuDismiss(root: Document = document): void {
  root.addEventListener("pointerdown", (event) => {
    for (const details of popoversToClose(openPopovers(root), event.target)) details.open = false;
  }, true);
  root.addEventListener("focusin", (event) => {
    for (const details of leftByFocus(openPopovers(root), event.target)) details.open = false;
  });
  root.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || event.defaultPrevented) return;
    const details = popoverForEscape(notBehind(openPopovers(root), [...root.querySelectorAll("[aria-modal='true']")]));
    if (!details) return;
    // Escape closes the menu only, not the panel or page behind it.
    event.preventDefault();
    event.stopImmediatePropagation();
    details.open = false;
    details.querySelector<HTMLElement>(":scope > summary")?.focus();
  }, true);
}

/** For a menu shown by state: an outside pointer-down or Escape calls `onClose` while `open`. `trigger`: its button, when that sits outside `ref`. */
export function useDismiss(ref: RefObject<HTMLElement | null>, open: boolean, onClose: () => void, trigger?: RefObject<HTMLElement | null>): void {
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => { if (ref.current && !trigger?.current?.contains(event.target as globalThis.Node) && popoversToClose([ref.current], event.target).length) close.current(); };
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape" && !event.defaultPrevented) { event.preventDefault(); close.current(); } };
    const left = (event: FocusEvent) => { if (ref.current && !trigger?.current?.contains(event.target as globalThis.Node) && leftByFocus([ref.current], event.target).length) close.current(); };
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("focusin", left);
    document.addEventListener("keydown", escape);
    return () => { document.removeEventListener("pointerdown", outside, true); document.removeEventListener("focusin", left); document.removeEventListener("keydown", escape); };
  }, [open, ref, trigger]);
}
