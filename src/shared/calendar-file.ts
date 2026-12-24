// The one owner of the calendar file for an interview round (#626): a standard iCalendar (RFC 5545) file with one
// event, which any calendar app can open. No account and no sign-in; nothing is read back.
import { jobLabel } from "./job-company";

export type CalendarRound = {
  jobId: string;
  roundId: string;
  roundLabel: string;
  company: string | null;
  role: string | null;
  /** YYYY-MM-DD where the user is. */
  day: string;
  /** "HH:MM" where the user is; without one the event lasts all day. */
  time: string | null;
};

const stamp = (date: Date) => date.toISOString().replace(/[-:]/g, "").slice(0, 15);

/** Days and times are added as UTC so a clock change never moves the end. */
function when(day: string, time: string | null): [string, string] {
  const [year, month, date] = day.split("-").map(Number);
  const [hours, minutes] = (time ?? "00:00").split(":").map(Number);
  const start = new Date(Date.UTC(year!, month! - 1, date, hours, minutes));
  // Floating local times (no Z, no zone): the hour the user typed, wherever the calendar is.
  if (time) return [`DTSTART:${stamp(start)}`, `DTEND:${stamp(new Date(start.getTime() + 3_600_000))}`];
  const next = new Date(start.getTime() + 86_400_000);
  return [`DTSTART;VALUE=DATE:${stamp(start).slice(0, 8)}`, `DTEND;VALUE=DATE:${stamp(next).slice(0, 8)}`];
}

const escapeText = (value: string) => value.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r\n|\r|\n/g, "\\n");

/** Lines of at most 75 octets; a continuation starts with a space, and a UTF-8 character is never split. */
function fold(line: string): string {
  const encoder = new TextEncoder();
  let folded = "";
  let size = 0;
  for (const character of line) {
    const octets = encoder.encode(character).length;
    if (size + octets > 75) { folded += "\r\n "; size = 1; }
    folded += character;
    size += octets;
  }
  return folded;
}

export function calendarFile(round: CalendarRound, now: Date): string {
  // The company is left out when it isn't recorded, never guessed (src/shared/job-company.ts).
  const job = jobLabel({ company: round.company, title: round.role, name: round.jobId });
  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//JobSensei//JobSensei//EN",
    "BEGIN:VEVENT",
    // The same round keeps its UID, so adding it again updates the event where the calendar app supports that.
    `UID:${escapeText(`${round.jobId}-${round.roundId}@jobsensei`)}`,
    `DTSTAMP:${stamp(now)}Z`,
    ...when(round.day, round.time),
    `SUMMARY:${escapeText(`${round.roundLabel}: ${job}`)}`,
    "DESCRIPTION:Interview added from JobSensei.",
    "END:VEVENT",
    "END:VCALENDAR",
  ].map(fold).join("\r\n") + "\r\n";
}
