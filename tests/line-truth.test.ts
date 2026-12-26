import { describe, expect, it } from "vitest";
import { truthFailures, type TruthLine } from "../electron/line-truth";
import type { EvidenceSnapshot } from "../src/shared/schemas";

// A made-up nurse educator turned software trainer. Each case is the shape of one found in real drafts (#515).
const row = (evidenceId: string, claim: string, more: Record<string, unknown> = {}) => ({
  evidenceId, claim, scope: "", employer: null, project: "", year: "2026", startYear: 2026, endYear: 2026, isOngoing: false, recencyBand: "recent",
  eligibility: "eligible", sourcePath: "context/a.md", sourceFamily: "a", ...more,
});
const past = { year: "2019", startYear: 2019, endYear: 2019, recencyBand: "foundation", employer: "Brightwater Clinic" };
const now = { year: "2024-present", startYear: 2024, isOngoing: true, recencyBand: "current", employer: "Larkfield Software" };
const snapshot = {
  jobId: "harborline-trainer", generatedAt: "2026-06-01T00:00:00.000Z",
  canonicalResume: {
    headerLines: ["**ROBIN VALE**"], educationLines: [], originalSkillsLines: ["**Tools:** Excel, Moodle"],
    employers: [
      { name: "Larkfield Software", title: "Training Specialist", dateRange: "Jan 2024 - Present", protectedLines: ["Larkfield Software"], originalBullets: ["Led onboarding webinars for 40 new hospital customers.", "Wrote setup guides for the scheduling product."] },
      { name: "Brightwater Clinic", title: "Nurse Educator", dateRange: "2018 - 2020", protectedLines: ["Brightwater Clinic"], originalBullets: ["Taught infection control classes to ward staff."] },
    ],
  },
  evidenceRows: [
    row("job:harborline-trainer:original-jd", "# Trainer - Harborline\n\nYou will use Tableau, meet SLA targets and lead needs assessments.", { eligibility: "eligible" }),
    row("context:needs", "Joined needs assessment sessions with the sales director and hospital buyers.", { ...now, scope: "Alongside the sales director, not run alone." }),
    row("context:webinars", "Led onboarding webinars for hospital customers.", now),
    row("context:tableau", "Built Tableau dashboards of webinar attendance.", now),
    row("context:chatbot", "Tested a chatbot prototype for patient questions on my own laptop.", { ...now, scope: "Exploration only; not production." }),
    row("context:voiceflow", "Tested VoiceFlow for a possible assistant.", now),
    row("context:setup", "Set up the scheduling product end to end with each new hospital.", now),
    row("context:lms", "Moved the trainers' files into an LMS and wrote LookerML views.", now),
    row("context:moodle", "Maintained Moodle courses for ward staff.", past),
    row("context:forecast", "Integrated forecast model results with the staffing sheet.", { ...past, scope: "Do not infer model ownership." }),
  ],
} as unknown as EvidenceSnapshot;
const baseLetter = ["I have learned that I do my best work when I can see a class through from start to finish."];
const check = (text: string, more: Partial<TruthLine> = {}) => truthFailures([{ text, kind: "sentence", evidenceIds: [], ...more }], { snapshot, baseLetter }).map((failure) => failure.message);
const bullet = (text: string, employer = "Larkfield Software", evidenceIds: string[] = []) => check(text, { kind: "bullet", employer, evidenceIds });

describe("untrue lines warn (#515)", () => {
  it.each([
    ["taking the lead of work the person joined", () => bullet("Led needs assessment sessions alongside the sales director.", undefined, ["context:needs"]), /upgrades ownership.*needs assessment/],
    ["owning it in a letter", () => check("I moved to Larkfield Software to own needs assessment sessions, and to teach."), /upgrades ownership/],
    ["making what the note says they did not make", () => check("At Brightwater Clinic I spent my days building forecast models."), /upgrades ownership/],
    ["a term of the posting nothing shows", () => bullet("Answered hospital questions to meet SLA targets."), /SLA/],
    ["a number nothing shows", () => bullet("Led onboarding webinars for 90 new hospital customers."), /`90`/],
    ["a tool only another employer's record shows", () => bullet("Built Tableau dashboards of class attendance.", "Brightwater Clinic"), /Tableau/],
    ["a tool written like an ordinary word", () => bullet("Loaded webinar attendance into Snowflake for hospital customers."), /mention: Snowflake\./],
    ["the same in a letter", () => check("At Larkfield Software I kept the trainers' contacts in Salesforce."), /mention: Salesforce\./],
    ["a skill nothing shows", () => check("**Tools:** Excel, Kubernetes", { kind: "skills" }), /Kubernetes/],
    ["past work told as now", () => check("I maintain Moodle courses for ward staff."), /ongoing evidence/],
    ["today's tool at the career's start", () => check("I started my career building Tableau dashboards for ward staff."), /start of the career: Tableau/],
    ["shipped, when it was only tried", () => check("I spent the spring shipping a chatbot prototype for patient questions."), /shipped/],
    ["deployed, when it was only tried", () => bullet("Designed and deployed chatbot prototypes for patient questions."), /only show as tried: chatbot prototypes/],
    ["a tool only tried, told as built for customers", () => bullet("Built training assistants in VoiceFlow for hospital customers."), /only show as tried: VoiceFlow/],
    ["a named tool beside an activity", () => check("**Teaching:** Zendesk Reporting, Webinar Coordination", { kind: "skills" }), /resume: Zendesk Reporting\.$/],
    ["an abbreviation no record has", () => check("**Teaching:** SLA Management", { kind: "skills" }), /SLA Management/],
    ["a history with the company", () => check("Having followed Harborline's mission for years, I would be glad to join."), /history with the company/],
    ["a title nobody gave", () => check("As Senior Learning Architect at Larkfield Software, I have taught hospital customers."), /Senior Learning Architect/],
  ])("%s", (_, run, message) => { const found = run(); expect(found).toHaveLength(1); expect(found[0]).toMatch(message); });
});

