import { describe, expect, it } from "vitest";
import { parsePay } from "../electron/posting-record";
import { yearlyPay } from "../src/shared/candidate-match";
import { formatPay, normalPayText } from "../src/shared/pay";

// #832: hourly pay was shown as thousands a year. Every posting here is made up.
const saved = (header: string, body: string) => `# Role\n\n**Company:** Northwind  \n**Pay:** ${header}  \n**Source:** https://example.test/job\n\n${body}\n`;

describe("a small amount is never turned into thousands", () => {
  it("keeps hourly pay the page calls annual as written, without a period", () => {
    const pay = parsePay("The estimated annual pay range for this role is $21 - 24.");
    expect(pay).toMatchObject({ text: "$21–$24", min: 21, max: 24, period: null });
    expect(normalPayText(pay!.text)).toBe("$21 – $24");
    expect(parsePay("The annual salary range is €21 - €24.")).toMatchObject({ min: 21, max: 24, period: null });
    expect(parsePay("Annual salary: £35 - £45")).toMatchObject({ min: 35, max: 45, period: null });
  });
  it("shows an amount with no word as written", () => {
    expect(parsePay("Pay: $35 – $45")).toMatchObject({ text: "$35–$45", period: null });
    expect(normalPayText("$35–$45")).toBe("$35 – $45");
    expect(normalPayText("$21.50")).toBe("$21.50");
    expect(normalPayText("$60–$80 per class")).toBe("$60 – $80 per class");
  });
  it("is hourly with an hourly word near", () => {
    expect(parsePay("Pay: $35 – $45\n\n- Level one: $35/hr - $40/hr\n- Level two: $40/hr - $45/hr")).toMatchObject({ min: 35, max: 45, period: "hour" });
    expect(parsePay("Hourly Pay Range\n$21 - $24")).toMatchObject({ min: 21, max: 24, period: "hour" });
    expect(parsePay("This is an hourly position. The pay is $21 - $24.")).toMatchObject({ period: "hour" });
  });
});

describe("thousands the posting writes stay yearly", () => {
  it("reads K, the word, the full number, and a K on one end", () => {
    for (const line of ["Salary: $35K-$45K", "Salary: $35-45k", "Salary: $35K - $45", "Salary: $35 - $45 thousand", "Salary (in thousands): $35 - $45"]) {
      expect(parsePay(line), line).toMatchObject({ min: 35_000, max: 45_000, period: "year" });
    }
    expect(parsePay("Salary: $80,000")).toMatchObject({ min: 80_000, period: "year" });
    expect(normalPayText("$35K - $45")).toBe("$35,000 – $45,000 a year");
  });
});

describe("a saved posting whose header got thousands from the app", () => {
  it("is read again from the posting's own amounts", () => {
    const annual = parsePay(saved("$21K–$24K/year", "- The estimated annual pay range for this role is $21 - 24."));
    expect(annual).toMatchObject({ text: "$21–$24", period: null });
    const trade = parsePay(saved("$35K–$45K/year", "- Level one: $35/hr - $40/hr\n- Level two: $40/hr - $45/hr"));
    expect(trade).toMatchObject({ min: 35, max: 45, period: "hour" });
  });
  it("keeps a header the board gave", () => {
    expect(parsePay(saved("$120K–$150K/year", "We sell software."))).toMatchObject({ min: 120_000, max: 150_000 });
  });
});

describe("what a period-less amount is used for", () => {
  it("drops a board's yearly word on an hourly-sized amount", () => {
    expect(formatPay(21, 24, "USD", "YEAR")).toBe("$21 – $24");
  });
  it("is not compared with a yearly floor", () => {
    expect(yearlyPay({ text: "$21–$24", min: 21, max: 24, currency: "USD", period: null, line: "" })).toEqual({ min: null, max: null });
  });
});
