// Privacy and terms, shown in the app from the same PRIVACY.md and TERMS.md that ship with it (one owner each).
// Edition-only lines are kept or dropped by featureText, so each build describes only what it does.
import privacyMarkdown from "../../PRIVACY.md?raw";
import termsMarkdown from "../../TERMS.md?raw";
import { featureText, featuresFor } from "../shared/edition";
import { markdownHtml } from "./markdown";
import { Dialog } from "./Dialog";

// The build replaces only `FEATURES.<name>`, never the bare object, so the whole list comes from the edition.
const features = () => featuresFor(EDITION.edition);
export const privacyText = () => featureText(features(), privacyMarkdown);
export const termsText = () => featureText(features(), termsMarkdown);

export function PrivacyAndTerms() {
  return <div className="privacy-page doc-article">
    <div dangerouslySetInnerHTML={{ __html: markdownHtml(privacyText(), [], { readable: true }) }} />
    <hr />
    <div dangerouslySetInnerHTML={{ __html: markdownHtml(termsText(), [], { readable: true }) }} />
  </div>;
}

/** The same page as a dialog, for screens shown before Settings exists (first run, the candidate list). */
export function PrivacyDialog({ onClose }: { onClose: () => void }) {
  return <Dialog label="Privacy and terms" size="l" className="privacy-dialog" onClose={onClose} actions={<button className="btn-primary" autoFocus onClick={onClose}>Close</button>}><PrivacyAndTerms /></Dialog>;
}
