// Whether this computer shows times in 12 or 24 hours (#798). Chromium only knows the language's habit, so the setting is
// read from the system: macOS "24-hour time", Windows "Short time", else the region.
import { execFileSync } from "node:child_process";
import type { Clock } from "../src/shared/dates";

/** The user's own choice first, then what their region does. */
export function clockFrom(setting: { force24?: boolean; force12?: boolean; /** Windows' short time pattern, such as "HH:mm" or "h:mm tt". */ shortTime?: string | null; region: string }): Clock | null {
  if (setting.force24) return "h23";
  if (setting.force12) return "h12";
  const pattern = setting.shortTime?.replace(/'[^']*'/g, "") ?? "";
  if (/H/.test(pattern)) return "h23";
  if (/h/.test(pattern)) return "h12";
  try { return new Intl.DateTimeFormat(setting.region || undefined, { hour: "numeric" }).resolvedOptions().hour12 ? "h12" : "h23"; } catch { return null; }
}

function windowsShortTime(): string | null {
  try { return /sShortTime\s+REG_SZ\s+(.+)/.exec(execFileSync("reg", ["query", "HKCU\\Control Panel\\International", "/v", "sShortTime"], { encoding: "utf8", timeout: 2000, windowsHide: true }))?.[1]?.trim() ?? null; } catch { return null; }
}

/** `system` is Electron's, handed over by main.ts. */
export function computerClock(system: { region: string; flag: (name: string) => boolean }): Clock | null {
  const mac = process.platform === "darwin";
  return clockFrom({
    force24: mac && system.flag("AppleICUForce24HourTime"),
    force12: mac && system.flag("AppleICUForce12HourTime"),
    shortTime: process.platform === "win32" ? windowsShortTime() : null,
    region: system.region,
  });
}
