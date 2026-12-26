// Reading career files is Agy's work. Signed out, a press used to do nothing anyone could see (#706): now it says to
// sign in first, with the way to do it.
import { agySignedIn, type Readiness } from "../shared/readiness";
import { Problem } from "./States";

type Sensei = { setup: { readiness: () => Promise<Readiness> }; analysis: { run: () => Promise<unknown> } };

export async function readCareerFiles(sensei: Sensei): Promise<"signed-out" | "started"> {
  if (!agySignedIn(await sensei.setup.readiness())) return "signed-out";
  await sensei.analysis.run();
  return "started";
}

export function SignInFirst({ onSignIn }: { onSignIn: () => void }) {
  return <Problem>Sign in to Agy first. <button className="btn-link" onClick={onSignIn}>Sign in to Agy</button></Problem>;
}
