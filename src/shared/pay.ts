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
  // A board's "year" on an amount like $21 contradicts it: the amount stands without a period (#832).
  const small = Math.max(min ?? 0, max ?? 0) < 1000;
  const unit = /year|annual/i.test(String(interval ?? "")) && small ? "" : String(interval ?? "");
  // Hourly pay keeps its cents ("$21.50"); other pay is whole numbers (#592).
  const digits = (amount: number) => (/hour/i.test(unit) || amount < 1000) && !Number.isInteger(amount)
    ? amount.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    : Math.round(amount).toLocaleString("en-US");
  const money = (amount: number) => symbol ? `${symbol}${digits(amount)}` : `${digits(amount)} ${code}`;
  const period = /hour/i.test(unit) ? " an hour" : /month/i.test(unit) ? " a month" : /year|annual/i.test(unit) ? " a year" : "";
  return `${[min, max].filter((amount): amount is number => amount !== null).map(money).join(" – ")}${period}`;
}

export type PayPeriod = "year" | "month" | "hour";

/** The words for pay counted by the hour. "40 hours a week" is not one of them. */
export const HOURLY = /\b(?:hourly|(?:an|per) hour|stunde|stundenlohn|heure|por hora)\b|\/\s?(?:hr|hour|h)\b/i;

/**
 * What an amount is counted by, from the words around it (#832). Without a word, only an amount of 10,000 or more is
 * yearly; a small one gets no period, and so does one its words contradict ("annual: $21", "$90,000 an hour").
 */
export function periodOf(sentence: string, min: number | null): PayPeriod | null {
  // "(10-month contract)", "after 6 months": how long something lasts, never what the pay is counted by.
  const text = sentence.replace(/\b(?:\d+|six|nine|ten|eleven|twelve)[- ](?:month|year|hour)s?\b/gi, " ");
  const yearly = /\b(?:year|yr|annum|annual(?:ly)?|jahr|jahrlich|jährlich|an|annuel|año|anual(?:es)?)\b/i.test(text.replace(/\ban (?!\W|$)/gi, " "));
  if (HOURLY.test(text) || /\b(?:hour|hr|h|std|hora)\b/i.test(text)) {
    if (min === null || min < 10000) return "hour";
    return yearly ? "year" : null;
  }
  if (/\b(?:month|mo|monat|mois|mensuel(?:le)?s?|mes|mensual(?:es)?)\b/i.test(text) || (/\bmonatlich\w*/i.test(text) && (min === null || min < 20000))) return "month";
  // "$5,412 - $6,578 Monthly"; a yearly salary "paid monthly" stays yearly.
  if (/(?<!paid )\bmonthly\b/i.test(text) && (min === null || (min >= 200 && min < 20000))) return "month";
  if (yearly) return min !== null && min < 1000 ? null : "year";
  return min !== null && min >= 10000 ? "year" : null;
}

/** Words for pay counted by something other than the year. */
const NOT_YEARLY = /\b(?:hour|hr|hourly|day|daily|week|weekly|month|monthly|mo|session|shift|visit|class|lesson|post|video|project|stipend|allowance|review(?:s|ed)?|(?:annual|yearly) bonus)\b/i;

/**
 * "$140–$180 a year" can only be a salary written without its "K". Three digits and a yearly word are needed:
 * two digits may be an hourly rate a page calls annual ("annual: $21–$24"), and stay as written (#832).
 */
export function salaryInThousands(min: number, max: number | null, text: string): boolean {
  if (max === null || max <= min || min < 100 || max >= 1000 || NOT_YEARLY.test(text)) return false;
  return /\b(?:year|yr|annum|annual(?:ly)?)\b/i.test(text);
}

/**
 * Thousands a posting writes as a word ("$120 – $150 thousand", "(in thousands)") written as "K". Thousands are never
 * added to an amount otherwise (#832), but for `salaryInThousands`.
 */
export function writtenThousands(text: string): string {
  if (/\(\s*(?:in )?thousands\s*\)|\bin thousands\b/i.test(text)) return text.replace(/([$£€]\s?\d{1,3}(?:\.\d+)?)(?![\d,.]*[\dkK])(\s*(?:[-–—]|to|and)\s*[$£€]?\s?\d{1,3}(?:\.\d+)?(?![\d,.]*[\dkK]))?/g, (_, from: string, to?: string) => `${from}K${to ? `${to}K` : ""}`);
  return text.replace(/([$£€]\s?\d{1,3}(?:\.\d+)?)(?:(\s*(?:[-–—]|to|and)\s*[$£€]?\s?\d{1,3}(?:\.\d+)?))?\s*thousand\b/gi, (_, from: string, to?: string) => `${from}K${to ? `${to}K` : ""}`);
}

