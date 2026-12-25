// #576 and U210: first setup shows Agy's screen for the sign-in, ticks only what is done, and says what Agy is.
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { artifactPrefixFrom, setupShell, setupSteps } from "../src/shared/first-setup";
import { readinessSchema } from "../src/shared/readiness";
import { artifactPrefixFor } from "../src/shared/candidates";
import { candidateProfileCreateSchema, candidateProfileSchema } from "../src/shared/schemas";
import { classifyApplicationArtifact } from "../electron/application-artifacts";
import { resumeFileIn } from "../electron/application-validation";
import { backupName } from "../electron/pdf-file-actions";
import { FirstSetup } from "../src/renderer/FirstSetup";

const shell = (overrides = {}) => setupShell({ needsSetup: true, candidates: false, jobCount: 0, signingIn: false, panelOpen: true, onProfile: false, ...overrides });
const steps = (overrides = {}) => setupSteps({ hasProfile: true, resumeDone: true, reviewing: false, agyDone: false, agyLater: false, ...overrides });

describe("Agy's screen during setup", () => {
  it("shows while the user signs in, whatever the saved panel state is, and has nothing to open it otherwise", () => {
    expect(shell({ signingIn: true, panelOpen: false })).toEqual({ firstRun: true, page: true, signIn: true, panel: true });
    expect(shell()).toEqual({ firstRun: true, page: true, signIn: false, panel: false });
    // Setup needed again by someone who has jobs: the sidebar and their panel stay.
    expect(shell({ jobCount: 3 })).toMatchObject({ firstRun: false, signIn: false, panel: true });
    expect(shell({ needsSetup: false, signingIn: true, panelOpen: false }).panel).toBe(false);
  });

  it("the app draws the panel from that answer, never hiding it because setup is unfinished", () => {
    const app = readFileSync("src/renderer/App.tsx", "utf8");
    expect(app).toContain("visible={setupView.panel} signIn={setupView.signIn}");
    // Deleted applications count as use, so deleting every job doesn't bring first setup back (#666).
    expect(app).toMatch(/jobsOnRecord = workspace\.jobCount \+ deletedJobs\.length/);
    expect(app).toContain("jobCount: jobsOnRecord,");
    expect(app).not.toMatch(/visible=\{[^}]*!needsSetup/);
    // Agy's own screen, not the chat, is what the sign-in happens on.
    expect(readFileSync("src/renderer/TerminalPanel.tsx", "utf8")).toContain('const showConsole = signIn || viewMode === "console";');
  });
});

describe("a user with jobs whose resume went missing", () => {
  it("keeps every page, and finds setup on Profile, in both editions", () => {
    for (const candidates of [false, true]) {
      expect(shell({ candidates, jobCount: 3 }).page).toBe(false);
      expect(shell({ candidates, jobCount: 3, onProfile: true }).page).toBe(true);
      expect(shell({ candidates, jobCount: 0 }).page).toBe(true);
      expect(shell({ candidates, needsSetup: false, onProfile: true }).page).toBe(false);
    }
    const app = readFileSync("src/renderer/App.tsx", "utf8");
    expect(app).toContain("{setupView.page ? FEATURES.candidates ? <CandidateResumeCard");
    expect(app).not.toContain("{needsSetup ?");
  });
});

describe("which step is open", () => {
  it("goes resume, Agy, first job; skipping Agy opens the job step", () => {
    expect(steps({ resumeDone: false })).toEqual({ open: "resume", resumeDone: false });
    expect(steps({ hasProfile: false })).toEqual({ open: "resume", resumeDone: false });
    expect(steps({ reviewing: true }).open).toBe("resume");
    expect(steps().open).toBe("agy");
    expect(steps({ agyLater: true }).open).toBe("job");
    expect(steps({ agyDone: true }).open).toBe("job");
  });
});

