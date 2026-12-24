// Once a job is applied, the check's findings are notes, never work left "before you send it" (U208). Fictional data.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { CheckIssues, validatedCopy } from "../src/renderer/JobWorkspace";
import type { ApplicationValidationReport } from "../src/shared/schemas";

describe("checks after applying", () => {
  const issues = [1, 2].map((n) => ({ severity: "warning", code: "COVER_LETTER", message: `Finding ${n}`, repairHint: "", artifact: "cover_letter.md" })) as unknown as ApplicationValidationReport["issues"];
  it("no longer says to check before sending", () => {
    expect(validatedCopy(issues)).toContain("2 to check before you send it");
    expect(validatedCopy(issues, true)).toBe("Checked. 2 notes from the last check.");
    const page = renderToStaticMarkup(createElement(CheckIssues, { issues, sent: true }));
    expect(page).toContain("2 notes");
    expect(page).not.toContain("to check");
  });
});
