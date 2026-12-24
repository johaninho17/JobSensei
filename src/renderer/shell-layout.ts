import { useEffect, useState, type RefObject } from "react";

/**
 * Who gives way when the window is narrow (#585, U211). The page keeps PAGE_MIN; the sidebar steps aside first, then the
 * Agy panel narrows to AGY_MIN, then Agy fills the window by itself. The widths and choices the user saved are only read
 * here, never changed, so a wider window brings everything back.
 */
export const PAGE_MIN = 540;
export const AGY_MIN = 340;
/** Below this the panel's header needs tighter spacing to stay on one row. */
export const AGY_SLIM = 370;
export const GRIP = 7;
/** Page content narrower than this has no room for the preview beside the Jobs list, nor for every job tab. */
export const NARROW_PAGE = 700;

export type ShellLayout = {
  /** Agy fills the window; the page waits behind it. */
  cover: boolean;
  /** There is room for the sidebar beside the page, whether or not the user hid it. */
  fits: boolean;
  /** The sidebar is beside the page. */
  docked: boolean;
  /** The Agy panel's width beside the page; 0 when it is closed or fills the window. */
  agy: number;
};

export function shellLayout({ window, sidebarOpen, sidebarWidth, agyOpen, agyWidth }: { window: number; sidebarOpen: boolean; sidebarWidth: number; agyOpen: boolean; agyWidth: number }): ShellLayout {
  // Someone who dragged the panel below AGY_MIN keeps that width.
  const cover = agyOpen && window < PAGE_MIN + GRIP + Math.min(AGY_MIN, agyWidth);
  const beside = agyOpen && !cover ? agyWidth + GRIP : 0;
  const fits = !cover && window - beside - sidebarWidth >= PAGE_MIN;
  const docked = sidebarOpen && fits;
  const rest = window - (docked ? sidebarWidth : 0);
  return { cover, fits, docked, agy: beside ? Math.min(agyWidth, rest - GRIP - PAGE_MIN) : 0 };
}

export function useWindowWidth(): number {
  const [width, setWidth] = useState(() => globalThis.window?.innerWidth ?? 1440);
  useEffect(() => {
    const read = () => setWidth(window.innerWidth);
    window.addEventListener("resize", read);
    return () => window.removeEventListener("resize", read);
  }, []);
  return width;
}

/** True while the element's content is narrower than NARROW_PAGE, the width its `app-page` container queries use. */
export function useNarrowPage(ref: RefObject<HTMLElement | null>): boolean {
  const [narrow, setNarrow] = useState(false);
  useEffect(() => {
    if (!ref.current) return;
    const observer = new ResizeObserver(([entry]) => setNarrow(entry!.contentRect.width < NARROW_PAGE));
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, [ref]);
  return narrow;
}
