// The one owner of calendar days (#577). A day is the user's own day: never the UTC one `toISOString` gives.

/** A moment as YYYY-MM-DD where the user is; "today" with no argument. */
export function localDay(date = new Date()): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

/** A stored date or timestamp as a Date. A bare YYYY-MM-DD is that day where the user is, not midnight UTC. */
export function parseDay(value: string): Date {
  const bare = value.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return bare ? new Date(Number(bare[1]), Number(bare[2]) - 1, Number(bare[3])) : new Date(value);
}

/** The computer's clock: 12 or 24 hours. Null until it is known: the language's own habit. */
export type Clock = "h12" | "h23";
let clock: Clock | null = null;
/** Set once per process from the computer's setting (electron/clock-setting.ts), never from the language alone (#798). */
export function setClock(next: Clock | null): void { clock = next; }

/** A time of day the way the computer shows it, "3:40 PM" or "15:40", after the date parts asked for. Every time on screen comes from here. */
export function timeWords(date: Date, day: Pick<Intl.DateTimeFormatOptions, "weekday" | "month" | "day" | "year"> = {}): string {
  return date.toLocaleString(undefined, { ...day, hour: "numeric", minute: "2-digit", ...(clock ? { hourCycle: clock } : {}) });
}

/** When something happens: the time today, "Thu, Jan 1, 9:10 AM" on another day. */
export function clockTime(at: string, now = Date.now()): string {
  const date = new Date(at);
  return timeWords(date, localDay(date) === localDay(new Date(now)) ? {} : { weekday: "short", month: "short", day: "numeric" });
}

/** A stored "HH:MM" start time as the computer shows times. */
export function clockWords(time: string): string {
  const [hours, minutes] = time.split(":").map(Number);
  return timeWords(new Date(2000, 0, 1, hours, minutes));
}
