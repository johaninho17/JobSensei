import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { EvaluationPanel } from "../src/renderer/JobChecks";
import { jobSettingsScore, settingsScoreLabel } from "../src/shared/agy-behavior";
import type { EvaluationView } from "../src/shared/evaluation";

const view = { score: 4.1, confidence: "high", gateStatus: "accepted", learnablePenalty: 0, topStrength: null, mainGap: null, recommendation: null, requirements: [], mustHaves: [] } as unknown as EvaluationView;
const panel = (settings: ReturnType<typeof jobSettingsScore> | null) => renderToStaticMarkup(createElement(EvaluationPanel, { jobId: "a", view, stretch: null, settings }));

describe("The settings a draft was made with (#793)", () => {
  it("stands beside the fit score, with a way to the settings; an older draft shows the default", () => {
    const html = panel(jobSettingsScore(null));
    expect(html).toContain(`Written with Agy settings <strong>${settingsScoreLabel(jobSettingsScore(null))}</strong>`);
    expect(html).toContain("See the settings</button>");
  });
  it("says nothing for a job without drafts", () => { expect(panel(null)).not.toContain("Agy settings"); });
});

it("the Pipeline shows the fit as its colored number, not as text (#790)", () => {
  const source = readFileSync("src/renderer/Pipeline.tsx", "utf8");
  expect(source).toContain("<FitBadge rating={row.rating}");
  expect(source).not.toMatch(/`Fit /);
});