describe("the setup page", () => {
  const profile = candidateProfileSchema.parse({ schemaVersion: 1, identity: { fullName: "Alex Morgan", artifactPrefix: "Alex_Morgan" }, sources: { baseResumePath: "resumes/a.md" }, career: {}, preferences: { resume: {}, coverLetter: {} }, truth: {}, updatedAt: "2026-11-04T00:00:00.000Z" });
  const item = (id: string, state: string) => ({ id, level: "required", state, action: id, path: null, title: id, detail: "", improves: "" });
  const page = (agy: string, extra = {}, signingIn = false) => {
    const readiness = readinessSchema.parse({ ready: false, blocker: null, done: 1, total: 2, items: [item("resume", "done"), item("agy", agy)], resume: { name: "Alex Morgan", jobs: [{ title: "Line Cook", detail: "Harbor Grill, Salem · 2021 – 2024" }], skills: "Food safety", education: "Salem High School", missing: null }, ...extra });
    return renderToStaticMarkup(createElement(FirstSetup, { profile, readiness, hasJobs: false, signingIn, onSigningIn: () => {}, onChooseResume: async () => {}, onProfile: async () => {}, onRefresh: async () => null, onAddJob: () => {} }));
  };
  const ticks = (html: string) => html.match(/✓/g)?.length ?? 0;

  it("says what Agy is and whose account it needs, and ticks only the resume", () => {
    const html = page("missing");
    expect(html).toContain("Agy is the AI that writes your resumes and letters.");
    expect(html).toContain("sign in with a Google account");
    expect(ticks(html)).toBe(1);
  });
  it("gives the directions while Agy's screen is open", () => {
    expect(page("missing", {}, true)).toContain("Continue with Google");
  });
  it("gets a missing Agy from Google with one button, in words with no computer terms (#646)", () => {
    const html = page("missing", { agyInstalled: false });
    expect(html).toContain("Get Agy from Google</button>");
    expect(html).toContain("https://antigravity.google/terms");
    expect(html).not.toMatch(/PATH|CLI|terminal/);
    const waiting = page("missing", { agyInstalled: false, agyInstalling: true });
    expect(waiting).toContain("This can take a few minutes");
    expect(waiting).toMatch(/<button[^>]*disabled=""[^>]*>Getting Agy…/);
  });
  it("says before the sign-in what Google may do with the text, and how to turn it off (#646)", () => {
    expect(page("missing")).toMatch(/Google may use what Agy reads.*\/config.*Enable Telemetry/);
  });
  it("opens the skills typed earlier for editing, and shows what the file itself says as text (#598)", () => {
    const readiness = readinessSchema.parse({ ready: true, blocker: null, done: 1, total: 2, items: [item("resume", "done"), item("agy", "missing")], resume: { name: "Alex Morgan", jobs: [], skills: "Food safty", education: "Salem High School", missing: null, typed: { skills: "Food safty" } } });
    // No profile yet, so the resume step is the open one, as after pressing Change.
    const html = renderToStaticMarkup(createElement(FirstSetup, { profile: null, readiness, hasJobs: false, signingIn: false, onSigningIn: () => {}, onChooseResume: async () => {}, onProfile: async () => {}, onRefresh: async () => null, onAddJob: () => {} }));
    expect(html).toMatch(/<textarea id="setup-edit-skills"[^>]*>Food safty<\/textarea>/);
    expect(html).not.toContain("<dt>Skills</dt>");
    expect(html).toContain("<dt>Education</dt><dd>Salem High School</dd>");
  });
  it("ticks Agy only once it is signed in", () => {
    const html = page("done");
    expect(ticks(html)).toBe(2);
    expect(html).toContain("Signed in to Agy");
    expect(html).toContain("Add a job");
  });
});

describe("the start of file names", () => {
  it("comes from any name", () => {
    expect(artifactPrefixFrom("Zoë O'Brien-Núñez")).toBe("Zoe_OBrien_Nunez");
    expect(artifactPrefixFrom("Łukasz Wójcik")).toBe("Lukasz_Wojcik");
    expect(artifactPrefixFrom("Øystein Bjørnæs")).toBe("Oystein_Bjornaes");
    expect(artifactPrefixFrom("Đặng Thị Hương")).toBe("Dang_Thi_Huong");
    expect(artifactPrefixFrom("李小龙")).toBe("李小龙");
    expect(artifactPrefixFrom("Андрей Ёлкин")).toBe("Андрей_Ёлкин");
    expect(artifactPrefixFrom("प्रिया शर्मा")).toBe("प्रिया_शर्मा");
    expect(artifactPrefixFrom("김민준")).toBe("김민준");
    expect(artifactPrefixFrom("…")).toBe("My");
    expect(artifactPrefixFor("Łukasz Wójcik")).toBe("Lukasz_Wojcik");
    expect(artifactPrefixFor("李小龙")).toBe("李小龙");
  });
  it("is accepted by the profile, and the job's files are found and backed up under it", () => {
    for (const [name, prefix] of [["Łukasz Wójcik", "Lukasz_Wojcik"], ["Андрей Ёлкин", "Андрей_Ёлкин"], ["प्रिया शर्मा", "प्रिया_शर्मा"], ["محمد علي", "محمد_علي"]] as const) {
      expect(artifactPrefixFrom(name)).toBe(prefix);
      expect(candidateProfileCreateSchema.parse({ fullName: name, artifactPrefix: prefix }).artifactPrefix).toBe(prefix);
      const file = `${prefix}_Northstar_Resume.md`;
      expect(resumeFileIn(["evaluation.md", file], prefix)).toBe(file);
      expect(resumeFileIn([file], null)).toBe(file);
      expect(classifyApplicationArtifact(file)).toBe("resume");
      expect(backupName(prefix)).toContain(`${prefix}_JobSensei`);
    }
    for (const bad of ["../x", "a/b", "_a", "a b", ""]) expect(candidateProfileCreateSchema.safeParse({ fullName: "A", artifactPrefix: bad }).success, bad).toBe(false);
  });
});
