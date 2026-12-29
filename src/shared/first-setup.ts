// The rules of the first setup page (U210): which step is open, and when it leaves the rest of the app hidden.
import { filePrefixFrom } from "./file-prefix";

export type SetupStep = "resume" | "agy" | "job";

/** Only a step that is done counts as done: "Do this later" opens the next step and leaves Agy's step as it is. */
export function setupSteps(state: { hasProfile: boolean; resumeDone: boolean; reviewing: boolean; agyDone: boolean; agyLater: boolean }): { open: SetupStep; resumeDone: boolean } {
  const resumeDone = state.hasProfile && state.resumeDone && !state.reviewing;
  return { open: !resumeDone ? "resume" : !state.agyDone && !state.agyLater ? "agy" : "job", resumeDone };
}

/**
 * What the window shows while setup is needed. `firstRun`: no jobs yet, so the places and search, which lead nowhere,
 * are hidden. `page`: setup takes the page. Someone who has jobs (their resume went missing) keeps every page, and
 * finds setup in Your facts. `panel`: the right panel; during sign-in it is Agy's own screen, and it always shows when it has width.
 */
export function setupShell(state: { needsSetup: boolean; candidates: boolean; jobCount: number; signingIn: boolean; panelOpen: boolean; onProfile: boolean }): { firstRun: boolean; page: boolean; signIn: boolean; panel: boolean } {
  const setup = state.needsSetup && !state.candidates;
  const firstRun = setup && state.jobCount === 0;
  const signIn = setup && state.signingIn;
  return { firstRun, page: state.needsSetup && (state.jobCount === 0 || state.onProfile), signIn, panel: signIn || (!firstRun && state.panelOpen) };
}

/** The start of every file's name, made from the person's name; Settings can change it. */
export function artifactPrefixFrom(name: string): string {
  return filePrefixFrom(name) || "My";
}
