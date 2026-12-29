import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { pageRow, placeOf, placesFor } from "../src/renderer/places";
import { PageRow, TopBar } from "../src/renderer/TopBar";
import { REQUEST_WORDS } from "../src/renderer/words";
import { setWritesForOthers } from "../src/shared/whose";

const solo = placesFor({ agyPage: true, candidates: false, interviews: true });
const recruiter = placesFor({ agyPage: false, candidates: true, interviews: false });
const kinds = (places: typeof solo) => places.flatMap((place) => place.pages.flatMap((page) => [page.kind, ...(page.also ? [page.also] : [])]));

// U229: the sidebar is gone. Everything it opened is in one table, so no page can be left without a door.
describe("where every page lives", () => {
  it("the regular app has four places; the Recruiter Edition has no interviews, and one more for the pages of no one candidate", () => {
    expect(solo.map((place) => place.label)).toEqual(["Jobs", "Interviews", "Your facts", "Settings"]);
    expect(recruiter.map((place) => place.label)).toEqual(["Candidates", "Jobs", "Your facts", "Settings"]);
    expect(recruiter[0]!.pages.map((page) => page.label)).toEqual(["Pipeline", "Postings", "Reports"]);
  });

  it("every page the app can draw has exactly one place", () => {
    const app = readFileSync("src/renderer/App.tsx", "utf8");
    const drawn = new Set([...app.matchAll(/currentLocation\.kind === "([\w-]+-home)"/g)].map((match) => match[1]!));
    drawn.add("jobs-home");
    const listed = [...new Set([...kinds(solo), ...kinds(recruiter)])];
    expect([...drawn].filter((kind) => !listed.includes(kind as never))).toEqual([]);
    expect(listed.filter((kind) => !drawn.has(kind))).toEqual([]);
    for (const places of [solo, recruiter]) expect(new Set(kinds(places)).size).toBe(kinds(places).length);
  });

  it("a job and an opened file belong to Jobs and show no row of pages; one page alone shows none either", () => {
    expect(placeOf("job", solo)).toBe("jobs");
    expect(pageRow("job", solo)).toEqual([]);
    expect(pageRow("jobs-home", recruiter)).toEqual([]);
    expect(pageRow("setup-home", solo)).toEqual([]);
  });
});

describe("the top bar", () => {
  const nothing = () => undefined;
  const bar = (props: Partial<Parameters<typeof TopBar>[0]> = {}) => renderToStaticMarkup(createElement(TopBar, { open: "jobs-home", onHome: nothing, onPlace: nothing, onSearch: nothing, onAddJob: nothing, update: null, onUpdate: nothing, agyOpen: false, agyReady: false, agyTitle: "Agy", onAgy: nothing, quick: [], ...props }));

  it("marks the open place, and offers search, adding a job, Agy and the quick menu in that order", () => {
    const html = bar();
    expect(html).toMatch(/aria-current="page"><svg[^>]*aria-hidden="true">.*?<\/svg><span>Jobs</);
    // Every place has its own icon beside its word (U236).
    expect(html.match(/<svg class="stage-mark"/g)).toHaveLength(4);
    const order = ["JobSensei", ">Jobs<", ">Interviews<", ">Your facts<", ">Settings<", "Find a job", "Add a job", "Agy</button>", "Quick settings"].map((text) => html.indexOf(text));
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(html).not.toContain("btn-primary");
  });

  it("names the record after the open candidate, with the switch beside it", () => {
    const html = bar({ open: "setup-home", recordName: "Alex Morgan", recordSwitch: createElement("i", null, "switch") });
    expect(html).toMatch(/<span>Alex Morgan<\/span><\/button><i>switch<\/i>/);
    expect(html).not.toContain("Your facts");
  });

  it("speaks of the applicant's facts as theirs to a recruiter", () => {
    setWritesForOthers(true);
    try { expect(bar()).toContain("Their facts"); } finally { setWritesForOthers(false); }
  });

  it("the job search is part of Jobs and practice part of Interviews, so neither shows a row of pages", () => {
    expect(placeOf("search-home", solo)).toBe("jobs");
    expect(placeOf("interviews-home", solo)).toBe("interviews");
    expect(pageRow("interviews-home", solo)).toEqual([]);
    expect(renderToStaticMarkup(createElement(PageRow, { open: "search-home", onPage: nothing }))).toBe("");
    expect(renderToStaticMarkup(createElement(PageRow, { open: "jobs-home", onPage: nothing }))).toBe("");
  });
});

describe("the words of the redesign", () => {
  it("say what the app knows, the files, never what the person is or has done", () => {
    for (const words of Object.values(REQUEST_WORDS)) expect(words).toMatch(/your files/);
  });
});
