// #706: reading career files while signed out says to sign in first, and each answer box is named by its question.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { Readiness } from "../src/shared/readiness";
import { FormFactEditor } from "../src/renderer/JobQuestions";
import { QuestionRow } from "../src/renderer/ProfileQuestions";
import { readCareerFiles, SignInFirst } from "../src/renderer/read-career-files";

const sensei = (state: "done" | "problem" | "missing") => {
  const run = vi.fn(async () => undefined);
  const readiness = async () => ({ items: [{ id: "agy", state }] }) as unknown as Readiness;
  return { run, api: { setup: { readiness }, analysis: { run } } };
};

describe("reading career files while signed out", () => {
  it("does not start, so the page can say to sign in first", async () => {
    for (const state of ["problem", "missing"] as const) {
      const { run, api } = sensei(state);
      expect(await readCareerFiles(api)).toBe("signed-out");
      expect(run).not.toHaveBeenCalled();
    }
    const signedIn = sensei("done");
    expect(await readCareerFiles(signedIn.api)).toBe("started");
    expect(signedIn.run).toHaveBeenCalledOnce();
    const line = renderToStaticMarkup(createElement(SignInFirst, { state: "signed-out", onSignIn: () => undefined }));
    expect(line).toContain("Sign in to Agy first.");
    expect(line).toContain("<button");
  });
});

describe("reading career files without Agy (#749)", () => {
  it("says to get it, not to sign in", async () => {
    const run = vi.fn();
    const readiness = (agyInstalled: boolean) => ({ agyInstalled, items: [{ id: "agy", state: "missing" }] }) as never;
    const api = (agyInstalled: boolean) => ({ setup: { readiness: async () => readiness(agyInstalled) }, analysis: { run } });
    expect(await readCareerFiles(api(false))).toBe("not-installed");
    expect(await readCareerFiles(api(true))).toBe("signed-out");
    expect(run).not.toHaveBeenCalled();
    const line = renderToStaticMarkup(createElement(SignInFirst, { state: "not-installed", onSignIn: () => undefined }));
    expect(line).not.toContain("Sign in");
    expect(line).toContain("Get Agy from Google</button>");
  });
});

describe("answer boxes", () => {
  it("are announced with their question on About you", () => {
    const question = { id: "q1", kind: "skill", text: "Where have you used Kubernetes?", why: "A posting asks for it.", options: [] } as never;
    const html = renderToStaticMarkup(createElement(QuestionRow, { question, onDone: () => undefined }));
    expect(html).toContain('id="pq-q1"');
    expect(html).toContain('aria-labelledby="pq-q1"');
    expect(html).not.toContain('aria-label="Your answer"');
  });

  it("are announced with their question on a job's form", () => {
    const html = renderToStaticMarkup(createElement(FormFactEditor, { jobId: "j", question: { id: "a", label: "Which team do you want to join?" } as never, answer: { id: "a", decision: "skip" } as never, disabled: false }));
    expect(html).toContain('aria-label="Which team do you want to join?"');
  });
});
