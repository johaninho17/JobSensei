import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { jobCompany } from "../src/renderer/app-shared";

describe("a job with no company (#628)", () => {
  it("never shows its title as the company", () => {
    expect(jobCompany({ company: null, title: "Help Desk Analyst", name: "help-desk-analyst" })).toBe("Company not recorded");
    expect(jobCompany({ company: null, title: "Help Desk Analyst II (Remote)", name: "help-desk-analyst-ii-2" })).toBe("Company not recorded");
  });
  it("keeps a recorded company, and a folder that names one", () => {
    expect(jobCompany({ company: "Northwind", title: "Help Desk Analyst", name: "northwind-help-desk-analyst" })).toBe("Northwind");
    expect(jobCompany({ company: null, title: "Help Desk Analyst", name: "northwind-help-desk-analyst" })).toBe("Northwind Help Desk Analyst");
    expect(jobCompany({ company: null, title: null, name: "northwind" })).toBe("Northwind");
  });
  it("every page names the company through it", () => {
    for (const file of readdirSync("src/renderer").filter((name) => /\.tsx?$/.test(name))) {
      const lines = readFileSync(`src/renderer/${file}`, "utf8").split("\n").filter((line) => /\.company \?\? displayJobName/.test(line) && !line.includes("overview?.company"));
      // Agy's debrief request names the job by its folder when there is no company.
      expect(lines.length, file).toBe(file === "JobWorkspace.tsx" ? 1 : 0);
    }
  });
});
