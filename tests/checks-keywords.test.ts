// The Checks page shows what became of the posting's keywords without opening anything (#574). Fictional data.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { CheckIssues, KeywordNotes, validatedCopy } from "../src/renderer/JobChecks";
import { validationIssueSchema, type ValidationIssue } from "../src/shared/schemas";

const issue = (code: string, message: string, sentence?: string) => validationIssueSchema.parse({ code, artifact: "Alex_Resume.md", message, repairHint: "None.", severity: "warning", ...(sentence ? { explanation: { sentence } } : {}) });
const matched = (count: number) => Array.from({ length: count }, (_, index) => issue("RESUME_KEYWORD_REWORDED", "Agy matched these.", `Skill ${index + 1}: "Did the work."`));
const html = (issues: ValidationIssue[]) => renderToStaticMarkup(createElement(CheckIssues, { issues }));

describe("keywords on the Checks page", () => {
  it.each([1, 8])("%i matches stand in an open group, first, with the reason said once", (count) => {
    const page = html([issue("RESUME_SINGLE_INSTANCE", "One client."), ...matched(count)]);
    expect(page.split("Agy matched these skills to other words")).toHaveLength(2);
    expect(page.split("Did the work.").length - 1).toBeGreaterThanOrEqual(count);
    expect(page).toMatch(/<details[^>]*is-matched[^>]* open=""/);
    expect(page.match(/ open=""/g)).toHaveLength(1);
    expect(page.indexOf("Skills Agy matched in other words")).toBeLessThan(page.indexOf("tells about one time"));
  });

  it("the card never says ready to send without naming the matches", () => {
    expect(validatedCopy([])).toBe("Checked. The check found nothing to look at.");
    expect(validatedCopy(matched(1))).toBe("Checked. Before you send it, look at the 1 skill Agy matched in other words, below.");
    expect(validatedCopy(matched(8))).toContain("the 8 skills Agy matched");
  });

  it("keywords that were not counted have their own heading, and none shows nothing", () => {
    const page = renderToStaticMarkup(createElement(KeywordNotes, { notes: ["Asked for in the posting, but not counted as yours: Forklift license."] }));
    expect(page).toContain("The posting&#x27;s keywords");
    expect(page).toContain("not counted as yours: Forklift license.");
    expect(page).not.toContain("<details");
    expect(renderToStaticMarkup(createElement(KeywordNotes, { notes: [] }))).toBe("");
  });
});
