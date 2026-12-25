// Asked once before a click makes a job's PDFs (#705): a resume or letter that still shows a phone, email or location the
// user has changed is about to be sent. The check decides which ones do (OLD_CONTACT_DETAILS,
// electron/application-validation.ts); with nothing to say, nothing is asked. Every button that makes a job's PDF comes
// through here.
import { oldContactWords } from "../shared/check-wording";
import { findingDocument, type NoteDocument } from "../shared/line-notes";
import { askConfirm } from "./confirm";

/** May the PDFs of these documents (`jobs/<id>/…md`) be made now? `open` shows a document that isn't on screen yet. */
export async function mayMakePdfs(sources: string[], open?: (document: NoteDocument) => void): Promise<boolean> {
  const jobId = sources[0]?.startsWith("jobs/") ? sources[0].split("/")[1] : undefined;
  if (!jobId) return true;
  const old = (await window.sensei.jobs.oldContactDetails(jobId)).filter((finding) => sources.includes(`jobs/${jobId}/${finding.artifact}`));
  if (!old.length) return true;
  const first = findingDocument(old[0]!) ?? "resume";
  return askConfirm({
    title: oldContactWords(old),
    body: "Change it in the document first, so the PDF doesn't go out with it.",
    confirmLabel: sources.length > 1 ? "Make the PDFs anyway" : "Make the PDF anyway",
    cautious: true,
    ...(open ? { instead: { label: `Open the ${first}`, act: () => open(first) } } : {}),
  });
}
