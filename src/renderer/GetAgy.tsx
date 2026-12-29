// The one place that gets Agy when it isn't on this computer (#646): first setup and the Agy panel both show it.
// JobSensei doesn't contain Agy, so the button runs Google's own installer (electron/agy-install.ts).
import { useState, type ReactNode } from "react";
import { messageOf } from "./app-shared";
import { Problem } from "./States";

const TERMS = "https://antigravity.google/terms";
const STEPS = "https://antigravity.google/docs/cli";
/** Said before the sign-in, in first setup and in the panel. PRIVACY.md says the same in full. */
export const AGY_PRIVACY = "Google may use what Agy reads, " + (FEATURES.candidates ? "your candidates' resumes" : "your resume") + " included, to improve its products. To turn that off after you sign in, open the Agy panel, choose Console, type /config and turn off Enable Telemetry.";

export function GetAgy({ installing, children }: { /** Google's installer already runs, also when this page was closed and opened again. */ installing: boolean; children?: ReactNode }) {
  const [asked, setAsked] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const busy = asked || installing;
  async function get() {
    setAsked(true);
    setProblem(null);
    try { await window.sensei.firstSetup.installAgy(); } catch (caught) { setProblem(messageOf(caught, "Agy couldn't be installed. Try again.")); } finally { setAsked(false); }
  }
  return <>
    <p>Agy is the AI that writes {FEATURES.coverLetters ? "your resumes and letters" : "the resumes"}. It's made by Google and isn't on this computer yet. JobSensei can get it from Google and install it for you, under <a className="btn-link" href={TERMS} target="_blank" rel="noreferrer">Google's terms</a>.</p>
    {busy && <p className="first-setup-wait" role="status">Getting Agy from Google. This can take a few minutes, and you can keep using JobSensei.</p>}
    {problem && !busy && <Problem>{problem} <a className="btn-link" href={STEPS} target="_blank" rel="noreferrer">See Google's own steps</a></Problem>}
    <div className="first-setup-actions"><button type="button" className="btn-primary" disabled={busy} onClick={() => void get()}>{busy ? "Getting Agy…" : problem ? "Try again" : "Get Agy from Google"}</button>{children}</div>
  </>;
}
