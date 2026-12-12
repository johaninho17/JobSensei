/**
 * One rule for every dropdown (U141): a menu opens where there is room. Menus are anchored to one side of their
 * button; when the page is narrow (both side panels open) that side can run under the sidebar or off the page, so
 * on open the menu is measured against the area it scrolls in and moved inside it.
 */
export type Box = { left: number; right: number };

const MARGIN = 8;
const MENUS = ".job-actions-menu, .jobs-more-menu, .tab-menu-list, .jobs-filters-menu, .info-tip-body, .topbar-menu-list, .iv-files-menu .menu";

/** How far (px) to move a menu sideways so it sits inside `area`; 0 when it already fits. */
export function menuShift(menu: Box, area: Box, margin = MARGIN): number {
  const room = area.right - area.left - margin * 2;
  if (menu.right - menu.left >= room) return area.left + margin - menu.left;
  if (menu.left < area.left + margin) return area.left + margin - menu.left;
  if (menu.right > area.right - margin) return area.right - margin - menu.right;
  return 0;
}

/** The box a menu must stay inside: the nearest element that clips or scrolls it, within the window. */
function areaOf(element: Element): Box {
  let box: Box = { left: 0, right: window.innerWidth };
  for (let node = element.parentElement; node; node = node.parentElement) {
    const style = getComputedStyle(node);
    if (/(auto|scroll|hidden)/.test(style.overflowX)) {
      const rect = node.getBoundingClientRect();
      box = { left: Math.max(box.left, rect.left), right: Math.min(box.right, rect.right) };
      break;
    }
  }
  return box;
}

export function placeMenu(menu: HTMLElement): void {
  menu.style.translate = "";
  const rect = menu.getBoundingClientRect();
  if (!rect.width) return;
  const shift = menuShift({ left: rect.left, right: rect.right }, areaOf(menu));
  if (shift) menu.style.translate = `${Math.round(shift)}px 0`;
}

/** Installed once: every menu is placed when its <details> opens or when it is drawn (menus shown by state). */
export function installMenuPlacement(root: Document = document): void {
  root.addEventListener("toggle", (event) => {
    const details = event.target;
    if (!(details instanceof HTMLDetailsElement) || !details.open) return;
    for (const menu of details.querySelectorAll<HTMLElement>(MENUS)) if (menu.closest("details") === details) placeMenu(menu);
  }, true);
  new MutationObserver((records) => {
    for (const record of records) for (const node of record.addedNodes) {
      if (!(node instanceof HTMLElement)) continue;
      const menus = node.matches(MENUS) ? [node] : [...node.querySelectorAll<HTMLElement>(MENUS)];
      if (menus.length) requestAnimationFrame(() => menus.forEach(placeMenu));
    }
  }).observe(root.body, { childList: true, subtree: true });
}
