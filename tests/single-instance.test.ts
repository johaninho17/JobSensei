import { describe, expect, it } from "vitest";
import { singleInstanceBullets, singleInstanceIn } from "../electron/single-instance";

// Fictional candidates across fields (#446).
describe("resume bullets state regular work, not one instance", () => {
  it("flags one client, partner, patient, firm, or person", () => {
    expect(singleInstanceIn("Mapped a partner's data-residency requirement against the deployment model.")).toBe("a partner's");
    expect(singleInstanceIn("Ran data discovery with a biotech research client to scope the rollout.")).toBe("a biotech research client");
    expect(singleInstanceIn("Created API endpoints so a customer's data could move into the platform.")).toBe("a customer's");
    expect(singleInstanceIn("Joined discovery calls with the CRO and enterprise prospects.")).toBe("the CRO");
    expect(singleInstanceIn("Cared for a post-surgical patient with complex needs.")).toBe("a post-surgical patient");
    expect(singleInstanceIn("Led the year-end audit for a regional bank.")).toBe("a regional bank");
    expect(singleInstanceIn("Organized the spring gala for one donor.")).toBe("one donor");
  });

  it("leaves general work and compound phrases alone", () => {
    for (const bullet of [
      "Map partner requirements such as data residency against the deployment model.",
      "Lead data discovery with clients, inventorying their data sources to scope the rollout.",
      "Worked in a customer-facing role supporting enterprise clients.",
      "Grew an enterprise client base across three regions.",
      "Supported a customer success team through renewals.",
      "Built a dashboard for a range of customers.",
      "Partnered with sales leadership on discovery for new accounts.",
      "Cared for post-surgical patients on a 30-bed unit.",
    ]) expect(singleInstanceIn(bullet), bullet).toBeNull();
  });

  it("checks only bullets that are not the base resume's own", () => {
    const resume = [
      "## Experience",
      "- Supported a regional bank through its core-system migration.",
      "- Ran discovery with a fintech client and wrote the integration plan.",
      "- Lead discovery with clients and write integration plans.",
    ].join("\n");
    const found = singleInstanceBullets(resume, ["Supported a regional bank through its core-system migration."]);
    expect(found).toEqual([{ bullet: "Ran discovery with a fintech client and wrote the integration plan.", found: "a fintech client" }]);
  });
});
