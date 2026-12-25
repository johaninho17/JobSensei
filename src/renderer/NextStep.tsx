// The one thing to do next: the only brass on a screen, and at most once on it (U229). The sentence states a fact the
// app has; `next-step.ts` writes the ones about a resume. Without a next step the screen says so in plain grey.
import type { ReactNode } from "react";
import { NOTHING_NEXT } from "./words";

export function NextStep({ sentence, detail, action, wide = false, children }: {
  /** Null when nothing needs the person. */
  sentence: ReactNode | null;
  detail?: ReactNode;
  action?: { label: string; onClick: () => void; disabled?: boolean };
  /** On Jobs it opens the page; on a job page it is only as wide as its words. */
  wide?: boolean;
  children?: ReactNode;
}) {
  if (sentence === null) return <p className="nothing-next">{NOTHING_NEXT}</p>;
  return <section className={wide ? "next is-wide" : "next"} aria-label="Next step">
    <p><strong>{sentence}</strong>{detail && <small>{detail}</small>}</p>
    {action && <button className="btn-primary" disabled={action.disabled} onClick={action.onClick}>{action.label}</button>}
    {children}
  </section>;
}