/** An amount whose commas are in the wrong places ("$142,00", "$1210,000"): a typing mistake in the posting. */
export function mistypedAmount(value: string): boolean {
  const digits = /\d[\d,]*/.exec(value)?.[0].replace(/,+$/, "") ?? "";
  return digits.includes(",") && !/^\d{1,3}(?:,\d{3})+$/.test(digits);
}

/** "$140–$180K", "$35K–$45": the "K" written once covers both ends of the range. */
export function sharedThousands(min: number, max: number | null): boolean {
  return max !== null && max >= 1000 && min < 1000 && min * 1000 <= max;
}

/** The same with the "K" on the start only ("$35K–$45"). */
export function sharedThousandsAfter(min: number, max: number | null): boolean {
  return max !== null && min >= 1000 && max < 1000 && max * 1000 >= min;
}

const SYMBOL_CODES: Record<string, string> = { "$": "USD", "£": "GBP", "€": "EUR" };

/**
 * Pay text as found ("$120K–$150K/year", "$25-$50/hour", "USD 142,350 - 251,160") in the one style formatPay writes
 * ("$120,000 – $150,000 a year"), or the text as it was when no amount can be read (#210).
 */
export function normalPayText(text: string | null | undefined): string | null {
  let value = (text ?? "").replace(/\s+/g, " ").trim();
  if (!value) return null;
  // "base · OTE total", or "OTE total" alone: each side is formatted and the label stays (#611).
  const ote = /^(.*?)(?:\s*·\s*)?\bOTE (?=[$£€])(.+)$/.exec(value);
  if (ote) return [ote[1] ? normalPayText(ote[1]) : null, `OTE ${normalPayText(ote[2])}`].filter(Boolean).join(" · ");
  // What a mistyped amount was meant to be is not ours to say: the posting's own figures stay, without the text around them.
  if ((value.match(/\d[\d,]*/g) ?? []).some(mistypedAmount)) {
    return /[$£€]?\s?\d[\d,]*(?:\.\d+)?\s?[kK]?(?:\s*(?:-|–|—|to)\s*[$£€]?\s?\d[\d,]*(?:\.\d+)?\s?[kK]?)?(?:\s?\/\s?(?:year|yr|hour|hr|month|mo)\b)?/.exec(value)![0].trim();
  }
  value = writtenThousands(value);
  const found = [...value.matchAll(/([$£€])?\s?(\d[\d,]*(?:\.\d+)?)\s*([kK])?\b/g)]
    .map((match) => ({ symbol: match[1] ?? null, k: Boolean(match[3]), amount: Number(match[2]!.replace(/,/g, "")) * (match[3] ? 1000 : 1) }))
    .filter((entry) => entry.amount >= 5);
  if (!found.length) return value;
  const symbol = found.find((entry) => entry.symbol)?.symbol ?? null;
  const code = symbol ? SYMBOL_CODES[symbol]! : (/\b(USD|CAD|AUD|EUR|GBP|CHF)\b/i.exec(value)?.[1]?.toUpperCase() ?? "USD");
  let [min, max] = [found[0]!.amount, found.length > 1 ? found[1]!.amount : null];
  if (salaryInThousands(min, max, value)) [min, max] = [min * 1000, max! * 1000];
  else if (found[1]?.k && !found[0]!.k && sharedThousands(min, max)) min *= 1000;
  else if (found[0]!.k && found[1] && !found[1].k && sharedThousandsAfter(min, max)) max! *= 1000;
  const period = periodOf(value, min);
  // "$60–$80 per class" is paid for something else than an hour or a year: the words stay.
  const unit = /\bper (class|session|visit|shift|day|week|lesson|game|event|mile|delivery|piece)\b/i.exec(value)?.[1]?.toLowerCase();
  if (unit) return `${formatPay(min, max, code)} per ${unit}`;
  return formatPay(min, max, code, period) ?? value;
}

/** Lever's salary range ({ min, max, currency, interval }) as one line. */
export function leverPay(value: unknown): string | null {
  const range = (value ?? {}) as { min?: unknown; max?: unknown; currency?: unknown; interval?: unknown };
  if (typeof range.min !== "number" && typeof range.max !== "number") return null;
  return formatPay(typeof range.min === "number" ? range.min : null, typeof range.max === "number" ? range.max : null, typeof range.currency === "string" ? range.currency : "USD", typeof range.interval === "string" ? range.interval : null);
}
