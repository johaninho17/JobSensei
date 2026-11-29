import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { listJobFolders } from "../electron/job-folders";
import { areasFor } from "../src/shared/job-search";
import { focusLocation } from "../src/shared/posting-fields";

// #249: many offices show as the user's area plus "Multiple locations".
const MANY = "Albany, NY, USA / Austin, TX, USA / Denver, CO, USA / San Francisco, CA, USA / Seattle, WA, USA";

describe("focusLocation", () => {
  it("picks the office in the user's area", () => {
    expect(focusLocation(MANY, areasFor(["Denver, CO"]))).toBe("Denver, CO · Multiple locations");
    expect(focusLocation(MANY, areasFor(["San Francisco Bay Area"]))).toBe("San Francisco, CA · Multiple locations");
  });

  it("falls back to the first office when none is in the user's area", () => {
    expect(focusLocation(MANY, areasFor(["Miami, FL"]))).toBe("Albany, NY · Multiple locations");
    expect(focusLocation("Austin, TX; Boston, MA; Chicago, IL", [])).toBe("Austin, TX · Multiple locations");
  });

  it("leaves one or two places as they are", () => {
    expect(focusLocation("Austin, TX, USA", areasFor(["Denver"]))).toBe("Austin, TX");
    expect(focusLocation("Austin, TX / Remote", [])).toBe("Austin, TX / Remote");
    expect(focusLocation(null, [])).toBeNull();
  });
});

describe("where it shows", () => {
  it("the job list reads the user's Job Search places", async () => {
    const root = await mkdtemp(join(tmpdir(), "sensei-location-"));
    await mkdir(join(root, ".sensei", "job-search"), { recursive: true });
    await writeFile(join(root, ".sensei/job-search/settings.json"), JSON.stringify({ locations: ["Seattle, WA"] }));
    await mkdir(join(root, "jobs", "northwind-se", ".sensei"), { recursive: true });
    await writeFile(join(root, "jobs/northwind-se/.sensei/job.json"), JSON.stringify({ id: "northwind-se", company: "Northwind", title: "Solutions Engineer", location: MANY }));
    await writeFile(join(root, "jobs/northwind-se/original_jd.md"), `# Solutions Engineer\n\n**Company:** Northwind  \n**Location:** ${MANY}  \n\n## Requirements\n- Talk to customers\n`);
    const [job] = await listJobFolders(root);
    expect(job?.location).toBe("Seattle, WA · Multiple locations");
  });

  it("Job Search rows use the same rule", () => {
    expect(readFileSync("src/renderer/JobSearchView.tsx", "utf8")).toContain("focusLocation(item.location, areasFor(settings?.locations ?? []))");
  });
});
