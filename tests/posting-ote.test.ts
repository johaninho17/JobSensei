import { describe, expect, it } from "vitest";
import { parsePay } from "../electron/posting-record";
import { yearlyPay } from "../src/shared/job-search";
import { normalPayText } from "../src/shared/pay";

// Commission pay (#611), fictional postings.
describe("on-target earnings", () => {
  it.each([
    "Base salary: $65,000 to $70,000 with OTE $130,000 to $140,000",
    "Base: $65,000 - $70,000 per year\n\nOTE: $130,000 - $140,000",
  ])("keeps the base as pay and names the OTE beside it", (posting) => {
    const pay = parsePay(posting)!;
    expect(pay).toMatchObject({ min: 65000, max: 70000 });
    expect(normalPayText(pay.text)).toBe("$65,000 – $70,000 a year · OTE $130,000 – $140,000 a year");
    expect(yearlyPay(pay.text)).toBe(70000);
  });

  it.each([
    ["The pay range is between $83,000 and $116,000/year, with an expected On Target Earnings (OTE) between $118,500 and $150,500/year.", 83000],
    ["Pay: $200K–$230K/year\n\nOn-site $200K-$230K (OTE: $260K-$300K)", 200000],
  ])("keeps a base the posting states without the word: %s", (posting, min) => {
    expect(parsePay(posting)!.min).toBe(min);
  });

  it.each([
    "**Pay:** $105,000–$140,000/year\n\n$105k - $140k OTE (80-20 split)",
    "**Compensation:** $105k - $140k OTE (US) / $134k - $185k OTE (US Tier 1)",
  ])("does not take the total for a base: %s", (posting) => {
    const pay = parsePay(posting)!;
    expect(pay.min).toBeNull();
    expect(normalPayText(pay.text)).toBe("OTE $105,000 – $140,000 a year");
  });

  it("reads the base from inside the OTE line", () => {
    const pay = parsePay("OTE: $95,000 ($60,000 base + $35,000 commission)")!;
    expect(pay).toMatchObject({ min: 60000, max: 60000 });
    expect(normalPayText(pay.text)).toBe("$60,000 a year · OTE $95,000 a year");
  });

  it.each(["OTE: $120,000 with uncapped commission", "Earn $120,000 OTE in your first year"])("labels a total stated alone: %s", (posting) => {
    const pay = parsePay(posting)!;
    expect(pay).toMatchObject({ min: null, max: null });
    expect(normalPayText(pay.text)).toBe("OTE $120,000 a year");
    expect(yearlyPay(pay.text)).toBeNull();
  });
});
