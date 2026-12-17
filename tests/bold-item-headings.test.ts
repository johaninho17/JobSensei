import { describe, expect, it } from "vitest";
import { htmlToText } from "../electron/jd-fetch";
import { buildPostingRecord } from "../electron/posting-record";

// Issue #421: some employers write a section heading as a bold list item. Fictional posting only.
const BOLD_ITEM_POSTING = `
<h1>Field Service Coordinator</h1>
<p>Northwind Trailworks builds lightweight camping gear.</p>
<ul><li><strong>What You'll Do</strong></li></ul>
<ul>
  <li>Schedule repair visits across the region.</li>
  <li>Keep the parts inventory up to date.</li>
</ul>
<ul><li><p><strong>Qualifications</strong></p></li></ul>
<ul>
  <li>Two years of scheduling or dispatch experience.</li>
  <li>Comfort with spreadsheets and a ticketing tool.</li>
</ul>
<ul><li><b>Benefits:</b></li></ul>
<ul>
  <li><strong>Paid parental leave</strong></li>
  <li><strong>Gear allowance:</strong> a yearly budget for outdoor equipment.</li>
</ul>`;

describe("bold list items as section headings (#421)", () => {
  it("reads a bold list-item heading as a heading, with its requirements under it", () => {
    const text = htmlToText(BOLD_ITEM_POSTING);
    expect(text).toMatch(/^\*\*Qualifications\*\*$/m);
    expect(text).not.toMatch(/^- \*\*Qualifications\*\*/m);
    const record = buildPostingRecord(text);
    expect(record.requirements.filter((item) => item.kind === "required").map((item) => item.text)).toEqual([
      "Two years of scheduling or dispatch experience.",
      "Comfort with spreadsheets and a ticketing tool.",
    ]);
    expect(record.responsibilities).toEqual([
      "Schedule repair visits across the region.",
      "Keep the parts inventory up to date.",
    ]);
  });

  it("keeps bold bullets that are content, not headings, as bullets", () => {
    const text = htmlToText(BOLD_ITEM_POSTING);
    expect(text).toMatch(/^- \*\*Paid parental leave\*\*$/m);
    expect(text).toMatch(/^- \*\*Gear allowance:\*\* a yearly budget/m);
    expect(htmlToText("<ul><li><strong>Requirements</strong> are reviewed by the hiring team.</li></ul>")).toBe("- **Requirements** are reviewed by the hiring team.");
    expect(htmlToText("<ul><li><strong>Own the schedule.</strong></li></ul>")).toBe("- **Own the schedule.**");
  });
});
