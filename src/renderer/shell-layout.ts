import { useEffect, useState, type RefObject } from "react";

/**
 * Who gives way when the window is narrow (U211, U229). The document on screen keeps a readable width, so the Agy panel
 * stands beside the page only when both fit; then the page gets narrower, and the two-text layout folds its left list
 * (`listFolds`) before the document does. Without that room the panel is a drawer at the bottom of the window, as wide as the window. The panel width the
 * person dragged is only read here, never changed, so a wider window brings it back.
 */

/** A document stays readable down to about 60 characters a line, sheet padding included (measured on the resume at 15px). */
export const DOC_READABLE = 520;
/** The page's own padding, left and right together, in a window short of room (--space-5 in layout.css). */
const PAGE_PADDING = 48;
export const PAGE_MIN = DOC_READABLE + PAGE_PADDING;
export const AGY_MIN = 340;
/** Below this the panel's header needs tighter spacing to stay on one row. */
export const AGY_SLIM = 370;
export const GRIP = 7;
/** The left list of the two-text layout, and the space between the two (parts.css). */
export const LIST_MIN = 300;
export const LIST_GAP = 32;
/** Page content narrower than this has no room for the preview beside the Jobs list, nor for every job tab. */
export const NARROW_PAGE = 700;

export type ShellLayout = {
  /** The Agy panel stands at the bottom, because beside it the document would be too narrow to read. */
  drawer: boolean;
  /** The Agy panel's width; 0 when it is closed. */
  agy: number;
};

export function shellLayout({ window, agyOpen, agyWidth }: { window: number; agyOpen: boolean; agyWidth: number }): ShellLayout {
  if (!agyOpen) return { drawer: false, agy: 0 };
  // Someone who dragged the panel below AGY_MIN keeps that width.
  const drawer = window < PAGE_MIN + GRIP + Math.min(AGY_MIN, agyWidth);
  return { drawer, agy: drawer ? window : Math.min(agyWidth, window - GRIP - PAGE_MIN) };
}

/** Whether the two-text layout, given this much width, shows its list on request instead of beside the document. */
export function listFolds(width: number): boolean {
  return width < LIST_MIN + LIST_GAP + DOC_READABLE;
}

/** The finished page is drawn this wide at full size (612 points at 1.25, in Documents.tsx). */
export const PDF_PAGE = 765;

/** The same rule while the finished page is shown (#805): the list gives way before the page drops under nine tenths of its size. */
export function pageFolds(width: number): boolean {
  const beside = width - LIST_GAP - Math.max(LIST_MIN, (width - LIST_GAP) * 0.4);
  return beside < PDF_PAGE * 0.9;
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

/** True while `is` says so of the element's content width. `is` must be a function that never changes. */
export function useWidthRule(ref: RefObject<HTMLElement | null>, is: (width: number) => boolean): boolean {
  const [on, setOn] = useState(false);
  useEffect(() => {
    if (!ref.current) return;
    const observer = new ResizeObserver(([entry]) => setOn(is(entry!.contentRect.width)));
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, [ref, is]);
  return on;
}

/** The groups of the Jobs list stand in one column up to this width (parts.css, `grouped-list`). */
export const listStacks = (width: number): boolean => width <= 1000;
const isNarrow = (width: number) => width < NARROW_PAGE;
/** True while the element's content is narrower than NARROW_PAGE, the width its `app-page` container queries use. */
export const useNarrowPage = (ref: RefObject<HTMLElement | null>): boolean => useWidthRule(ref, isNarrow);
