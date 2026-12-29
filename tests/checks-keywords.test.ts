// The Checks page shows what became of the posting's keywords without opening anything (#574). Fictional data.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { KeywordNotes } from "../src/renderer/JobWorkspace";

describe("keywords on the Checks page", () => {
  it("keywords that were not counted have their own heading, and none shows nothing", () => {
    const page = renderToStaticMarkup(createElement(KeywordNotes, { notes: ["Asked for in the posting, but not counted as yours: Forklift license."] }));
    expect(page).toContain("The posting&#x27;s keywords");
    expect(page).toContain("not counted as yours: Forklift license.");
    expect(page).not.toContain("<details");
    expect(renderToStaticMarkup(createElement(KeywordNotes, { notes: [] }))).toBe("");
  });
});