describe("a warning says what it is about, so the person sees only what they can look up (#515)", () => {
  const kind = (text: string, more: Partial<TruthLine> = {}) => truthFailures([{ text, kind: "sentence", evidenceIds: [], ...more }], { snapshot, baseLetter })[0]?.kind;
  it.each([
    ["number", "Led onboarding webinars for 90 new hospital customers.", { kind: "bullet", employer: "Larkfield Software" }],
    ["tool", "**Tools:** Excel, Kubernetes", { kind: "skills" }],
    ["title", "As Senior Learning Architect at Larkfield Software, I have taught hospital customers.", {}],
    ["lead", "I moved to Larkfield Software to own needs assessment sessions, and to teach.", {}],
    ["wording", "At Brightwater Clinic I spent my days building forecast models.", {}],
    ["wording", "I maintain Moodle courses for ward staff.", {}],
    ["wording", "I spent the spring shipping a chatbot prototype for patient questions.", {}],
    ["wording", "Having followed Harborline's mission for years, I would be glad to join.", {}],
    ["number", "Having followed Harborline's mission for years, I taught 90 hospital customers.", {}],
  ] as Array<[string, string, Partial<TruthLine>]>)("%s: %s", (wanted, text, more) => expect(kind(text, more)).toBe(wanted));
});

describe("true lines stay quiet, however they are cited (#515)", () => {
  it.each([
    ["no row cited", () => bullet("Led onboarding webinars for hospital customers.")],
    ["the wrong row cited", () => bullet("Built Tableau dashboards of webinar attendance.", undefined, ["context:moodle"])],
    ["a base resume line word for word", () => bullet("Led onboarding webinars for 40 new hospital customers.")],
    ["a base letter sentence word for word", () => check(baseLetter[0]!)],
    ["ownership as a figure of speech", () => check("I do my best work where I can take real ownership of a problem.")],
    ["a wish", () => check("I want to lead needs assessments and help more hospitals.")],
    ["the job applied for", () => check("I am applying for the Trainer role at Harborline because of your SLA work.")],
    ["about the company", () => check("Harborline's Tableau team sets the pace for the field.")],
    ["present work with a current record", () => check("I build Tableau dashboards of webinar attendance.")],
    ["using a model's results is not making the model", () => bullet("Built staffing sheets, integrating forecast model results for the wards.", "Brightwater Clinic")],
    ["owning what the record did end to end", () => bullet("Trained new hospitals, owning end-to-end setup of the scheduling product.")],
    ["owning problems, as a way of working", () => check("When something breaks, I own the problem and stay with it.")],
    ["an adjective that looks like leading", () => check("Teaching wards pushed me to learn both patience and direct needs assessment talk.")],
    ["praise for the company's field", () => check("Having taught ward staff, I appreciate what SLA targets do for a hospital.")],
    ["an abbreviation spelled out", () => check("At Larkfield Software I moved the trainers' files into a Learning Management System (LMS).")],
    ["an everyday word that is also a tool", () => bullet("Set access rules for ward staff and helped them excel at webinars.")],
    ["a tool under its other spelling", () => bullet("Built Tableau Desktop dashboards of webinar attendance.")],
    ["a tool's name a letter or two off", () => bullet("Wrote LookML views of webinar attendance.")],
    ["work the records do not call a trial", () => bullet("Launched onboarding webinars for hospital customers.")],
    ["an activity told in ordinary words", () => check("**Teaching:** Webinar Planning, Needs Elicitation, Patient Feedback Collection", { kind: "skills" })],
    ["a plain activity word in the skills", () => check("**Teaching:** Webinar Coordination, Moodle", { kind: "skills" })],
  ])("%s", (_, run) => { expect(run()).toEqual([]); });

  it("asks only about tools and numbers in a line the person wrote", () => {
    expect(check("I own needs assessment sessions.", { byHand: true })).toEqual([]);
    expect(check("I run Kubernetes and SAP for 70 hospitals.", { byHand: true })[0]).toMatch(/SAP.*`70`/);
  });
});
