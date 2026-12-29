import { expect, test } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parseSync } from "vite";

// The number says it; where a control needs a word it is "Score" (#823). Reads every text people can see or hear:
// JSX text, and string and template pieces that are words, not identifiers or class names.
const files = ["src/renderer", "src/shared"].flatMap((folder) => readdirSync(folder, { recursive: true, encoding: "utf8" }).filter((name) => /\.tsx?$/.test(name)).map((name) => join(folder, name)));
/** Instructions for Agy, word lists, and the reading of the employer's posting are not on screen. */
const NOT_SHOWN = /(?:mock-interview|agy-prompts|posting[a-z-]*|schemas|job-queue|question-bank|starter-questions|review|common-words|letter-styles)\.ts$/;

type Node = { type?: string; value?: unknown; name?: { name?: string } };
function wordFit(source: string, name = "x.tsx"): string[] {
  const found: string[] = [];
  const visit = (node: Node) => {
    if (node.type === "JSXAttribute" && /^(?:className|listClassName|id|key|idPrefix)$/.test(node.name?.name ?? "")) return;
    const text = node.type === "TemplateElement" ? (node.value as { cooked: string }).cooked : (node.type === "Literal" || node.type === "JSXText") && typeof node.value === "string" ? node.value : "";
    if (/\bfit\b(?!-|\])/i.test(text) && (/\bFit\b/.test(text) || /\s/.test(text.trim()))) found.push(`${name}: ${text.trim()}`);
    for (const child of Object.values(node)) for (const item of Array.isArray(child) ? child : [child]) if (item && typeof item === "object" && "type" in item) visit(item as Node);
  };
  visit(parseSync(name, source).program as unknown as Node);
  return found;
}

test("the word Fit stands nowhere people see it", () => {
  expect(wordFit('const a = <span aria-label={`Fit ${n} of 5`}>Best fit</span>')).toEqual(["x.tsx: Fit", "x.tsx: Best fit"]);
  // JobQueueBox's help text ("rates the fit") waits for the queue change of #824; take it off this list then.
  expect(files.filter((file) => !NOT_SHOWN.test(file) && !file.endsWith("JobQueueBox.tsx")).flatMap((file) => wordFit(readFileSync(file, "utf8"), file))).toEqual([]);
});
