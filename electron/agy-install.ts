// Gets Agy from Google when it isn't on this computer (#646). JobSensei never ships Agy: Google's terms don't let
// others distribute it. This runs Google's own installer, with the commands from https://antigravity.google/docs/cli,
// and only after the user pressed the button that says so.
import { spawn } from "node:child_process";
import { join } from "node:path";
import { resolveAgyExecutable } from "./terminal";

const LIMIT_MS = 20 * 60_000;

export function installCommand(platform: NodeJS.Platform = process.platform): { file: string; args: string[] } {
  if (platform === "win32") return {
    file: join(process.env.SystemRoot || "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe"),
    // Stop on the first error, and no progress bar: it slows this PowerShell's downloads many times over.
    args: ["-NoProfile", "-NonInteractive", "-Command", "$ErrorActionPreference='Stop'; $ProgressPreference='SilentlyContinue'; irm https://antigravity.google/cli/install.ps1 | iex"],
  };
  // pipefail: without it a download that failed would count as an installer that worked.
  return { file: "/bin/bash", args: ["-c", "set -o pipefail; curl -fsSL https://antigravity.google/cli/install.sh | bash"] };
}

export const INSTALL_PROBLEM = {
  offline: "JobSensei couldn't reach Google. Check your internet connection, then try again.",
  slow: "The download took too long and was stopped. Try again on a faster connection.",
  failed: "Google's installer stopped before Agy was ready. Try again, or follow Google's own steps.",
} as const;

/** What went wrong, in the user's words. curl's codes: 6 and 7 no connection, 28 timed out, 35 and 56 connection cut. */
export function installProblem(code: number | null, output: string): string {
  if ((code !== null && [6, 7, 28, 35, 56].includes(code)) || /could not resolve|couldn't connect|failed to connect|unable to connect|remote name could not be resolved|no such host|network is unreachable/i.test(output)) return INSTALL_PROBLEM.offline;
  return INSTALL_PROBLEM.failed;
}

let running: Promise<void> | null = null;
/** True while Google's installer runs, so a page opened again still shows it. */
export const agyInstalling = (): boolean => running !== null;

/** Runs Google's installer once, however often it is asked for. Rejects with a sentence for the user. */
export function installAgy(): Promise<void> {
  running ??= runInstaller().finally(() => { running = null; });
  return running;
}

async function runInstaller(): Promise<void> {
  if (resolveAgyExecutable()) return;
  const windows = process.platform === "win32";
  const { file, args } = installCommand();
  let output = "";
  let late = false;
  const code = await new Promise<number | null>((done) => {
    // Its own process group on macOS, so stopping it also stops the download it started.
    const child = spawn(file, args, { stdio: ["ignore", "pipe", "pipe"], windowsHide: true, detached: !windows });
    const keep = (data: Buffer) => { output = (output + data.toString()).slice(-4000); };
    child.stdout.on("data", keep);
    child.stderr.on("data", keep);
    const timer = setTimeout(() => {
      late = true;
      try { if (windows || !child.pid) child.kill(); else process.kill(-child.pid, "SIGTERM"); } catch { /* already gone */ }
    }, LIMIT_MS);
    child.on("error", (error) => { clearTimeout(timer); output += error.message; done(null); });
    child.on("close", (exit) => { clearTimeout(timer); done(exit); });
  });
  // Agy being there is the proof; the installer ignores some of its own failures.
  if (resolveAgyExecutable()) return;
  console.warn(`Agy was not installed (exit ${code}): ${output.trim().slice(-600)}`);
  throw new Error(late ? INSTALL_PROBLEM.slow : installProblem(code, output));
}
