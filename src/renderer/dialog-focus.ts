/**
 * One rule for every window over the page, whoever draws it (#797): Tab stays inside while it is open, and when it closes
 * the focus goes back to what opened it. Anything with `aria-modal="true"` gets both from the listener installed once in
 * main.tsx; Escape stays with the window itself, because some ask first.
 */
const CAN_FOCUS = "a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), summary, [tabindex]:not([tabindex='-1'])";
const MODAL = "[aria-modal='true']";

/** Where Tab goes when it would leave the window, or null to let the browser move the focus. `at` is -1 when it is on none of the stops. */
export function wrapTab(at: number, count: number, back: boolean, inside: boolean): number | null {
  if (!count) return null;
  if (!inside) return back ? count - 1 : 0;
  if (back) return at <= 0 ? count - 1 : null;
  return at === count - 1 ? 0 : null;
}

type Opened<T> = { modal: T; opener: T | null };
/** Takes the closed windows off the list. Gives the opener of the lowest one, which is what the person came from. */
export function openerOfClosed<T extends { isConnected: boolean }>(opened: Opened<T>[]): { opener: T | null; left: Opened<T>[] } {
  const closed = opened.filter((entry) => !entry.modal.isConnected);
  return { opener: closed.find((entry) => entry.opener?.isConnected)?.opener ?? null, left: opened.filter((entry) => entry.modal.isConnected) };
}

export function installDialogFocus(root: Document = document): void {
  let opened: Opened<HTMLElement>[] = [];
  let last: HTMLElement | null = null;
  root.addEventListener("focusin", (event) => {
    const target = event.target as HTMLElement;
    const modal = target.closest<HTMLElement>(MODAL);
    if (modal && !opened.some((entry) => entry.modal === modal)) opened = [...opened, { modal, opener: last }];
    last = target;
  });
  root.addEventListener("keydown", (event) => {
    if (event.key !== "Tab" || event.defaultPrevented) return;
    const modal = [...root.querySelectorAll<HTMLElement>(MODAL)].at(-1);
    // A terminal takes Tab as a key of its own.
    if (!modal || (event.target as Element | null)?.closest?.(".xterm")) return;
    const stops = [...modal.querySelectorAll<HTMLElement>(CAN_FOCUS)].filter((element) => element.tabIndex >= 0 && element.getClientRects().length > 0);
    const active = root.activeElement as HTMLElement;
    const to = wrapTab(stops.indexOf(active), stops.length, event.shiftKey, modal.contains(active));
    if (to === null && stops.length) return;
    event.preventDefault();
    if (to !== null) stops[to]!.focus();
  });
  new MutationObserver(() => {
    if (!opened.some((entry) => !entry.modal.isConnected)) return;
    const { opener, left } = openerOfClosed(opened);
    opened = left;
    // A window that sent the focus somewhere itself, such as a page it opened, keeps that.
    if (root.activeElement === root.body || !root.activeElement) opener?.focus({ preventScroll: true });
  }).observe(root.body, { childList: true, subtree: true });
}
