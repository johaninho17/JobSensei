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

/** A stored "HH:MM" start time in the user's own clock style. */
export function clockWords(time: string): string {
  const [hours, minutes] = time.split(":").map(Number);
  return new Date(2000, 0, 1, hours, minutes).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
}
