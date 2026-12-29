// Times follow the computer's 12- or 24-hour setting (#798), through one helper.
import { readFileSync, readdirSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { clockFrom } from "../electron/clock-setting";
import { clockTime, clockWords, setClock, timeWords } from "../src/shared/dates";

afterEach(() => setClock(null));

describe("the computer's clock", () => {
  it("is the user's own choice first, then their region's habit", () => {
    expect(clockFrom({ force24: true, region: "en-US" })).toBe("h23");
    expect(clockFrom({ force12: true, region: "de-DE" })).toBe("h12");
    expect(clockFrom({ shortTime: "HH:mm", region: "en-US" })).toBe("h23");
    expect(clockFrom({ shortTime: "h:mm tt", region: "de-DE" })).toBe("h12");
    expect(clockFrom({ shortTime: "HH'h'mm", region: "en-US" })).toBe("h23");
    expect(clockFrom({ region: "en-US" })).toBe("h12");
    expect(clockFrom({ region: "de-DE" })).toBe("h23");
    expect(clockFrom({ region: "not a region" })).toBeNull();
  });
  it("shapes every time the app shows", () => {
    const at = new Date(2026, 11, 29, 15, 40);
    setClock("h23");
    expect([clockWords("14:30"), clockWords("00:05")]).toEqual(["14:30", "00:05"]);
    expect([timeWords(at), clockTime(at.toISOString(), at.getTime())]).toEqual(["15:40", "15:40"]);
    expect(timeWords(at, { month: "short", day: "numeric" })).toMatch(/15:40/);
    setClock("h12");
    expect(clockWords("14:30")).toMatch(/^2:30\sPM$/);
    expect(clockWords("00:05")).toMatch(/^12:05\sAM$/);
  });
  it("is written in one place: no page formats a time itself", () => {
    const files = ["src/renderer", "src/shared"].flatMap((dir) => readdirSync(dir, { recursive: true, encoding: "utf8" }).filter((name) => /\.tsx?$/.test(name)).map((name) => `${dir}/${name}`)).filter((file) => file !== "src/shared/dates.ts");
    expect(files.filter((file) => /toLocaleTimeString|timeStyle:|hour: "/.test(readFileSync(file, "utf8")))).toEqual([]);
  });
});
