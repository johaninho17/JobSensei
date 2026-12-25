import { mkdir, mkdtemp, readFile, readdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { openRoundInCalendar } from "../electron/calendar-event";
import { checkInterviewRound } from "../electron/interviews/interview-check";
import { getInterviewOverview, setInterviewRoundDate } from "../electron/interviews/interviews";
import { calendarFile, type CalendarRound } from "../src/shared/calendar-file";
import { clockWords } from "../src/shared/dates";
import { canAddToCalendar, stepWhen, type InterviewStep } from "../src/shared/interview-progress";
import { roundDateInputSchema } from "../src/shared/schemas";

const NOW = new Date("2026-12-24T15:04:05.000Z");
const event = (patch: Partial<CalendarRound> = {}): CalendarRound => ({ jobId: "harborview-nurse", roundId: "02-hiring-manager", roundLabel: "Hiring manager", company: "Harborview", role: "Charge Nurse", day: "2026-12-29", time: "14:30", ...patch });
const lines = (patch: Partial<CalendarRound> = {}) => calendarFile(event(patch), NOW).split("\r\n");

describe("the calendar file for a round (#626)", () => {
  it("holds one event with floating local times, one hour long", () => {
    expect(lines()).toEqual([
      "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//JobSensei//JobSensei//EN", "BEGIN:VEVENT",
      "UID:harborview-nurse-02-hiring-manager@jobsensei", "DTSTAMP:20261224T150405Z",
      "DTSTART:20261229T143000", "DTEND:20261229T153000",
      "SUMMARY:Hiring manager: Harborview\\, Charge Nurse", "DESCRIPTION:Interview added from JobSensei.",
      "END:VEVENT", "END:VCALENDAR", "",
    ]);
  });
  it("is all day without a time, and ends on the next day over a month and a year", () => {
    expect(lines({ time: null })).toEqual(expect.arrayContaining(["DTSTART;VALUE=DATE:20261229", "DTEND;VALUE=DATE:20261230"]));
    expect(lines({ time: null, day: "2026-11-30" })).toContain("DTEND;VALUE=DATE:20261201");
    expect(lines({ time: null, day: "2026-12-31" })).toContain("DTEND;VALUE=DATE:20270101");
    expect(lines({ time: "23:30", day: "2026-12-31" })).toEqual(expect.arrayContaining(["DTSTART:20261231T233000", "DTEND:20270101T003000"]));
  });
  it("escapes text", () => {
    expect(lines({ company: "A\\B; C", role: "Night\nshift, ICU" })).toContain("SUMMARY:Hiring manager: A\\\\B\\; C\\, Night\\nshift\\, ICU");
  });
  it("leaves out a company that isn't recorded", () => {
    expect(lines({ company: null })).toContain("SUMMARY:Hiring manager: Charge Nurse");
    expect(calendarFile(event({ company: null }), NOW)).not.toContain("not recorded");
  });
  it("folds at 75 octets without splitting an accented character", () => {
    const role = "Infirmière référente des soins intensifs à l’hôpital général 🩺 ".repeat(3).trim();
    const file = calendarFile(event({ role }), NOW);
    for (const line of file.split("\r\n")) expect(Buffer.byteLength(line, "utf8")).toBeLessThanOrEqual(75);
    expect(Buffer.from(file, "utf8").toString("utf8")).not.toContain("\uFFFD");
    expect(file.replaceAll("\r\n ", "")).toContain(`SUMMARY:Hiring manager: Harborview\\, ${role}`);
    expect(file.replaceAll("\r\n", "")).not.toMatch(/[\r\n]/);
  });
});

async function workspace(): Promise<{ root: string; file: string }> {
  const root = await mkdtemp(join(tmpdir(), "sensei-calendar-"));
  const job = join(root, "jobs", "harborview-nurse");
  await mkdir(join(job, "interviews"), { recursive: true });
  await writeFile(join(job, "original_jd.md"), "# Charge Nurse\n");
  return { root, file: join(job, "interviews", "interview.json") };
}
const ID = ["harborview-nurse", "02-hiring-manager"] as const;

describe("a round's start time (#626)", () => {
  it("is stored beside the date, survives Agy preparing the round, and is cleared with the date", async () => {
    const { root, file } = await workspace();
    await setInterviewRoundDate(root, ...ID, "2026-12-29", "09:15");
    await checkInterviewRound(root, ...ID);
    expect(JSON.parse(await readFile(file, "utf8")).rounds).toMatchObject([{ status: "prep_ready", scheduledDate: "2026-12-29", scheduledTime: "09:15" }]);
    expect((await setInterviewRoundDate(root, ...ID, null, "09:15"))?.rounds).toMatchObject([{ scheduledDate: null, scheduledTime: null }]);
  });
  it("is null in older data, and takes only HH:MM", async () => {
    const { root, file } = await workspace();
    await writeFile(file, JSON.stringify({ schemaVersion: 2, rounds: [{ id: ID[1], stage: "hiring_manager", status: "planned", scheduledDate: "2026-12-29" }] }));
    expect((await getInterviewOverview(root, ID[0]))?.rounds[0]?.scheduledTime).toBeNull();
    await expect(setInterviewRoundDate(root, ...ID, "2026-12-29", "9am")).rejects.toThrow("HH:MM");
    const input = { jobId: ID[0], roundId: ID[1], day: "2026-12-29", time: "23:59" };
    expect(roundDateInputSchema.safeParse(input).success).toBe(true);
    for (const bad of [{ time: "24:00" }, { time: "" }, { day: "29/12/2026" }, { extra: 1 }]) expect(roundDateInputSchema.safeParse({ ...input, ...bad }).success).toBe(false);
  });
  it("shows with the date while the round is ahead", () => {
    const step = { id: "x", label: "x", stage: "hiring_manager", state: "now", date: "2026-12-29", round: { status: "prep_ready", scheduledTime: "14:30" } } as unknown as InterviewStep;
    expect(stepWhen(step, "2026-12-23")).toBe(`Tue Dec 29 at ${clockWords("14:30")}, in 6 days`);
    expect(stepWhen(step, "2026-12-29")).toBe(`Today at ${clockWords("14:30")}`);
    expect(stepWhen({ ...step, state: "done" }, "2026-12-30")).toBe("Tue Dec 29");
  });
});

describe("Add to calendar (#626)", () => {
  it("shows only for a dated round that is still ahead", () => {
    const step = (patch: Partial<InterviewStep>) => ({ id: "x", label: "x", stage: "hiring_manager", state: "now", date: "2026-12-29", round: {}, ...patch }) as InterviewStep;
    const shows = (patch: Partial<InterviewStep>) => canAddToCalendar(step(patch), "2026-12-24");
    expect([shows({}), shows({ date: "2026-12-24" }), shows({ state: "later" })]).toEqual([true, true, true]);
    expect([shows({ date: null }), shows({ date: "2026-12-23" }), shows({ date: "early January" }), shows({ state: "done" }), shows({ over: true }), shows({ round: null })]).toEqual([false, false, false, false, false, false]);
  });
  it("writes the file outside the workspace and hands it to the opener", async () => {
    const { root } = await workspace();
    const tempRoot = await mkdtemp(join(tmpdir(), "sensei-calendar-out-"));
    const opened: string[] = [];
    const open = async (path: string) => { opened.push(path); return ""; };
    await expect(openRoundInCalendar(root, ...ID, open, { tempRoot })).rejects.toThrow("date first");
    await setInterviewRoundDate(root, ...ID, "2026-12-29", "14:30");
    await openRoundInCalendar(root, ...ID, open, { tempRoot, now: NOW });
    await openRoundInCalendar(root, ...ID, open, { tempRoot, now: NOW });
    expect(opened).toEqual([join(tempRoot, "jobsensei-calendar", "harborview-nurse-02-hiring-manager.ics"), opened[0]]);
    expect(await readdir(join(tempRoot, "jobsensei-calendar"))).toHaveLength(1);
    expect(await readFile(opened[0]!, "utf8")).toContain("DTSTART:20261229T143000\r\n");
    await expect(openRoundInCalendar(root, ...ID, async () => "No application is set to open this.", { tempRoot })).rejects.toThrow("No application is set");
  });
});
