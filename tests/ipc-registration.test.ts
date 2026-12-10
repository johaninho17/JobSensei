import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/** Open brackets left in some code, ignoring text inside quotes and line comments. */
function openBrackets(code: string): number {
  let depth = 0;
  let quote: string | null = null;
  for (let index = 0; index < code.length; index += 1) {
    const char = code[index]!;
    if (quote) { if (char === "\\") index += 1; else if (char === quote) quote = null; continue; }
    if (char === "/" && code[index + 1] === "/") { const next = code.indexOf("\n", index); if (next < 0) break; index = next; continue; }
    if (char === "\"" || char === "'" || char === "`") quote = char;
    else if (char === "(" || char === "{" || char === "[") depth += 1;
    else if (char === ")" || char === "}" || char === "]") depth -= 1;
  }
  return depth;
}

/**
 * Channels of `ipcMain.handle(...)` calls that are not at the top level: indented, or inside a statement that began at
 * column 0 above and is still open (its brackets don't balance before the handler).
 */
export function nestedHandlers(source: string): string[] {
  const lines = source.split("\n");
  const nested: string[] = [];
  lines.forEach((line, index) => {
    const at = line.indexOf("ipcMain.handle(");
    if (at < 0) return;
    const channel = /ipcMain\.handle\(("[^"]*"|'[^']*'|`[^`]*`)/.exec(line)?.[1] ?? "?";
    if (at > 0) { nested.push(channel); return; }
    let first = index - 1;
    while (first >= 0 && !/^[A-Za-z_$]/.test(lines[first]!)) first -= 1;
    if (first >= 0 && openBrackets(lines.slice(first, index).join("\n")) > 0) nested.push(channel);
  });
  return nested;
}

// An IPC handler registered inside another handler throws "Attempted to register a second handler" on the second
// call (#448: the quota handler sat inside terminal:use-task, at column 0 but after the use-task body's lines).
describe("IPC handlers in electron/main.ts", () => {
  const source = readFileSync("electron/main.ts", "utf8");

  it("are all registered at the top level", () => {
    expect(nestedHandlers(source)).toEqual([]);
    const inside = ['ipcMain.handle("a", async () => {', "  const x = 1;", "", "// b", 'ipcMain.handle("b", async () => 1);', "  return x;", "});"].join("\n");
    expect(nestedHandlers(inside)).toEqual(['"b"']);
  });

  it("register each channel once", () => {
    const channels = [...source.matchAll(/ipcMain\.handle\("([^"]+)"/g)].map((match) => match[1]);
    expect(channels.filter((channel, index) => channels.indexOf(channel) !== index)).toEqual([]);
  });
});
