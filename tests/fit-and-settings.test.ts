// The Pipeline draws the fit as the other lists do (#790).
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

const read = (name: string) => readFileSync(`src/renderer/${name}`, "utf8");

it("the Pipeline shows the fit as its colored number, not as text", () => {
  const source = read("Pipeline.tsx");
  expect(source).toContain("<FitBadge rating={row.rating}");
  expect(source).not.toMatch(/`Fit /);
});
