// Small pages on the canvas (#320, ledger U140): the mock's prep panel draws the round's JSON with the round page's
// panels, the question lists are plain lists, and Privacy uses the help-article style, not the interview markdown.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PrepFocus, QuestionList } from "../src/renderer/InterviewDocs";
import { questionBankSchema } from "../src/shared/question-bank";
import { prepSchema } from "../src/shared/interview-docs";

const source = (name: string) => readFileSync(join(__dirname, "..", "src", "renderer", name), "utf8");

const bank = questionBankSchema.parse({
  schemaVersion: 1,
  primary: [{ question: "Walk me through a hard integration you fixed", whyTheyAsk: "Depth", say: ["Traced retries"], landOn: "You fix causes, not symptoms" }],
  gaps: [{ question: "How would you learn our data feeds?", gap: "New domain", closestExperience: { text: "Learned a payments API", ids: ["S2"] }, rampPlan: "Docs, then a small fix", landOn: "You ramp fast" }],
  questionsToAsk: ["What does a good first quarter look like?"],
});

describe("mock prep and question lists", () => {
  it("shows each question with the point to land on, never the scripted answer", () => {
    const html = renderToStaticMarkup(createElement(QuestionList, { bank }));
    expect(html).toContain("Walk me through a hard integration you fixed");
    expect(html).toContain("Land on: You fix causes, not symptoms");
    expect(html).toContain("Gaps they may probe");
    expect(html).toContain("What does a good first quarter look like?");
    expect(html).not.toContain("Traced retries");
  });

  it("shows the three key points without their story IDs in the text", () => {
    const prep = prepSchema.parse({ schemaVersion: 1, keyPoints: [{ text: "Keeps integrations healthy", ids: ["S1"] }, { text: "Explains plainly", ids: [] }, { text: "Fixes causes", ids: [] }], beforeYouStart: ["Answer first"], learnBeforeInterview: ["How bank links work"], sections: [], storyMap: [{ question: "A hard problem", story: "S1" }] });
    const html = renderToStaticMarkup(createElement(PrepFocus, { prep }));
    expect(html).toContain("Three things to get across");
    expect(html).toContain(">Keeps integrations healthy<");
    expect(html).toContain("Answer first");
  });

  it("the mock's prep panel reads the round JSON and keeps Markdown only as the hand-edited fallback", () => {
    const mock = source("MockInterviewView.tsx");
    expect(mock).toContain("window.sensei.interviews.docData(jobId, roundId)");
    for (const panel of ["<PrepPanels", "<QuestionList", "<ResearchPanels"]) expect(mock).toContain(panel);
  });

  it("Questions asked most is a plain list, and Privacy uses the help-article style", () => {
    expect(source("InterviewsHome.tsx")).not.toContain("markdownHtml");
    const privacy = source("Privacy.tsx");
    expect(privacy).toContain('className="privacy-page doc-article"');
    expect(privacy).not.toContain("iv-markdown");
  });
});
