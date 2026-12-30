import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { confirmQueue } from "../src/renderer/confirm";
import { hasUnsavedEdits, holdEdits, leaveEdits, whenSaved } from "../src/renderer/unsaved";

const read = (path: string) => readFileSync(path, "utf8");

describe("unsaved edits are never dropped in silence (#450)", () => {
  it("leaves at once when nothing is unsaved", async () => {
    let left = 0;
    whenSaved(() => { left += 1; });
    expect(left).toBe(1);
    expect(await leaveEdits()).toBe(true);
    expect(confirmQueue.size()).toBe(0);
  });

  it("asks while an editor holds unsaved text, and stays on Cancel", async () => {
    let text = "typed";
    const release = holdEdits(() => { text = "saved"; });
    let left = 0;
    whenSaved(() => { left += 1; });
    expect(left).toBe(0);
    confirmQueue.answer(false);
    expect(text).toBe("typed");
    const leaving = leaveEdits();
    confirmQueue.answer(true);
    expect(await leaving).toBe(true);
    expect(left).toBe(0);
    // The editor may still be on screen, so it holds the saved text again.
    expect(text).toBe("saved");
    // Discarded once: the same move is not asked about again on its way.
    expect(await leaveEdits()).toBe(true);
    expect(confirmQueue.size()).toBe(0);
    release();
    expect(hasUnsavedEdits()).toBe(false);
  });

  it("the editor and Settings report it themselves, so no page can forget to", () => {
    for (const file of readdirSync("src/renderer").filter((name) => name.endsWith(".tsx"))) expect(read(`src/renderer/${file}`), file).not.toContain("onDirtyChange");
    for (const file of ["Documents", "SettingsView"]) expect(read(`src/renderer/${file}.tsx`), file).toContain("useUnsavedEdits(dirty, ");
  });

  it("the job page asks before its view changes, not only before its tab does", () => {
    const page = read("src/renderer/JobWorkspace.tsx");
    // Every way to another view asks; only an outside request for the evaluation opens it itself.
    const calls = page.split("\n").filter((line) => /setAppView\((?!"evaluation")/.test(line));
    expect(calls.length).toBeGreaterThan(0);
    for (const line of calls) expect(line).toMatch(/whenSaved\(\(\) => \{.*setAppView\(/);
    // So do the two buttons that put another view in the document's place, and leaving the posting's editor.
    expect(page.match(/whenSaved\(\(\) => \{ set(?:Comparing|Finished)\((?:false|comparing)\); set(?:Comparing|Finished)\(!/g)).toHaveLength(2);
    expect(page).toContain("whenSaved(() => setEditing(false))}>Done</button>");
  });

  it("Setup's Fill in forms hold their text, and opening another form asks first", () => {
    const setup = read("src/renderer/SetupAndContext.tsx");
    expect(setup).toContain('<div className="setup-editor" onChange={() => setEdited(true)}>');
    expect(setup).toContain("useUnsavedEdits(edited, onClose)");
    expect(setup).toContain("whenSaved(() => setEditing(item.action))");
  });

  it("every way of moving in the app asks first, job tabs included", () => {
    const app = read("src/renderer/App.tsx");
    for (const name of ["selectFile", "closeDocument", "navigateHistory", "openJob", "showPage", "openSources", "openJobView"]) {
      const start = app.indexOf(`async function ${name}(`);
      expect(start, name).toBeGreaterThan(-1);
      expect(app.slice(start, app.indexOf("\n  }\n", start)), name).toContain("if (!(await leaveEdits())) return;");
    }
  });

  it("closing the window saves the box being typed in, and quitting waits for it (#687)", () => {
    expect(read("src/renderer/App.tsx")).toContain("useEffect(leaveBoxOnClose, []);");
    expect(read("src/renderer/InterviewView.tsx")).toContain("useCloseWarning(Boolean(text.trim()));");
    const main = read("electron/main.ts");
    expect(main).toContain("savesUnderWay.add(saving);");
    expect(main).toMatch(/will-quit", \(event\) => \{\s*if \(!savesUnderWay\.size\) return;\s*event\.preventDefault\(\);/);
  });
});
