// Reading career files is Agy's work. Signed out, a press used to do nothing anyone could see (#706): now it says to
// sign in first, with the way to do it.
import { agySignedIn, type Readiness } from "../shared/readiness";
import { Problem } from "./States";

type Sensei = { setup: { readiness: () => Promise<Readiness> }; analysis: { run: () => Promise<unknown> } };

/** Why Agy can't read them yet. Without Agy there is nothing to sign in to (#749). */
export type Waits = "signed-out" | "not-installed";

export async function readCareerFiles(sensei: Sensei): Promise<Waits | "started"> {
  const readiness = await sensei.setup.readiness();
  if (!agySignedIn(readiness)) return readiness.agyInstalled === false ? "not-installed" : "signed-out";
  await sensei.analysis.run();
  return "started";
}

/** Both buttons open the Agy panel, which offers Get Agy or signing in, whichever is next. */
export function SignInFirst({ state, onSignIn }: { state: Waits; onSignIn: () => void }) {
  if (state === "not-installed") return <Problem>Agy isn't on this computer yet. <button className="btn-link" onClick={onSignIn}>Get Agy from Google</button></Problem>;
  return <Problem>Sign in to Agy first. <button className="btn-link" onClick={onSignIn}>Sign in to Agy</button></Problem>;
}
