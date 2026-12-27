// What a match of the job search says once it is open in the list (U229, U233): what the app knows about it, and the
// decision under it. After a decision the row says what became of it and offers the next one; it never moves on by
// itself. A job of the person's own has a page, and a click on its row opens that.
import type { ReactNode } from "react";
import { shortDay, type InboxItem } from "../shared/job-search";
import { normalPayText } from "../shared/pay";
import { matchFlag } from "./jobs-list";

/** The first text of an open row. The focus rests here, never on a button, so pressing Enter again decides nothing. */
function Lead({ children }: { children: ReactNode }) { return <p className="row-lead" tabIndex={-1}>{children}</p>; }

/** A match of the job search. The app has its facts, not its requirements, so the posting itself is one click away. */
export function MatchDetail({ item, busy, onDraft, onLater, onNotForMe, next }: {
  item: InboxItem; busy: boolean; onDraft: () => void; onLater: () => void; onNotForMe: () => void;
  /** The next match that waits, named; null when none does. */
  next: { name: string; open: () => void } | null;
}) {
  const posting = <button className="btn-link" onClick={() => void window.sensei.jobSearch.openPosting(item.id)}>Open the posting</button>;
  const facts = [matchFlag(item), normalPayText(item.pay) ?? item.pay, item.location, item.postedAt ? `posted ${shortDay(item.postedAt) ?? item.postedAt}` : null, item.fit.gaps.length ? `asks for ${item.fit.gaps.slice(0, 5).join(", ")}` : null].filter(Boolean).join(", ");
  if (item.status !== "new") return <><Lead>{item.status === "dismissed" ? "Not for me" : item.status === "saved" ? "Saved" : "Waiting to be written"}</Lead><div className="row-choices">{next && <button className="btn-quiet" onClick={next.open}>Next: {next.name}</button>}{posting}</div></>;
  return <>
    <Lead>{facts ? facts.charAt(0).toUpperCase() + facts.slice(1) : "The posting names no pay or place."}</Lead>
    <div className="row-choices">
      <button className="btn-quiet" disabled={busy} onClick={onDraft}>Write resume and letter</button>
      <button className="btn-quiet" disabled={busy} onClick={onLater}>Save for later</button>
      <button className="btn-quiet" disabled={busy} onClick={onNotForMe}>Not for me</button>
      {posting}
    </div>
  </>;
}
