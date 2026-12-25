// Asked before a click or Enter makes a job's PDFs: a line still needs the user's check (U229), or a document still shows
// a phone, email or location they have changed (#705). The check decides both (`framingLines` and OLD_CONTACT_DETAILS,
// electron/application-validation.ts); with nothing to say, nothing is asked. The safe answer has the focus, so pressing
// Enter again and again never makes them. Every button that makes a job's PDF comes through here.
import { plural } from "./app-shared";
import { oldContactWords } from "../shared/check-wording";
import { findingDocument, type NoteDocument } from "../shared/line-notes";
import { askConfirm } from "./confirm";

const docOf = (path: string): NoteDocument => /cover_letter\.md$/.test(path) ? "letter" : "resume";

/** May the PDFs of these documents (`jobs/<id>/…md`) be made now? `open` shows a document that isn't on screen yet. */
export async function mayMakePdfs(sources: string[], open?: (document: NoteDocument) => void): Promise<boolean> {
  const jobId = sources[0]?.startsWith("jobs/") ? sources[0].split("/")[1] : undefined;
  if (!jobId) return true;
  const documents = sources.map(docOf);
  const [contact, lines] = await Promise.all([
    window.sensei.jobs.oldContactDetails(jobId),
    // A job the check can't read has no flagged lines to name; its page says what is wrong with it.
    window.sensei.jobs.framingLines(jobId).catch(() => []),
  ]);
  const old = contact.filter((finding) => sources.includes(`jobs/${jobId}/${finding.artifact}`));
  const toCheck = lines.map((line) => ({ ...line, document: line.artifact === "resume" ? "resume" as const : "letter" as const })).filter((line) => !line.kept && documents.includes(line.document));
  if (!old.length && !toCheck.length) return true;
  const where = [...new Set(toCheck.map((line) => line.document))].sort().reverse().join(" and ");
  const first = old.length ? findingDocument(old[0]!) ?? "resume" : toCheck.some((line) => line.document === "resume") ? "resume" : "letter";
  return askConfirm({
    title: [...(toCheck.length ? [`${plural(toCheck.length, "line")} in the ${where} still ${toCheck.length === 1 ? "needs" : "need"} your check.`] : []), ...(old.length ? [oldContactWords(old)] : [])].join(" "),
    body: old.length ? "Change it in the document first, so the PDF doesn't go out with it." : "Keep it or change it in the document first, so nothing goes out that you haven't checked.",
    confirmLabel: sources.length > 1 ? "Make the PDFs anyway" : "Make the PDF anyway",
    risk: "old",
    ...(open ? { instead: { label: `Open the ${first}`, act: () => open(first) } } : {}),
  });
}
