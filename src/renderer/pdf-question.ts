// Asked once before a click makes a job's PDFs: the check found something to fix (#718), or a resume or letter still shows
// a phone, email or location the user has changed (#705). The check decides both (electron/application-validation.ts);
// with nothing to say, nothing is asked. Every button that makes a job's PDF comes through here.
import { findingWords, oldContactWords } from "../shared/check-wording";
import { findingDocument, type NoteDocument } from "../shared/line-notes";
import { askConfirm } from "./confirm";

const SHOWN = 3;

/**
 * May the PDFs of these documents (`jobs/<id>/…md`) be made now? The buttons that make the whole job's PDFs pass `open`,
 * which shows a document that isn't on screen yet: they name everything left to fix, one document's button only its own.
 */
export async function mayMakePdfs(sources: string[], open?: (document: NoteDocument) => void): Promise<boolean> {
  const jobId = sources[0]?.startsWith("jobs/") ? sources[0].split("/")[1] : undefined;
  if (!jobId) return true;
  const [contacts, report] = await Promise.all([window.sensei.jobs.oldContactDetails(jobId), window.sensei.jobs.validateApplication(jobId)]);
  const documents = sources.map((source): NoteDocument => /cover_letter\.md$/i.test(source) ? "letter" : "resume");
  const old = contacts.filter((finding) => sources.includes(`jobs/${jobId}/${finding.artifact}`));
  // Once the application is sent, nothing is left to fix.
  const errors = report.sent ? [] : report.issues.filter((issue) => issue.severity === "error" && (open || documents.some((document) => document === findingDocument(issue))));
  if (!old.length && !errors.length) return true;
  const toFix = [...new Set(errors.map((issue) => findingWords(issue).what))];
  const said = [...toFix.slice(0, SHOWN), ...(toFix.length > SHOWN ? [`${toFix.length - SHOWN} more in Checks and fit.`] : []), ...(old.length ? [oldContactWords(old)] : [])];
  // A missing document has nothing to open.
  const first = [...errors, ...old].filter((issue) => !/_MISSING$/.test(issue.code)).map(findingDocument).find((document) => document && documents.includes(document));
  return askConfirm({
    ...(errors.length
      ? { title: "Fix this before you send it", body: said.join(" ") }
      : { title: oldContactWords(old), body: "Change it in the document first, so the PDF doesn't go out with it." }),
    confirmLabel: sources.length > 1 ? "Make the PDFs anyway" : "Make the PDF anyway",
    cautious: true,
    ...(open && first ? { instead: { label: `Open the ${first}`, act: () => open(first) } } : {}),
  });
}
