import { describe, expect, it } from "vitest";
import { firstLineTitle, parseJobDescriptionMetadata, pastedIdentity } from "../electron/job-description";

describe("a list line is never a posting's title (#759)", () => {
  it("leaves the title empty when the paste opens with its list", () => {
    for (const mark of ["- ", "• ", "* ", "1. ", "2) ", "◦ ", "·  ", "‣ "]) {
      const paste = `${mark}Lead a team that excels\n${mark}Keep the loading bay clear\n\nWarehouse work at the north depot.`;
      expect(firstLineTitle(paste), mark).toBeNull();
      expect(parseJobDescriptionMetadata(paste).title, mark).toBeNull();
    }
  });

  it("skips list lines when it looks under a company for the role", () => {
    const paste = "Northstar\n- Lead a team that excels\nShift Coordinator\n\nNorthstar is a warehouse company. At Northstar you load trucks.";
    expect(pastedIdentity(paste)).toEqual({ company: "Northstar", title: "Shift Coordinator" });
    expect(pastedIdentity("- Manager, Northstar\n\nNorthstar is a warehouse company.").title).toBeNull();
  });

  it("keeps a title that starts with a number or a rank", () => {
    expect(firstLineTitle("2nd Shift Lead\n\nWork.")).toBe("2nd Shift Lead");
  });
});
