// Mistyped amounts are shown as the posting wrote them, never read as another number, and a remote place has one pair
// of brackets. Fictional postings.
import { describe, expect, it } from "vitest";
import { parsePay } from "../electron/posting-record";
import { normalPayText } from "../src/shared/pay";
import { normalLocation } from "../src/shared/posting-fields";

describe("an amount with its commas in the wrong places", () => {
  it("is not read as a number", () => {
    expect(parsePay("The base pay range is $106,000-$142,00 In addition, equity.")).toMatchObject({ min: 106_000, max: null });
    expect(parsePay("Pay: $155,000–$1210,000/year")).toMatchObject({ min: 155_000, max: null });
  });
  it("shows as written", () => {
    expect(normalPayText("$106,000–$142,00/year")).toBe("$106,000–$142,00/year");
    expect(normalPayText("$106,000-$142,00 In addition to the base pay, 15% variable.")).toBe("$106,000-$142,00");
    expect(normalPayText("$106,000–$142,000/year")).toBe("$106,000 – $142,000 a year");
  });
});

describe("a remote place", () => {
  it.each([
    ["Remote - US", "Remote (US)"],
    ["Remote (US)", "Remote (US)"],
    ["Remote", "Remote"],
    ["Remote / Flexible (US)", "Remote (US)"],
    ["Remote or Hybrid (United States)", "Remote or hybrid (US)"],
    ["Remote / Hybrid (Offices in Lyon, Oslo)", "Remote or hybrid (Offices in Lyon, Oslo)"],
    ["Remote, US East Coast (Eastern Time zone)", "Remote (US East Coast, Eastern Time zone)"],
    ["Remote (US) / New York City / San Francisco", "Remote (US) / New York City / San Francisco"],
  ])("%s", (written, shown) => {
    expect(normalLocation(written)).toBe(shown);
    expect(normalLocation(shown)).toBe(shown);
  });
});
