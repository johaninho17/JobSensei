import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { singleKeysOn } from "../src/renderer/single-keys";
import { firstAnswer } from "../src/renderer/confirm";
import { changedLines, inOrder, firstRequests, pairOf, requestGroups, type Request } from "../src/renderer/two-texts";
import { rowAfter } from "../src/renderer/grouped-list";
import { focusAfter, lineChoices, lineLabel, lineSource, newWords, sourceLine, sourceOf, type CardLine } from "../src/renderer/line-card";
import { resumeStep } from "../src/renderer/next-step";
import { appliedToday, notSentYet, statusLabel } from "../src/shared/tracker";
import { jobTrackerSchema } from "../src/shared/schemas";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { GroupedList } from "../src/renderer/GroupedList";
import { sectionHeadings } from "../src/renderer/JobDocument";
import { LineCard } from "../src/renderer/LineCard";
import { windowTitle } from "../src/renderer/places";
import { RequestList } from "../src/renderer/TwoTexts";
import { entryForEnter, type PaletteEntry } from "../src/renderer/SearchPalette";

const RENDERER = "src/renderer";
const files = (extension: string) => readdirSync(RENDERER).filter((name) => name.endsWith(extension)).map((name) => ({ name, text: readFileSync(`${RENDERER}/${name}`, "utf8") }));

