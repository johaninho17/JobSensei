// Asked before a click or Enter makes a job's PDFs or marks it applied: a line still needs the person's check (U229,
// #718), Agy is still changing one, or a document still shows a phone, email or location they have changed (#705). The
// lines come from the same reading the job page draws (electron/job-lines.ts). With nothing to say, nothing is asked. The
// safe answer has the focus, so pressing Enter again and again never makes them. Every button that does either comes here.
import { plural } from "./app-shared";
import { oldContactWords } from "../shared/check-wording";
import { linesOf, needsLook } from "../shared/job-lines";
import { findingDocument, type NoteDocument } from "../shared/line-notes";
import { askConfirm } from "./confirm";

const docOf = (path: string): NoteDocument => /cover_letter\.md$/.test(path) ? "letter" : "resume";

/** May the PDFs of these documents (`jobs/<id>/…md`) be made now, or the job marked applied? `open` shows a document that isn't on screen yet. */
export async function mayMakePdfs(sources: string[], open?: (document: NoteDocument) => void, act: "pdfs" | "applied" = "pdfs"): Promise<boolean> {
  const jobId = sources[0]?.startsWith("jobs/") ? sources[0].split("/")[1] : undefined;
  if (!jobId) return true;
  const documents = [...new Set(sources.map(docOf))];
  const [contact, lines] = await Promise.all([
    window.sensei.jobs.oldContactDetails(jobId),
    // A job the app can't read line by line has no lines to name; its page says what is wrong with it.
    window.sensei.jobs.lines(jobId).catch(() => null),
  ]);
  const old = contact.filter((finding) => sources.includes(`jobs/${jobId}/${finding.artifact}`));
  const counts = documents.map((document) => ({ document, count: linesOf(lines?.[document] ?? null).filter(needsLook).length + (lines?.[document]?.notes.filter((note) => !note.contact).length ?? 0) })).filter(({ count }) => count > 0);
  const toCheck = counts.reduce((total, { count }) => total + count, 0);
  const working = lines?.asks.find((ask) => (ask.state === "waiting" || ask.state === "working") && documents.includes(ask.document));
  if (!old.length && !toCheck && !working) return true;
  const where = counts.map(({ document }) => document).sort().reverse().join(" and ");
  const first = (old.length ? findingDocument(old[0]!) : null) ?? counts.find(({ document }) => document === "resume")?.document ?? counts[0]?.document ?? working?.document ?? "resume";
  return askConfirm({
    title: [
      ...(toCheck ? [`${plural(toCheck, "line")} in the ${where} still ${toCheck === 1 ? "needs" : "need"} your check.`] : []),
      ...(working ? [`Agy is still changing a line in the ${working.document}.`] : []),
      ...(old.length ? [oldContactWords(old)] : []),
    ].join(" "),
    body: old.length ? "Change it in the document first, so the PDF doesn't go out with it." : toCheck ? "Keep it or change it in the document first, so nothing goes out that you haven't checked." : "Wait for the line first, so what goes out has the words you want.",
    confirmLabel: act === "applied" ? "Mark as applied anyway" : sources.length > 1 ? "Make the PDFs anyway" : "Make the PDF anyway",
    risk: "old",
    ...(open ? { instead: { label: `Open the ${first}`, act: () => open(first) } } : {}),
  });
}
