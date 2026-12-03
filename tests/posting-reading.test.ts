// The posting as read in the app (#322): the title and header facts that repeat the job header are left out of the
// reading view, the source becomes one link, and unknown labels never cut the posting's own text.
import { describe, expect, it } from "vitest";
import { postingReading } from "../src/shared/posting-reading";

describe("posting reading view", () => {
  it("drops the title and header facts and keeps the source URL", () => {
    const md = "# Support Engineer at Northstar Labs\n\n- **Company**: Northstar Labs\n- **Role**: Support Engineer\n- **Location**: Remote\n- **Job ID**: 123\n- **Source URL**: https://jobs.example.com/northstar/123?utm_source=x\n\n## About us\nWe build tools.";
    const { body, sourceUrl } = postingReading(md);
    expect(body.startsWith("## About us")).toBe(true);
    expect(body).not.toContain("Job ID");
    expect(sourceUrl).toBe("https://jobs.example.com/northstar/123?utm_source=x");
  });

  it("reads plain 'Label: value' header lines too", () => {
    const { body, sourceUrl } = postingReading("Source URL: https://boards.example.com/a/1\nLocation: Austin, TX\n\nYou will help customers.");
    expect(body).toBe("You will help customers.");
    expect(sourceUrl).toBe("https://boards.example.com/a/1");
  });

  it("stops at the first line that isn't a header fact, so posting text is never cut", () => {
    const md = "# Analyst\n\n- **Company**: Northstar Labs\n- **What you'll do**: run the monthly close\n- Build dashboards";
    const { body, sourceUrl } = postingReading(md);
    expect(body).toBe("- **What you'll do**: run the monthly close\n- Build dashboards");
    expect(sourceUrl).toBeNull();
  });

  it("leaves a posting without a header as it is", () => {
    expect(postingReading("## Role\nHelp customers.").body).toBe("## Role\nHelp customers.");
  });
});
