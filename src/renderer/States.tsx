// What a page or a section says when it has nothing to show, is still reading, or could not do something (U229, U191).
// One line each, next to where the content would be; never a box, a picture, or an apology.
import type { ReactNode } from "react";

/** Nothing here yet: one line, and at most one action. */
export function EmptyLine({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return <p className="empty-line"><span>{children}</span>{action}</p>;
}

/** Still reading. Screen readers hear it; it stands where the content will be. */
export function Loading({ children = "Reading…" }: { children?: ReactNode }) {
  return <p className="empty-line" role="status"><span>{children}</span></p>;
}

/** Something failed: what, in plain words, and what to do about it. */
export function Problem({ children, id }: { children: ReactNode; id?: string }) {
  return <p className="inline-error" id={id} role="alert">{children}</p>;
}
