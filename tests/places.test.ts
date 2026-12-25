import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { pageRow, placeOf, placesFor } from "../src/renderer/places";
import { PageRow, TopBar } from "../src/renderer/TopBar";
import { REQUEST_WORDS } from "../src/renderer/words";

const solo = placesFor({ jobSearch: true, interviews: true, mockInterview: true, overview: true, agyPage: true, candidates: false });
const recruiter = placesFor({ jobSearch: false, interviews: false, mockInterview: false, overview: false, agyPage: false, candidates: true });
const kinds = (places: typeof solo) => places.flatMap((place) => place.pages.flatMap((page) => page.also ? [page.kind, page.also] : [page.kind]));

// U229: the sidebar is gone. Everything it opened is in one table, so no page can be left without a door.
describe("where every page lives", () => {
  it("the regular app has three places, the Recruiter Edition a fourth for the pages of no one candidate", () => {
    expect(solo.map((place) => place.label)).toEqual(["Jobs", "About you", "Settings"]);
    expect(recruiter.map((place) => place.label)).toEqual(["Candidates", "Jobs", "About you", "Settings"]);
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
    expect(pageRow("context-home", solo).map((page) => page.label)).toEqual(["Profile", "Get better", "Mock interview", "Numbers"]);
  });
});

describe("the top bar", () => {
  const nothing = () => undefined;
  const bar = (props: Partial<Parameters<typeof TopBar>[0]> = {}) => renderToStaticMarkup(createElement(TopBar, { open: "jobs-home", onHome: nothing, onPlace: nothing, onSearch: nothing, onAddJob: nothing, update: null, onUpdate: nothing, agyOpen: false, agyReady: false, agyTitle: "Agy", onAgy: nothing, quick: [], ...props }));

  it("marks the open place, and offers search, adding a job, Agy and the quick menu in that order", () => {
    const html = bar();
    expect(html).toMatch(/aria-current="page">Jobs</);
    const order = ["JobSensei", ">Jobs<", ">About you<", ">Settings<", "Find a job", "Add a job", "Agy</button>", "Quick settings"].map((text) => html.indexOf(text));
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(html).not.toContain("btn-primary");
  });

  it("names the record after the open candidate, with the switch beside it", () => {
    const html = bar({ open: "setup-home", recordName: "Alex Morgan", recordSwitch: createElement("i", null, "switch") });
    expect(html).toMatch(/aria-current="page">Alex Morgan<\/button><i>switch<\/i>/);
    expect(html).not.toContain("About you");
  });

  it("the row says how many matches are new beside Job Search", () => {
    const html = renderToStaticMarkup(createElement(PageRow, { open: "jobs-home", onPage: nothing, notes: { "search-home": { text: "3 new", title: "3 new matches" } } }));
    expect(html).toContain('aria-label="Pages in Jobs"');
    expect(html).toMatch(/Job Search<span title="3 new matches">3 new<\/span>/);
  });
});

describe("the words of the redesign", () => {
  it("say what the app knows, the files, never what the person is or has done", () => {
    for (const words of Object.values(REQUEST_WORDS)) expect(words).toMatch(/your files/);
  });
});
