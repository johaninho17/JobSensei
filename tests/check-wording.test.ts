import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { CheckIssues, validatedCopy } from "../src/renderer/JobWorkspace";
import { BUILDER_WORDS, findingWords } from "../src/shared/check-wording";
import { validationIssueSchema } from "../src/shared/schemas";

const issue = (code: string, message: string, severity: "error" | "warning" = "warning") => validationIssueSchema.parse({ code, artifact: "cover_letter.md", message, repairHint: "Stop and leave the drafts pending review; do not patch identifiers.", severity });

// #581: findings read like internal rules, and the summary said ready while items were open.
describe("the application check in plain words", () => {
  it("rewrites the two reported sentences and says what to do for a warning", () => {
    const html = renderToStaticMarkup(createElement(CheckIssues, { issues: [
      issue("COVER_GROUNDING_INVALID", "The cover-letter JSON audit must connect prior work to a documented transition or current stage."),
      issue("RESUME_GROUNDING_INVALID", "A current responsibility requires explicitly ongoing evidence; a completed current-year activity is only recent."),
    ] }));
    expect(html).toContain("how your earlier work led to what you do now");
    expect(html).toContain("your career files show it only as past work");
    expect(html).toContain("Read the line.");
  });

  it("no code the check can give shows a builder's word", () => {
    const source = readFileSync("electron/application-validation.ts", "utf8");
    const codes = [...new Set(source.match(/"[A-Z]+(?:_[A-Z]+)+"/g)!.map((code) => code.slice(1, -1)))];
    expect(codes.length).toBeGreaterThan(30);
    for (const code of codes) for (const severity of ["error", "warning"] as const) {
      const words = findingWords(issue(code, "The JSON audit references a stale evidence snapshot.", severity));
      expect(`${words.what} ${words.todo}`, code).not.toMatch(BUILDER_WORDS);
      expect(words.todo.length, code).toBeGreaterThan(5);
    }
  });

  it("keeps a message that is already plain", () => {
    expect(findingWords(issue("RESUME_KEYWORDS_MISSING", "The posting asks for Excel.")).what).toBe("The posting asks for Excel.");
  });

  it("the summary never says ready while something is open, and gives the same count", () => {
    const open = [issue("COVER_LETTER_CONCISE", "Short."), issue("ATS_PDF_STALE", "Old.")];
    expect(validatedCopy([])).toBe("Checked and ready to send.");
    expect(validatedCopy(open)).toBe("Checked, with 2 to check before you send it.");
    expect(validatedCopy([...open, issue("RESUME_KEYWORD_REWORDED", "Matched.")])).toBe("Checked, with 3 to check before you send it, first the 1 skill Agy matched in other words.");
  });
});
