import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { singleKeysOn } from "../src/renderer/single-keys";
import { firstAnswer } from "../src/renderer/confirm";
import { sectionHeadings } from "../src/renderer/Documents";
import { lineChoices } from "../src/renderer/line-card";
import { entryForEnter, type PaletteEntry } from "../src/renderer/SearchPalette";
import { pageName, windowTitle } from "../src/renderer/window-title";
import { appliedToday, notSentYet, statusLabel } from "../src/shared/tracker";
import { jobTrackerSchema } from "../src/shared/schemas";

const RENDERER = "src/renderer";
const files = (extension: string) => readdirSync(RENDERER).filter((name) => name.endsWith(extension)).map((name) => ({ name, text: readFileSync(`${RENDERER}/${name}`, "utf8") }));

// The behavior fixes of 0.9 to 0.11 that stay with the restored interface (#811), as checks instead of notes.

describe("keys of one letter can be turned off", () => {
  it("every listener that takes one asks first", () => {
    expect(singleKeysOn()).toBe(true);
    expect(readFileSync(`${RENDERER}/App.tsx`, "utf8")).toContain("setSingleKeys(event.target.checked)");
    const lone = /(?:event|e)\.key(?:\.toLowerCase\(\))? === "[a-z0-9/?[\]]"/;
    const open: string[] = [];
    for (const { name, text } of files(".tsx")) {
      // Within one handler, a line `if (!singleKeysOn() …) return;` guards every line after it.
      let guarded = false;
      for (const line of text.split("\n")) {
        if (/=> \{\s*$/.test(line) && /[Kk]ey/.test(line)) guarded = false;
        if (/if \(!singleKeysOn\(\).*return;/.test(line)) guarded = true;
        if (lone.test(line) && !guarded && !/singleKeysOn\(\)|\bmod &&|metaKey|ctrlKey/.test(line)) open.push(`${name}: ${line.trim().slice(0, 90)}`);
      }
    }
    expect(open).toEqual([]);
  });
});

describe("Enter in the search opens what is marked", () => {
  const job = (company: string, title = "Analyst"): PaletteEntry => ({ type: "result", result: { id: `${company}-${title}`, kind: "job", title: company, subtitle: title, company, relativePath: null, jobId: company, excerpt: null, score: 1 } }) as PaletteEntry;
  it("an exact company or title opens, in any case", () => {
    expect(entryForEnter("northwind ", [job("Harbor"), job("Northwind")], -1)).toBe(1);
    expect(entryForEnter("Data lead", [job("Harbor", "Data lead")], -1)).toBe(0);
  });
  it("with several matches the first one is marked and opens (#718); before typing, nothing", () => {
    expect(entryForEnter("north", [job("Northwind"), job("Northgate")], -1)).toBe(0);
    expect(entryForEnter("Northwind", [job("Northwind"), job("Northwind", "Lead")], -1)).toBe(0);
    const unfiled = { type: "result", result: { id: "f", kind: "career", title: "north.md", relativePath: null } } as PaletteEntry;
    expect(entryForEnter("north", [unfiled, job("Northwind")], -1)).toBe(1);
    expect(entryForEnter("", [job("Northwind")], -1)).toBe(-1);
  });
  it("what the arrow keys moved to opens", () => expect(entryForEnter("north", [job("Northwind"), job("Northgate")], 1)).toBe(1));
});

const line = (over: Partial<CardLine> = {}): CardLine => ({ id: "l1", text: "Cut missed updates by 35%.", kind: "changed", before: "Kept updates moving.", check: "Your files don't show the 35%.", ...over });

describe("pressing Enter again and again", () => {
  it("never makes the PDFs of a resume with such a line: the safe answer has the focus (pdf-question.test.ts)", () => {
    expect(firstAnswer({ risk: "old" })).toBe("cancel");
    expect(firstAnswer({ risk: "old", instead: { label: "Open the resume", act: () => undefined } })).toBe("instead");
  });
});

describe("a line offers only what can be done with it", () => {
  it("offers Keep only on a line to check, the old line only when there is one", () => {
    expect(lineChoices(line())).toEqual(["keep", "back", "reword"]);
    expect(lineChoices(line({ kind: "new", before: null, check: null }))).toEqual(["takeOut", "reword"]);
    expect(lineChoices(line({ before: null, check: null }))).toEqual(["reword"]);
    // Agy's words on a request: the line waits, and what goes back is the line from before that request.
    expect(lineChoices(line({ beforeAgy: "Cut updates.", check: null }))).toEqual(["keep", "undoAgy", "reword"]);
  });
  it("offers Agy's words for as long as they are known (#792)", () => {
    expect(lineChoices(line({ kind: "same", check: null, agysLine: "Cut missed updates by 35%." }))).toEqual(["useAgy", "reword"]);
  });
});

describe("marked as applied today", () => {
  const now = new Date(2026, 11, 25, 15);
  const at = (day: number, hour: number) => new Date(2026, 11, day, hour).toISOString();
  const job = (history: Array<{ at: string; status: string }>, over: object = {}) => ({ tracker: jobTrackerSchema.parse({ status: history.at(-1)?.status ?? "saved", appliedAt: "2026-12-25", history, ...over }), hasApplicationMaterials: true, interviewRoundLabel: null });

  it("comes from what is saved, so it is there after the app was closed, until the day is over", () => {
    const marked = job([{ at: at(25, 9), status: "applied" }]);
    expect(appliedToday(marked, now)).toBe(true);
    expect(appliedToday(marked, new Date(2026, 11, 26, 0, 1))).toBe(false);
  });
  it("taking it back makes a drafted job Drafted again, not Saved, and a date the user set stays", () => {
    const marked = job([{ at: at(25, 9), status: "applied" }]);
    const update = notSentYet(marked, now)!;
    expect(update).toEqual({ undo: true, status: "saved", appliedAt: null });
    expect(statusLabel({ ...marked, tracker: { ...marked.tracker, status: update.status!, appliedAt: null } })).toBe("Drafted");
    expect(notSentYet(job([{ at: at(25, 9), status: "applied" }], { appliedAt: "2026-12-20" }), now)).toEqual({ undo: true, status: "saved" });
  });
  it("is not offered for a job that came back from a later status, or moved on", () => {
    expect(appliedToday(job([{ at: at(20, 9), status: "rejected" }, { at: at(25, 9), status: "applied" }]), now)).toBe(false);
    expect(appliedToday(job([{ at: at(25, 9), status: "applied" }, { at: at(25, 10), status: "interviewing" }]), now)).toBe(false);
  });
});

describe("the first screen promises no more than PRIVACY.md", () => {
  it("doesn't say that only one thing leaves the computer: PRIVACY.md lists several", () => {
    const lead = readFileSync(`${RENDERER}/FirstSetup.tsx`, "utf8").match(/className="first-setup-lead">([^<]*)/)![1]!;
    expect(lead).toContain("goes to Google");
    expect(lead).not.toMatch(/\b(?:only|never|nothing|always)\b|files stay/i);
  });
});

describe("what a screen reader hears (#792)", () => {
  it("the window is named by its page first, and an own page's name isn't said twice", () => {
    expect(windowTitle("Analyst, Saltbeck", null, "JobSensei")).toBe("Analyst, Saltbeck · JobSensei");
    expect(windowTitle(pageName("jobs-home"), "Noor Example", "JobSensei")).toBe("Jobs · Noor Example · JobSensei");
    expect(windowTitle(null, "Noor Example", "JobSensei: Recruiter Edition")).toBe("Noor Example · JobSensei: Recruiter Edition");
  });
  it("a section's title is a heading; the name at the top, an employer and a sentence are not", () => {
    const html = ["<strong>ALEX MORGAN</strong>", "<strong>SKILLS &amp; Languages</strong>", "<strong>Saltbeck</strong> - Analyst", "<strong>Projects</strong>"].map((words) => `<p>${words}</p>`).join("\n");
    expect(sectionHeadings(html, true).match(/<p role="heading" aria-level="2"><strong>[^<]*/g)?.map((found) => found.split("<strong>")[1])).toEqual(["SKILLS &amp; Languages", "Projects"]);
  });
  it("a message waits while the pointer or the focus is on it", () => {
    expect(readFileSync(`${RENDERER}/App.tsx`, "utf8")).toMatch(/const waits = toast\.keep \|\| pointed \|\| focused;\s*useEffect\(\(\) => \{\s*if \(waits\) return;/);
  });
});
