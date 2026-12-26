// The one thing to do next: the only brass on a screen, and at most once on it (U229). The sentence states a fact the
// app has; `next-step.ts` writes the ones about a resume. Without a next step the screen says so in plain grey.
import type { ReactNode } from "react";
import { NOTHING_NEXT } from "./words";

export function NextStep({ sentence, detail, files, action, headline = false, children }: {
  /** Null when nothing needs the person. */
  sentence: ReactNode | null;
  detail?: ReactNode;
  /** The PDFs to drag, before the button. */
  files?: ReactNode;
  action?: { label: string; onClick: () => void; disabled?: boolean };
  /** On Jobs the sentence is the page's headline; on a job page it is a strip as wide as its words. */
  headline?: boolean;
  children?: ReactNode;
}) {
  if (sentence === null) return headline ? <section className="next-head"><h1>{NOTHING_NEXT}</h1>{children}</section> : <p className="nothing-next">{NOTHING_NEXT}</p>;
  if (headline) return <section className="next-head" aria-label="Next step">
    <div><p className="next-word">Next</p><h1>{sentence}</h1>{detail && <p>{detail}</p>}</div>
    {action && <button className="btn-primary" disabled={action.disabled} onClick={action.onClick}>{action.label}</button>}
    {children}
  </section>;
  return <section className="next" aria-label="Next step">
    <p><strong>{sentence}</strong>{detail && <small>{detail}</small>}</p>
    {files}
    {action && <button className="btn-primary" disabled={action.disabled} onClick={action.onClick}>{action.label}</button>}
    {children}
  </section>;
}
