import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// #326: the Profile count includes Agy's sign-in, so the main process announces the sign-in and the app reads the
// count again, instead of the count depending on whatever else happened to reload it.
describe("setup readiness count", () => {
  const main = readFileSync("electron/main.ts", "utf8");
  it("the sign-in is noticed from Agy's output and announced", () => {
    const note = main.slice(main.indexOf("async function noteAgySignIn"), main.indexOf("async function agySignInState"));
    expect(note).toContain('webContents.send("setup:changed")');
    expect(main).toMatch(/terminal\.onData\([^\n]*noteAgySignIn\(terminal\.status\(\)\)/);
  });
  it("the app reads readiness again when told", () => {
    expect(readFileSync("electron/preload.ts", "utf8")).toContain('ipcRenderer.on("setup:changed"');
    expect(readFileSync("src/renderer/App.tsx", "utf8")).toMatch(/setup\.onChanged\(\(\) => void loadReadiness\(\)\)/);
  });
});
