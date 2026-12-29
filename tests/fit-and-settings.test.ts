// The settings a draft was made with stand beside its fit score (#793), and the Pipeline draws the fit as the other lists do (#790).
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

const read = (name: string) => readFileSync(`src/renderer/${name}`, "utf8");

it("the fit card names the settings of a job with drafts, with a way to them", () => {
  const page = read("JobWorkspace.tsx");
  expect(page).toMatch(/\{job\.hasApplicationMaterials && <span[^\n]*Settings \{settingsScoreLabel\(score\)\} <button className="btn-link" onClick=\{openAgyBehavior\}>See the settings<\/button><\/span>\}/);
  // The request reaches Settings: the page that opens is the one with Agy's behavior.
  expect(read("app-shared.tsx")).toMatch(/openAgyBehavior[^}]*OPEN_SETTINGS_EVENT[^\n]*"behavior"/);
  expect(read("App.tsx")).toContain("OPEN_SETTINGS_EVENT");
});

it("the Pipeline shows the fit as its colored number, not as text", () => {
  const source = read("Pipeline.tsx");
  expect(source).toContain("<FitBadge rating={row.rating}");
  expect(source).not.toMatch(/`Fit /);
});
