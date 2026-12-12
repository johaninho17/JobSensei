import { describe, expect, it } from "vitest";
import { formatElapsed } from "../src/shared/duration";

describe("one duration format (#484)", () => {
  it("writes seconds, minutes, and hours the same way everywhere", () => {
    expect(formatElapsed(38)).toBe("38s");
    expect(formatElapsed(289)).toBe("4m 49s");
    expect(formatElapsed(3900)).toBe("1h 05m");
    expect(formatElapsed(-3)).toBe("0s");
  });
});
