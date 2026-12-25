import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { askConfirm, ConfirmHost, confirmDiscard, confirmQueue, firstAnswer } from "../src/renderer/confirm";
import { readdirSync, readFileSync } from "node:fs";

describe("one confirm dialog (#26)", () => {
  it("answers in turn: yes, then no", async () => {
    const first = askConfirm({ title: "Move file to Trash?", confirmLabel: "Move to Trash", risk: "loses" });
    const second = confirmDiscard();
    expect(confirmQueue.size()).toBe(2);
    expect(confirmQueue.first()?.title).toBe("Move file to Trash?");
    confirmQueue.answer(true);
    expect(confirmQueue.first()?.confirmLabel).toBe("Discard changes");
    confirmQueue.answer(false);
    expect(await first).toBe(true);
    expect(await second).toBe(false);
    expect(confirmQueue.size()).toBe(0);
  });
  it("gives Cancel the focus and the main button when yes is the risky answer (#705)", () => {
    const button = (label: string) => new RegExp(`<button[^>]*class="([^"]*)"[^>]*>${label}<`).exec(renderToStaticMarkup(createElement(ConfirmHost)))?.[1];
    void askConfirm({ title: "The resume still shows your old phone.", confirmLabel: "Make the PDF anyway", risk: "old" });
    expect([button("Cancel"), button("Make the PDF anyway")]).toEqual(["btn-primary", "btn-quiet"]);
    confirmQueue.answer(false);
    void askConfirm({ title: "Rename it?", confirmLabel: "Rename", risk: "none" });
    expect([button("Cancel"), button("Rename")]).toEqual(["btn-quiet", "btn-primary"]);
    confirmQueue.answer(false);
  });
  it("Enter never loses text or sends something old, in any question (#720)", () => {
    void confirmDiscard();
    expect(firstAnswer(confirmQueue.first()!)).toBe("cancel");
    confirmQueue.answer(false);
    expect([firstAnswer({ risk: "loses" }), firstAnswer({ risk: "old" }), firstAnswer({ risk: "none" })]).toEqual(["cancel", "cancel", "yes"]);
    expect(firstAnswer({ risk: "old", instead: { label: "Open the resume", act: () => {} } })).toBe("instead");
    // Every question in the app: one whose words speak of loss or of old text may not call itself harmless.
    const questions = readdirSync("src/renderer").filter((name) => /\.tsx?$/.test(name)).flatMap((name) =>
      [...readFileSync(`src/renderer/${name}`, "utf8").matchAll(/askConfirm\(\{([\s\S]*?risk: "(\w+)")/g)].map((match) => ({ name, words: match[1]!, risk: match[2]! })));
    expect(questions.length).toBeGreaterThanOrEqual(16);
    const risky = questions.filter(({ words }) => /Discard|will be lost|Delete|Trash|can't be (undone|brought back)|won't come back|out-of-date|oldContactWords/.test(words));
    expect(risky.length).toBeGreaterThanOrEqual(8);
    expect(risky.filter(({ risk }) => risk === "none")).toEqual([]);
  });
  it("no page uses the browser's native confirm (the Agy panel's own is left to #11)", () => {
    const files = readdirSync("src/renderer").filter((name) => name.endsWith(".tsx") && name !== "TerminalPanel.tsx");
    expect(files.filter((name) => /window\.confirm\(/.test(readFileSync(`src/renderer/${name}`, "utf8")))).toEqual([]);
  });
});