// The rules of the redesign (U229), as checks instead of notes.
describe("the next step is said in words, not in a colour", () => {
  it("nothing uses brass", () => {
    const uses = files(".css").filter(({ name }) => name !== "tokens.css").flatMap(({ name, text }) => [...text.matchAll(/([^{}]*)\{([^{}]*var\(--brass[^{}]*)\}/g)].map((match) => `${name}: ${match[1]!.trim().split("\n").at(-1)}`));
    expect(uses).toEqual([]);
    expect(files(".tsx").filter(({ text }) => text.includes("--brass")).map(({ name }) => name)).toEqual([]);
  });
});

describe("no shortcut of one letter unless the person turned them on", () => {
  it("they start off, and every listener that takes one asks first", () => {
    expect(singleKeysOn()).toBe(false);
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
  it("never keeps a line that isn't proven: after every step the focus rests on text", () => {
    for (const step of ["open", "keep", "back", "takeOut", "saved", "cancelled"] as const) expect(focusAfter(step)).toBe("text");
    expect(focusAfter("reword")).toBe("box");
    // The card gives the focus only through that rule, and in the box Enter saves nothing.
    const card = readFileSync(`${RENDERER}/LineCard.tsx`, "utf8");
    expect(card).not.toMatch(/autoFocus|onKeyDown|<form|btn-primary/);
    expect(card.match(/focus\(/g)).toHaveLength(1);
    expect(card).toContain('(focusAfter(step) === "box" ? box : why).current?.focus(');
  });
  it("never makes the PDFs of a resume with such a line: the safe answer has the focus (pdf-question.test.ts)", () => {
    expect(firstAnswer({ risk: "old" })).toBe("cancel");
    expect(firstAnswer({ risk: "old", instead: { label: "Open the resume", act: () => undefined } })).toBe("instead");
  });
});

describe("a line says only what belongs to its words", () => {
  it("the source goes when the old line is put back or the words change", () => {
    const source = { says: "Webhook retries, 2023.", of: "Cut missed updates by 35%." };
    expect(sourceOf(line({ source }))).toBe("Webhook retries, 2023.");
    expect(sourceOf(line({ source, text: "Kept updates moving.", kind: "same" }))).toBeNull();
    expect(sourceOf(line({ source, text: "Cut missed updates." }))).toBeNull();
    expect(sourceOf(line())).toBeNull();
  });
  it("offers Keep only on a line to check, the old line only when there is one", () => {
    expect(lineChoices(line())).toEqual(["keep", "back", "reword"]);
    expect(lineChoices(line({ kind: "new", before: null, check: null }))).toEqual(["takeOut", "reword"]);
    expect(lineChoices(line({ before: null, check: null }))).toEqual(["reword"]);
    // Agy's words on a request: the line waits, and what goes back is the line from before that request.
    expect(lineChoices(line({ beforeAgy: "Cut updates.", check: null }))).toEqual(["keep", "undoAgy", "reword"]);
    expect(lineLabel(line({ beforeAgy: "Cut updates." }))).toBe("Agy changed this line. Check it");
    expect([lineLabel(line()), lineLabel(line({ check: null })), lineLabel(line({ check: null, kind: "same" }))]).toEqual(["Check this line", "Changed", null]);
  });
  it("offers Agy's words for as long as they are known (#792)", () => {
    expect(lineChoices(line({ kind: "same", check: null, agysLine: "Cut missed updates by 35%." }))).toEqual(["useAgy", "reword"]);
  });
  it("underlines the words the line before had not, and none when most are new (#792)", () => {
    const now = "Cut missed updates by 35% for two teams.";
    expect(newWords(now, "Cut missed updates for teams.").map(([from, to]) => now.slice(from, to))).toEqual(["by 35%", "two"]);
    expect(newWords(now, "Kept phones charged.")).toEqual([]);
    expect(newWords(now, null)).toEqual([]);
    const card = renderToStaticMarkup(createElement(LineCard, { line: line({ text: now, bold: "Cut missed updates by", before: "Cut missed updates for teams.", asks: ["Webhooks", "Uptime"] }), on: true, draftKey: "t", onPick: () => undefined, onChoose: async () => undefined }));
    expect(card).toContain("<strong>Cut missed updates <ins>by</ins></strong><ins> 35%</ins> for <ins>two</ins> teams.");
    // A button is read as plain text, so the new words are said once more; one label has all its requests.
    expect(card).toContain("<dt>New words</dt><dd>by 35%; two</dd>");
    expect(card).toContain("<dt>They ask</dt><dd>Webhooks</dd><dd>Uptime</dd>");
    expect(card).not.toContain("<dt></dt>");
  });
  it("names who wrote a line only when the app knows, and a line to check first (U233)", () => {
    const by = (over: Partial<CardLine>) => { const shown = line({ check: null, ...over }); return [lineLabel(shown), lineSource(shown)]; };
    expect(by({ by: "agy" })).toEqual(["Agy changed this", "agy"]);
    expect(by({ by: "agy", kind: "new" })).toEqual(["Agy added this", "agy"]);
    expect(by({ by: "you" })).toEqual(["You changed this", "you"]);
    // A line Agy had added and the person reworded.
    expect(by({ by: "you", kind: "new" })).toEqual(["You changed this", "you"]);
    expect(by({ by: null })).toEqual(["Changed", null]);
    expect(by({ by: "agy", kind: "same" })).toEqual([null, null]);
    expect(by({ by: "agy", check: "No file shows this number." })).toEqual(["Check this line", "check"]);
    // The label and the icon stand beside the color.
    expect(readFileSync("src/renderer/LineCard.tsx", "utf8")).toMatch(/<em>\{lineSource\(line\) && <SourceMark/);
  });
  it("says over the document which words are whose", () => {
    const [agys, own] = [line({ by: "agy", check: null }), line({ kind: "same", check: null })];
    expect(sourceLine([agys, own], { compared: true, name: "resume" })?.source).toBe("you");
    expect(sourceLine([line({ by: "agy", kind: "same", check: null })], { compared: false, name: "letter" })).toEqual({ source: "agy", says: "Agy wrote this letter from your files." });
    expect(sourceLine([own], { compared: true, name: "resume" })).toBeNull();
  });
});

describe("a headline never claims more than the evidence", () => {
  const drafted = { tracker: null, hasApplicationMaterials: true, interviewRoundLabel: null };
  it("a line to check comes before the PDFs, and unopened lines are named, not called checked", () => {
    expect(resumeStep({ toCheck: 1, notOpened: 4, pdfs: false, job: drafted })).toMatchObject({ kind: "check", sentence: "1 line needs your check" });
    const pdfs = resumeStep({ toCheck: 0, notOpened: 4, pdfs: false, job: drafted })!;
    expect(pdfs.detail).toBe("You haven't opened 4 changed lines.");
    expect(resumeStep({ toCheck: 0, notOpened: 0, pdfs: true, job: drafted })).toBeNull();
    const source = readFileSync(`${RENDERER}/next-step.ts`, "utf8");
    for (const words of [...source.matchAll(/(?:sentence|detail): (?:`|")([^`"]*)/g)].map((match) => match[1]!)) expect(words).not.toMatch(/\b(?:ready|proven|perfect|all|every|checked)\b/i);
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
    expect(resumeStep({ toCheck: 0, notOpened: 0, pdfs: true, job: marked, now })).toMatchObject({ sentence: "Marked as applied today", action: "I didn't send it" });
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

describe("two texts", () => {
  const requests: Request[] = [
    { id: "r1", text: "Go", state: "met", lines: ["l1", "l2"] }, { id: "r2", text: "Kubernetes", state: "missing", lines: [] },
    { id: "r3", text: "Retries", state: "close", lines: ["l2"] }, { id: "r4", text: "Spanish", state: "unused", lines: [] },
  ];
  it("each side marks the other", () => {
    expect(pairOf({ side: "request", id: "r1" }, requests)).toEqual({ requests: ["r1"], lines: ["l1", "l2"] });
    expect(pairOf({ side: "line", id: "l2" }, requests)).toEqual({ requests: ["r1", "r3"], lines: ["l2"] });
    expect(pairOf(null, requests)).toEqual({ requests: [], lines: [] });
  });
  it("what needs a look comes first", () => expect(inOrder(requests).map((request) => request.id)).toEqual(["r2", "r4", "r1", "r3"]));
  it("marks the lines changed from outside, never the person's own", () => {
    const before = [{ text: "A" }, { text: "B" }];
    expect(changedLines(before, [{ id: "1", text: "A" }, { id: "2", text: "C" }, { id: "3", text: "D" }], new Set(["D"]))).toEqual(["2"]);
    expect(changedLines(before, [{ id: "1", text: "B" }, { id: "2", text: "A" }])).toEqual([]);
  });
});

describe("the list keeps the person's place", () => {
  it("a row that leaves gives its place to the one after it", () => {
    expect(rowAfter(["a", "b", "c"], ["a", "b", "c"], "b")).toBe("b");
    expect(rowAfter(["a", "b", "c"], ["a", "c", "b"].slice(0, 2), "b")).toBe("c");
    expect(rowAfter(["a", "b", "c"], ["a"], "c")).toBe("a");
    expect(rowAfter(["a"], [], "a")).toBeNull();
  });
});

describe("the words for what the files show", () => {
  it("stand in words.ts and nowhere else", () => {
    for (const phrase of ["in your files, not on this resume", "Not in your files", "Close to something in your files", "Nothing needs you right now"]) {
      expect([...files(".tsx"), ...files(".ts")].filter(({ text }) => text.includes(phrase)).map(({ name }) => name)).toEqual(phrase.startsWith("in") ? [] : ["words.ts"]);
    }
  });
});

describe("the first screen promises no more than PRIVACY.md", () => {
  it("doesn't say that only one thing leaves the computer: PRIVACY.md lists several", () => {
    const lead = readFileSync(`${RENDERER}/FirstSetup.tsx`, "utf8").match(/className="first-setup-lead">([^<]*)/)![1]!;
    expect(lead).toContain("goes to Google");
    expect(lead).not.toMatch(/\b(?:only|never|nothing|always)\b|files stay/i);
  });
});

describe("one next step per screen", () => {
  it("no page draws two", () => {
    for (const { name, text } of files(".tsx")) if (name !== "NextStep.tsx") expect((text.match(/<NextStep\b/g) ?? []).length, name).toBeLessThan(2);
  });
});

describe("what the job needs stands apart from what the person would do (#789)", () => {
  const ask = (id: string, kind: Request["kind"], state: Request["state"] = null): Request => ({ id, text: id, kind, state, lines: [] });
  it("each kind has its heading, and the ones that need a look come first in their own group", () => {
    const groups = requestGroups([ask("SQL", "required"), ask("Go", "required", "missing"), ask("Fix outages", "responsibility"), ask("Write guides", "responsibility", "unused")]);
    expect(groups.map((group) => [group.title, group.requests.map((request) => request.id)])).toEqual([["Requirements", ["Go", "SQL"]], ["Duties", ["Write guides", "Fix outages"]]]);
  });
  it("the few that need a look stand open, the rest is behind one button, and a chosen one is never hidden", () => {
    const requests = [ask("r1", "required", "met"), ask("r2", "required", "met"), ask("r3", "required", "missing"), ask("r4", "required", "met"), ask("r5", "required", "met"), ask("d1", "responsibility", "close"), ask("d2", "responsibility", "met"), ask("d3", "responsibility", "unused")];
    expect([...firstRequests(requests)]).toEqual(["r3", "d3", "d1", "r1", "r2"]);
    const draw = (picked: string | null, few = requests) => renderToStaticMarkup(createElement(RequestList, { requests: few, picked: picked ? { side: "request", id: picked } : null, lineWords: () => undefined, onPick: () => undefined }));
    expect(draw(null).match(/<li/g)).toHaveLength(5);
    expect(draw(null)).toContain("Show all 8");
    expect(draw("d2").match(/<li/g)).toHaveLength(6);
    expect(draw("d2")).toContain("Show all 8");
    expect(draw(null, requests.slice(0, 6)).match(/<li/g)).toHaveLength(6);
    expect(draw(null, requests.slice(0, 6))).not.toContain("Show all");
  });
  it("one kind, or none known, is one list without a heading", () => {
    for (const kind of ["required", "responsibility", null, undefined] as const) expect(requestGroups([ask("a", kind), ask("b", kind)]).map((group) => group.title)).toEqual([null]);
  });
});

describe("what a screen reader hears (#792)", () => {
  it("a date in a row says what it is the day of; the eye has the heading", () => {
    const rows = renderToStaticMarkup(createElement(GroupedList, { label: "Jobs", storeKey: "t", groups: [{ id: "g", title: "Applied", rows: [{ id: "1", title: "Analyst", state: "Dec 22", said: "Applied" }, { id: "2", title: "Clerk", state: "", said: "Applied" }] }] }));
    expect(rows.match(/<span class="sr-only">Applied <\/span>Dec 22/g)).toHaveLength(1);
    expect(rows.match(/sr-only/g)).toHaveLength(1);
  });
  it("the window is named by its page first, and an own page's name isn't said twice", () => {
    expect(windowTitle("Analyst, Saltbeck", null, "JobSensei")).toBe("Analyst, Saltbeck · JobSensei");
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

describe("what can't be chosen isn't a button", () => {
  it("a request without a line, and a row that opens nothing, are text", () => {
    const list = renderToStaticMarkup(createElement(RequestList, { requests: [{ id: "a", text: "Kubernetes", state: "missing", lines: [] }, { id: "b", text: "Go", state: "met", lines: ["l1"] }], picked: null, lineWords: () => undefined, onPick: () => undefined }));
    expect(list.match(/<button/g)).toHaveLength(1);
    expect(list).toMatch(/<div>Kubernetes/);
    // Only the met one has the check mark, and words for a screen reader (#789).
    expect(list.match(/request-met/g)).toHaveLength(1);
    expect(list).toMatch(/Go<span class="request-met"[^>]*>.*Your resume or letter answers this/);
    const rows = renderToStaticMarkup(createElement(GroupedList, { label: "Jobs", storeKey: "t", groups: [{ id: "g", title: "New", rows: [{ id: "1", title: "Analyst", place: "Saltbeck", state: "Saved" }] }] }));
    expect(rows).not.toContain("<button");
  });
});
