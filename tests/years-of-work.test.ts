import { describe, expect, it } from "vitest";
import { checkYearsOfWork, monthSpan, yearsAsked, yearsCeiling } from "../electron/years-of-work";
import type { EvidenceSnapshot } from "../src/shared/schemas";

// Fictional candidates only (#435).
let next = 0;
const row = (year: string, claim: string, project = "Work") => ({
  evidenceId: `context:test:${next += 1}`, year, project, claim, scope: "", sourcePath: "context/structured/test.md", sourceFamily: "test",
  sourceLocator: "test", confidence: "high", classification: "verified" as const, eligibility: "eligible" as const,
});
const snapshot = (rows: Array<ReturnType<typeof row>>, employers: Array<{ title: string; dateRange: string }> = []) => ({
  generatedAt: "2026-12-01T00:00:00Z",
  evidenceRows: rows,
  canonicalResume: { employers: employers.map((employer, index) => ({ name: `Employer ${index}`, ...employer })) },
}) as unknown as EvidenceSnapshot;

describe("years asked against years of matching work (#435)", () => {
  it("reads the years asked and a record's dates", () => {
    expect(yearsAsked("5+ years in sales engineering")).toBe(5);
    expect(yearsAsked("3-5 years of audit experience")).toBe(3);
    expect(yearsAsked("At least five years of nursing")).toBe(5);
    expect(yearsAsked("Must be 18 years old")).toBeNull();
    // Half years are read whole (#701).
    expect(yearsAsked("1.5+ years of dispatch work")).toBe(1.5);
    expect(yearsAsked("2.5 - 3.5 years in retail")).toBe(2.5);
    expect(yearsAsked("Requirements.5+ years in retail")).toBe(5);
    expect(yearsAsked("Experience with audits")).toBeNull();
    const now = new Date("2026-12-01T00:00:00Z");
    expect(monthSpan("Sep 2023 - Present", now)).toEqual([2023 * 12 + 8, 2026 * 12 + 11]);
    expect(monthSpan("2024", now)).toEqual([2024 * 12, 2024 * 12 + 11]);
    expect(monthSpan("ongoing", now)).toBeNull();
  });

  it("a software engineer of four years with one year of solutions work is a gap for 5+ years of presales", () => {
    // One resume role dated by the whole tenure; narrower records show when each kind of work happened.
    const check = checkYearsOfWork("5+ years running technical discovery, product demos, and sales cycles", snapshot([
      row("Jan 2021 - Present", "Ran technical discovery calls and product demos for prospects in the sales cycle"),
      row("2021-2022", "Built REST APIs and backend services in Python"),
      row("2023-2024", "Built REST APIs and backend services in Python"),
      row("2025-present", "Ran technical discovery calls and product demos for prospects in the sales cycle"),
    ], [{ title: "Solutions Engineer", dateRange: "Jan 2021 - Present" }]))!;
    expect(check.years).toBeGreaterThan(0.9);
    expect(check.years).toBeLessThan(2);
    expect(check.ceiling).toBe("gap");
    expect(check.note).toMatch(/^5\+ years asked; .* matching work in your records$/);
  });

  it("three years of audit work against five asked is adjacent; enough nursing years leave the rating alone", () => {
    const audit = checkYearsOfWork("5+ years of audit and financial reporting", snapshot([
      row("2022-2024", "Led quarterly audits and financial reporting for clients"),
      row("2020-2021", "Master's coursework in financial reporting and audit", "M.S. coursework"),
    ], [{ title: "Senior Auditor", dateRange: "Jan 2022 - Dec 2024" }]))!;
    expect(audit.years).toBeCloseTo(3, 1);
    expect(audit.ceiling).toBe("adjacent_transferable");
    const nurse = checkYearsOfWork("3+ years of ICU nursing and patient care", snapshot([
      row("2019-2020", "Cared for ICU patients as a registered nurse"),
      row("2021-2022", "Cared for ICU patients as a registered nurse"),
    ], [{ title: "Registered Nurse", dateRange: "Jan 2019 - Dec 2022" }]))!;
    expect(nurse.years).toBeCloseTo(4, 1);
    expect(nurse.ceiling).toBeNull();
  });

  it("work counts 65% and the title 35%; a month with no work records is judged by the title alone", () => {
    const otherTitle = checkYearsOfWork("2+ years of ICU nursing", snapshot([row("2023-2024", "Cared for ICU patients as a registered nurse")], [{ title: "Care Coordinator", dateRange: "Jan 2023 - Dec 2024" }]))!;
    expect(otherTitle.years).toBeCloseTo(1.3, 1);
    const titleOnly = checkYearsOfWork("2+ years of ICU nursing", snapshot([], [{ title: "ICU Nurse", dateRange: "Jan 2023 - Dec 2024" }]))!;
    expect(titleOnly.years).toBeCloseTo(2, 1);
    expect(titleOnly.ceiling).toBeNull();
  });

  it("a candidate's stated years count, and no title on record is not a mismatch", () => {
    const stated = checkYearsOfWork("3+ years of solutions analysis", snapshot([row("2025", "Three years of solutions analysis for enterprise customers")]))!;
    expect(stated.years).toBeCloseTo(3, 1);
    expect(stated.ceiling).toBeNull();
  });

  it("cut-offs follow the strictness setting", () => {
    expect(yearsCeiling(1)).toBeNull();
    expect(yearsCeiling(0.9)).toBe("strong_transferable");
    expect(yearsCeiling(0.5)).toBe("adjacent_transferable");
    expect(yearsCeiling(0.2)).toBe("gap");
    expect(yearsCeiling(0.32, "generous")).toBe("adjacent_transferable");
    expect(yearsCeiling(0.5, "strict")).toBe("gap");
    expect(yearsCeiling(0.5, "custom")).toBe("adjacent_transferable");
  });
});
