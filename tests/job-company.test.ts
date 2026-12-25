import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { jobCompany, jobLabel } from "../src/shared/job-company";
import { companyOf } from "../src/shared/job-organize";

const job = (title: string | null, name: string, company: string | null = null) => ({ company, title, name });

describe("a job with no company (#628)", () => {
  it("says so whatever its title and folder: accents, a second copy, a title changed later", () => {
    for (const entry of [job("Help Desk Analyst", "help-desk-analyst"), job("Développeur Web", "developpeur-web"), job("Senior Data Analyst", "data-analyst-2")]) {
      expect(jobCompany(entry)).toBe("Company not recorded");
      expect(companyOf(entry)).toBe("Company not recorded");
    }
    expect(jobLabel(job("Help Desk Analyst", "help-desk-analyst-2"))).toBe("Help Desk Analyst");
  });
  it("keeps a recorded company, and a folder that is all there is", () => {
    expect(jobCompany(job("Help Desk Analyst", "x", "Northwind"))).toBe("Northwind");
    expect(jobLabel(job("Help Desk Analyst", "x", "Northwind"), " ")).toBe("Northwind Help Desk Analyst");
    expect(jobCompany(job(null, "northwind"))).toBe("Northwind");
  });
  it("nothing falls back to the folder name on its own", () => {
    for (const dir of ["src/renderer", "src/shared", "electron"]) for (const file of readdirSync(dir, { recursive: true, encoding: "utf8" }).filter((name) => /\.tsx?$/.test(name))) {
      const guesses = readFileSync(`${dir}/${file}`, "utf8").split("\n").filter((line) => /company(\?\.trim\(\))? (\?\?|\|\|) (displayJobName|\w+\.name\b)/.test(line) && !line.includes("overview?.company"));
      expect(guesses, `${dir}/${file}`).toEqual([]);
    }
  });
});
