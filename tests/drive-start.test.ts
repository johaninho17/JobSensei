import { describe, expect, it } from "vitest";
import { startsAgain } from "../scripts/drive-start.mjs";

const fault = (code: string) => `Sensei startup initialization error: Error: ${code}, copyfile\n`;
const first = { failed: true, stepRan: false, start: 1, log: fault("ENOTSUP") };

describe("npm run drive starting again (#655)", () => {
  it("starts again for the two known start errors, at most twice", () => {
    expect(startsAgain(first)).toBe(true);
    expect(startsAgain({ ...first, start: 2, log: fault("EISDIR") })).toBe(true);
    expect(startsAgain({ ...first, start: 3 })).toBe(false);
  });

  it("fails at once for any other error, after a step ran, or when nothing failed", () => {
    expect(startsAgain({ ...first, log: fault("EACCES") })).toBe(false);
    expect(startsAgain({ ...first, log: "" })).toBe(false);
    expect(startsAgain({ ...first, stepRan: true })).toBe(false);
    expect(startsAgain({ ...first, failed: false })).toBe(false);
  });
});
