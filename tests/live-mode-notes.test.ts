// Live mode never shows a question with nothing under it: a card whose answer is only in its notes shows them. Fictional data.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { CardFields } from "../src/renderer/InterviewView";
import { parseInterviewCards, readableNotes } from "../src/renderer/interview-cards";

// The real one cleans the HTML in a browser window, which this test has none of.
vi.mock("../src/renderer/markdown", async (original) => ({ ...await original<object>(), markdownHtml: (text: string) => text }));

const live = (markdown: string) => renderToStaticMarkup(createElement(CardFields, { card: parseInterviewCards(markdown)[0]!, stories: {}, live: true }));

describe("live mode", () => {
  it("shows the notes when the card has nothing else to say", () => {
    const page = live("## Questions\n\n### How do you handle a late import?\n\n**Why they ask:** Judgment under pressure.\n\nStart with the customer who is blocked, then fix the feed.\n");
    expect(page).toContain("Start with the customer who is blocked");
    expect(page).not.toContain("Judgment under pressure");
  });
  it("drops dividers and evidence lines that only name files", () => {
    expect(readableNotes("Unblock the customer.\n- **Evidence:** `context:imports:2024:late-feed`, `resumes:base:northstar`\n* **Sources**: context/career.md, S2:late-feed\n- **Evidence:** cut late imports in half (`context:imports:2024`)\n---"))
      .toBe("Unblock the customer.\n- **Evidence:** cut late imports in half (`context:imports:2024`)");
  });
  it("keeps notes and reasons away when the card has points to say", () => {
    const page = live("## Questions\n\n### How do you handle a late import?\n\n**Say:** unblock the customer; fix the feed\n**Why they ask:** Judgment under pressure.\n\nA long note.\n");
    expect(page).toContain("fix the feed");
    expect(page).not.toContain("A long note");
    expect(page).not.toContain("Judgment under pressure");
  });
});
