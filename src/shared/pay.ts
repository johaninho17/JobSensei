// Pay as one readable line, shared by board data (electron/job-boards.ts) and fetched pages (electron/jd-fetch.ts).
/** Currencies shown with a symbol; any other code is written after the amount ("90,000 CHF"). */
export const PAY_SYMBOLS: Record<string, string> = { USD: "$", CAD: "CA$", AUD: "A$", EUR: "€", GBP: "£" };

/** "$145,000 – $175,000 a year" from numbers (any currency code; the period words only when known). */
export function formatPay(min: number | null, max: number | null, currency = "USD", interval: string | number | null = null): string | null {
  // A zero is a placeholder some sites fill in (iCIMS "$0 a year"), never real pay.
  if (min === 0) min = null;
  if (max === 0) max = null;
  if (min === null && max === null) return null;
  const code = currency.toUpperCase();
  const symbol = PAY_SYMBOLS[code];
  if (min !== null && max !== null && min === max) max = null;
  const unit = String(interval ?? "");
  // Hourly pay keeps its cents ("$21.50"); other pay is whole numbers (#592).
  const digits = (amount: number) => /hour/i.test(unit) && !Number.isInteger(amount)
    ? amount.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    : Math.round(amount).toLocaleString("en-US");
  const money = (amount: number) => symbol ? `${symbol}${digits(amount)}` : `${digits(amount)} ${code}`;
  const period = /hour/i.test(unit) ? " an hour" : /month/i.test(unit) ? " a month" : /year|annual/i.test(unit) ? " a year" : "";
  return `${[min, max].filter((amount): amount is number => amount !== null).map(money).join(" – ")}${period}`;
}

/** Words for pay counted by something other than the year: such amounts stay as written. */
const NOT_YEARLY = /\b(?:hour|hr|hourly|day|daily|week|weekly|month|monthly|mo|session|shift|visit|class|lesson|post|video|project|stipend|allowance|review(?:s|ed)?|(?:annual|yearly) bonus)\b/i;

/**
 * A salary range written without its "K" ("$140–$180 a year") is in thousands. Only when the text says it is yearly:
 * "Pay: $200–$300" alone may be a day or an event, so it stays as written.
 */
export function salaryInThousands(min: number, max: number | null, text: string): boolean {
  if (max === null || max <= min || min < 10 || max >= 1000 || NOT_YEARLY.test(text)) return false;
  return /\b(?:year|yr|annum|annual(?:ly)?)\b/i.test(text);
}

/** An amount whose commas are in the wrong places ("$142,00", "$1210,000"): a typing mistake in the posting. */
export function mistypedAmount(value: string): boolean {
  const digits = /\d[\d,]*/.exec(value)?.[0].replace(/,+$/, "") ?? "";
  return digits.includes(",") && !/^\d{1,3}(?:,\d{3})+$/.test(digits);
}

/** "$140–$180K": the "K" written once, after the range, covers its start too. */
export function sharedThousands(min: number, max: number | null): boolean {
  return max !== null && max >= 1000 && min < 1000 && min * 1000 <= max;
}

const SYMBOL_CODES: Record<string, string> = { "$": "USD", "£": "GBP", "€": "EUR" };

/**
 * Pay text as found ("$120K–$150K/year", "$25-$50/hour", "USD 142,350 - 251,160") in the one style formatPay writes
 * ("$120,000 – $150,000 a year"), or the text as it was when no amount can be read (#210).
 */
export function normalPayText(text: string | null | undefined): string | null {
  const value = (text ?? "").replace(/\s+/g, " ").trim();
  if (!value) return null;
  // "base · OTE total", or "OTE total" alone: each side is formatted and the label stays (#611).
  const ote = /^(.*?)(?:\s*·\s*)?\bOTE (?=[$£€])(.+)$/.exec(value);
  if (ote) return [ote[1] ? normalPayText(ote[1]) : null, `OTE ${normalPayText(ote[2])}`].filter(Boolean).join(" · ");
  // What a mistyped amount was meant to be is not ours to say: the posting's own figures stay, without the text around them.
  if ((value.match(/\d[\d,]*/g) ?? []).some(mistypedAmount)) {
    return /[$£€]?\s?\d[\d,]*(?:\.\d+)?\s?[kK]?(?:\s*(?:-|–|—|to)\s*[$£€]?\s?\d[\d,]*(?:\.\d+)?\s?[kK]?)?(?:\s?\/\s?(?:year|yr|hour|hr|month|mo)\b)?/.exec(value)![0].trim();
  }
  const found = [...value.matchAll(/([$£€])?\s?(\d[\d,]*(?:\.\d+)?)\s*([kK])?\b/g)]
    .map((match) => ({ symbol: match[1] ?? null, k: Boolean(match[3]), amount: Number(match[2]!.replace(/,/g, "")) * (match[3] ? 1000 : 1) }))
    .filter((entry) => entry.amount >= 5);
  if (!found.length) return value;
  const symbol = found.find((entry) => entry.symbol)?.symbol ?? null;
  const code = symbol ? SYMBOL_CODES[symbol]! : (/\b(USD|CAD|AUD|EUR|GBP|CHF)\b/i.exec(value)?.[1]?.toUpperCase() ?? "USD");
  let [min, max] = [found[0]!.amount, found.length > 1 ? found[1]!.amount : null];
  if (salaryInThousands(min, max, value)) [min, max] = [min * 1000, max! * 1000];
  else if (found[1]?.k && !found[0]!.k && sharedThousands(min, max)) min *= 1000;
  const period = /\b(?:hour|hr|hourly)\b/i.test(value) ? "hour" : /\b(?:month|mo)\b/i.test(value) ? "month" : /\b(?:year|yr|annum|annual)\b/i.test(value) || min >= 10000 ? "year" : min < 200 ? "hour" : null;
  return formatPay(min, max, code, period) ?? value;
}

/** Lever's salary range ({ min, max, currency, interval }) as one line. */
export function leverPay(value: unknown): string | null {
  const range = (value ?? {}) as { min?: unknown; max?: unknown; currency?: unknown; interval?: unknown };
  if (typeof range.min !== "number" && typeof range.max !== "number") return null;
  return formatPay(typeof range.min === "number" ? range.min : null, typeof range.max === "number" ? range.max : null, typeof range.currency === "string" ? range.currency : "USD", typeof range.interval === "string" ? range.interval : null);
}
