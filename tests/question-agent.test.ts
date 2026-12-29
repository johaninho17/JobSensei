import { readFileSync } from "node:fs";
import { chmod, mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { QuestionAgent, SEND_BACK, answerStyle, answersInFirstSentence, buildQuestionPrompt, checkAnswers, letterBody, offTopicSentences, parseAnswerReply, questionSets, sharedLine, voiceAllowed } from "../electron/question-agent";
import { headlessAgy, type AgyRunner } from "../electron/headless-agy";
import type { ApplicationQuestion } from "../electron/application-questions";
import type { EvidenceSnapshot } from "../src/shared/schemas";

const JOB = "northstar-support-analyst";
const ROWS = [
  { evidenceId: "context:work:imports", claim: "Fixed a stalled customer data import by finding a bad date column and writing the fix guide.", scope: "One customer.", employer: "Northstar Labs", timeline: "2024", eligibility: "eligible" },
  { evidenceId: "context:work:sql", claim: "Wrote SQL reports for the support team.", scope: "Reporting only.", employer: "Northstar Labs", timeline: "2023", eligibility: "eligible" },
];
const STORY_BANK = "# Story Bank\n\n## S1 · Fixed a stalled customer import\n- Themes: ownership\n- Evidence: context:work:imports\n- Cues: import kept failing · found the column · wrote the guide\n- Framing limit: one customer\n";
const QUESTIONS: ApplicationQuestion[] = [
  { id: "q:1", label: "Tell us about a customer outcome you delivered. What did you do?", wordLimit: null, writeYourself: false, required: true },
  { id: "q:2", label: "What tool did you teach yourself last? [100 words max. Please write this one yourself.]", wordLimit: 100, writeYourself: true, required: true },
  { id: "q:3", label: "(In 2-3 sentences) What about Northstar's mission makes you want to work here?", wordLimit: 75, sentenceLimit: 3, writeYourself: false, required: true },
];
const POSTING = "# Support Analyst\n**Source:** https://careers.example.com/northstar/1\n\n## About us\nNorthstar helps small clinics keep patient records clean.\n\n## Apply for this job\nFirst Name\n";
const GOOD = "A customer's data import kept failing, so I traced it to a bad date column, fixed it with them, and wrote the fix guide so support could repeat it.";

async function workspace() {
  const root = await mkdtemp(join(tmpdir(), "sensei-questions-"));
  const write = async (path: string, content: string) => { await mkdir(dirname(join(root, path)), { recursive: true }); await writeFile(join(root, path), content); };
  await write("profile/story_bank.md", STORY_BANK);
  await write("profile/interview_voice.md", "# Interview Voice\n## Phrases I use\n- \"make sure the customer can actually use it\"\n");
  await write(`jobs/${JOB}/original_jd.md`, POSTING);
  await write(`jobs/${JOB}/cover_letter.md`, "**ALEX MORGAN**\nalex@example.com\n\nDear Hiring Team,\n\nI fix data problems for customers.\n\nSincerely,\nAlex Morgan\n");
  await write(`jobs/${JOB}/.sensei/application_context.json`, JSON.stringify({ job: { company: "Northstar Labs", title: "Support Analyst" }, evidenceRows: ROWS, styleRules: ["Plain and warm."] }));
  await write(`jobs/${JOB}/.sensei/evidence_snapshot.json`, JSON.stringify({ jobId: JOB, evidenceRows: ROWS }));
  return root;
}

describe("background question answers", () => {
  it("builds one self-contained prompt: decide first, answer by kind, with the posting, letter, evidence, and limits, and no file paths", () => {
    const prompt = buildQuestionPrompt({ company: "Northstar Labs", title: "Support Analyst", questions: [...QUESTIONS, { id: "q:4", label: "Who referred you?", wordLimit: null, writeYourself: false, required: true, force: true }], evidenceRows: ROWS, styleRules: ["Plain and warm."], stories: [{ id: "S1", title: "Fixed a stalled customer import", themes: [], evidenceIds: ["context:work:imports"], cues: ["found the column"], framingLimit: "one customer" }], phrases: [], posting: POSTING, coverLetter: "I fix data problems for customers." });
    expect(prompt).toContain("context:work:imports: Fixed a stalled customer data import");
    expect(prompt).toContain("S1 · Fixed a stalled customer import");
    expect(prompt).toMatch(/## 1\. Decide, for each question[\s\S]*skip: it is logistics/);
    expect(prompt).toMatch(/## 0\. Answer the question\n- The first sentence answers the question/);
    expect(prompt).toMatch(/experience \(.*general by default[^\n]*only when the question asks for an example/);
    expect(prompt).toMatch(/motivation \(why us[^\n]*the company at a human level[^\n]*two or three things the candidate would bring[^\n]*No story or project/);
    expect(prompt).toMatch(/Question sets:[^\n]*one story across the set[^\n]*`continues`/);
    expect(prompt).toMatch(/Variety: outside a set, use a different story/);
    expect(prompt).toContain("Northstar helps small clinics keep patient records clean.");
    expect(prompt).not.toContain("First Name");
    expect(prompt).toContain("I fix data problems for customers.");
    expect(prompt).toContain("q:1: Tell us about a customer outcome you delivered. What did you do?\n  Length: as short as the question needs (no minimum).");
    expect(prompt).not.toMatch(/\d+[–-]\d+ words|at least \d+ words/);
    expect(prompt).toContain("at most 100 words, and shorter when the question needs less");
    expect(prompt).toContain("at most 3 sentences, each under 25 words");
    expect(prompt).toMatch(/q:4: Who referred you\?\n.*\n  The candidate asked for this one/);
    expect(prompt).toMatch(/Never mention evidence, records, files/);
    expect(prompt).toMatch(/Never invent a client, deal, metric/);
    expect(prompt).not.toMatch(/\/Users\/|jobs\/|\.sensei|\.md\b/);
  });

  it("checks answers: write-yourself drafts are removed; limits, sentences, filler, file talk, unrecorded results, banned phrases, unknown IDs, and grounding are flagged", () => {
    const snapshot = { jobId: JOB, evidenceRows: ROWS } as unknown as EvidenceSnapshot;
    const rows = new Map(ROWS.map((row) => [row.evidenceId, `${row.claim} ${row.scope}`] as const));
    const context = { evidenceIds: new Set(ROWS.map((row) => row.evidenceId)), stories: [{ id: "S1", title: "", themes: [], evidenceIds: ["context:work:imports"], cues: [], framingLimit: "" }], snapshot, rows };
    const [good, yourself] = checkAnswers(QUESTIONS, [
      { id: "q:1", decision: "answer", kind: "experience", reason: null, text: GOOD, notes: [], evidenceIds: ["context:work:imports"], storyIds: ["S1"] },
      { id: "q:2", decision: "answer", kind: "experience", reason: null, text: "A draft the employer asked not to get.", notes: ["SQL reports you learned fast"], evidenceIds: [], storyIds: [] },
    ], context);
    expect(good!.issues).toEqual([]);
    expect(yourself).toMatchObject({ decision: "notes", text: null, notes: ["SQL reports you learned fast"] });
    expect(yourself!.issues[0]).toMatch(/write it yourself/);
    const [bad] = checkAnswers([QUESTIONS[0]!], [{ id: "q:1", decision: "answer", kind: "experience", reason: null, text: `${"word ".repeat(260)} I set up AWS and ServiceNow for them. I am excited to apply`, notes: [], evidenceIds: ["context:work:imports", "context:work:nope"], storyIds: ["S9"] }], context);
    const issues = bad!.issues.join(" | ");
    expect(issues).not.toMatch(/words; the limit is/);
    expect(issues).toMatch(/sentence runs \d+ words/);
    expect(issues).toMatch(/Cites context:work:nope, S9/);
    expect(issues).toMatch(/AWS|ServiceNow/);
    expect(issues).toMatch(/Uses the phrase "i am excited to apply"/i);
    const [padded] = checkAnswers([QUESTIONS[2]!], [{ id: "q:3", decision: "answer", kind: "experience", reason: null, text: "I wrote SQL reports for the support team. They were used every week. The team successfully tracked tickets. That led to faster replies. The evidence shows more.", notes: [], evidenceIds: ["context:work:sql"], storyIds: [] }], context);
    const paddedIssues = padded!.issues.join(" | ");
    expect(paddedIssues).toMatch(/5 sentences; the question asks for at most 3/);
    expect(paddedIssues).toMatch(/filler \("successfully"\)/);
    expect(paddedIssues).toMatch(/Talks about your files \("The evidence"\)/i);
    expect(paddedIssues).toMatch(/States a result \("led to/);
    const [goal] = checkAnswers([QUESTIONS[2]!], [{ id: "q:3", decision: "answer", kind: "motivation", reason: null, text: "I want my work to help clinics reduce errors. I would bring the SQL reports I write for support teams.", notes: [], evidenceIds: ["context:work:sql"], storyIds: [] }], context);
    expect(goal!.issues).toEqual([]);
    const [skipped] = checkAnswers([{ ...QUESTIONS[2]!, force: true }], [{ id: "q:3", decision: "skip", kind: "motivation", reason: "Nothing real connects to this mission.", text: null, notes: [], evidenceIds: [], storyIds: [] }], context);
    expect(skipped).toMatchObject({ decision: "skip", text: null, reason: "Nothing real connects to this mission." });
    expect(skipped!.issues[0]).toMatch(/Skipped even though you asked/);
    expect(parseAnswerReply("```json\n{\"answers\":[{\"id\":\"q:1\",\"text\":\"x\",\"notes\":[],\"evidenceIds\":[],\"storyIds\":[]}]}\n```")[0]).toMatchObject({ text: "x", decision: "answer", kind: "other" });
    expect(letterBody("**ALEX**\nalex@example.com\n\nDear Team,\n\nOne.\n\nTwo.\n\nSincerely,\nAlex\n")).toBe("One.\n\nTwo.");
  });

  it("answers pasted questions in the background and saves the answers file and state", async () => {
    const root = await workspace();
    const prompts: string[] = [];
    const runner: AgyRunner = async (prompt) => {
      prompts.push(prompt);
      return { conversationId: "conv-1", response: JSON.stringify({ answers: [{ id: "q:1", text: GOOD, notes: [], evidenceIds: ["context:work:imports"], storyIds: ["S1"] }] }) };
    };
    const updates: string[] = [];
    const agent = new QuestionAgent({ workspace: () => root, runner: async () => runner, onUpdate: (_job, state) => updates.push(state.status) });
    await agent.ask(JOB, "Tell us about a customer outcome you delivered. What did you do?");
    const state = await agent.get(JOB);
    expect(updates).toEqual(["answering", "done"]);
    expect(state).toMatchObject({ status: "done", source: "pasted", conversationId: "conv-1" });
    expect(state!.answers[0]).toMatchObject({ id: "q:1", issues: [] });
    expect(await readFile(join(root, "jobs", JOB, "application_answers.md"), "utf8")).toContain("### Tell us about a customer outcome you delivered.");
    // A second paste keeps the first answer and reuses the conversation.
    await agent.ask(JOB, "Describe a time you learned a tool fast.");
    const after = await agent.get(JOB);
    expect(after!.questions.map((question) => question.id)).toEqual(["q:1", "q:2"]);
    expect(after!.answers.find((answer) => answer.id === "q:1")!.text).toBe(GOOD);
    expect(prompts[1]).not.toContain("customer outcome you delivered");
    // A fact is never listed and never sent to Agy (#823), whether pasted alone or among questions that need writing.
    await expect(agent.ask(JOB, "How did you find this job posting?")).rejects.toThrow(/Nothing here needs writing/);
    await agent.ask(JOB, "Where are you located?\nDescribe a launch you owned.");
    expect(prompts).toHaveLength(3);
    expect(prompts[2]).toContain("Describe a launch you owned.");
    expect(prompts.join("\n")).not.toMatch(/Where are you located|find this job posting/);
    expect((await agent.get(JOB))!.questions.map((question) => question.label)).not.toContain("Where are you located?");
  });

  it("leaves out facts saved before, so such a job has no question and no Questions tab", async () => {
    const root = await workspace();
    const question = { id: "q:1", label: "Where are you located?", wordLimit: null, writeYourself: false, required: true, logistics: true };
    await writeFile(join(root, "jobs", JOB, ".sensei", "application_questions.json"), JSON.stringify({ source: "posting", sourceUrl: null, status: "done", questions: [question, { ...question, id: "q:2", label: "Team size", logistics: true, options: ["1", "2"] }], answers: [{ id: "q:1", text: "Denver", decision: "answer", source: "profile" }], message: "Only form questions", startedAt: null, finishedAt: null, durationSeconds: 0, conversationId: null }));
    const agent = new QuestionAgent({ workspace: () => root, runner: async () => { throw new Error("no"); } });
    expect(await agent.get(JOB)).toMatchObject({ status: "none", questions: [], answers: [], message: null });
    const page = readFileSync("src/renderer/JobWorkspace.tsx", "utf8");
    expect(page).toContain('label: hasQuestions ? "Questions" : "Add a question"');
    expect(page).toContain('...(hasQuestions ? {} : { more: "Paste one from the application form" })');
  });

  it("does nothing beyond a note for links whose form can't be read, and never calls Agy", async () => {
    const root = await workspace();
    let called = false;
    const agent = new QuestionAgent({ workspace: () => root, runner: async () => { called = true; throw new Error("no"); } });
    await agent.auto(JOB);
    expect(await agent.get(JOB)).toMatchObject({ status: "none", message: expect.stringMatching(/doesn't show its application questions/) });
    expect(called).toBe(false);
  });

  it("runs headless Agy with the app's Agy home and reads its JSON reply", async () => {
    if (process.platform === "win32") return;
    const dir = await mkdtemp(join(tmpdir(), "sensei-fake-agy-"));
    const fake = join(dir, "agy");
    await writeFile(fake, `#!/bin/sh\necho "{\\"status\\":\\"SUCCESS\\",\\"conversation_id\\":\\"c-9\\",\\"response\\":\\"{\\\\\\"answers\\\\\\":[]}\\",\\"home\\":\\"$HOME\\"}"\n`);
    await chmod(fake, 0o755);
    const reply = await headlessAgy({ task: "answers", jsonSchema: "{}", agyPath: fake, agyHome: join(dir, "home"), cwd: dir })("prompt", { conversationId: null });
    expect(reply).toEqual({ response: "{\"answers\":[]}", conversationId: "c-9" });
  });
});

// U173 (#460): answers answer the question, are general by default, keep a story inside its set, and keep why-us on the company.
describe("answers that answer the question", () => {
  const q = (id: string, label: string): ApplicationQuestion => ({ id, label, wordLimit: null, writeYourself: false, required: true });
  const a = (id: string, kind: "experience" | "motivation" | "approach" | "other", text: string, storyIds: string[] = [], continues: string | null = null) => ({ id, decision: "answer" as const, kind, reason: null, text, notes: [], evidenceIds: ["context:work:a"], storyIds, continues });
  const story = (id: string) => ({ id, title: id, themes: [], evidenceIds: ["context:work:a"], cues: [], framingLimit: "" });

  // A fictional support engineer.
  const support = { evidenceIds: new Set(["context:work:a"]), stories: [story("S1"), story("S2")], snapshot: null, postingTerms: ["Kubernetes", "Postgres", "Datadog"] };

  it("puts the candidate's answer structure in the prompt", () => {
    const prompt = buildQuestionPrompt({ company: "Harbor Cloud", title: "Support Engineer", questions: [q("q:1", "How do you handle an escalation?"), q("q:2", "Why Harbor Cloud?")], evidenceRows: [], styleRules: [], stories: [], phrases: ["\"get the customer unblocked first\""], structure: ["Point first, then one example."] });
    expect(prompt).toMatch(/## How the candidate structures answers\n- Point first, then one example\./);
    expect(prompt).toContain("get the customer unblocked first");
  });

  it("reads `continues` and groups a set from it", () => {
    expect(parseAnswerReply(JSON.stringify({ answers: [{ id: "q:3", text: "x", continues: "q:2" }] }))[0]!.continues).toBe("q:2");
    expect([...questionSets([{ id: "q:2" }, { id: "q:3", continues: "q:2" }, { id: "q:4", continues: "q:3" }, { id: "q:5" }])]).toEqual([["q:2", "q:2"], ["q:3", "q:2"], ["q:4", "q:2"], ["q:5", "q:5"]]);
  });

  it("lets a problem → what you did → outcome set share one story, and flags the same story outside the set", () => {
    const questions = [q("q:1", "Tell us about a time a customer escalation went wrong."), q("q:2", "What did you do?"), q("q:3", "What was the outcome?"), q("q:4", "Describe a time you improved a support process.")];
    const [first, second, third, fourth] = checkAnswers(questions, [
      a("q:1", "experience", "A customer escalation went wrong when a release broke logins for a clinic group.", ["S1"]),
      a("q:2", "experience", "I rolled the release back and stayed on the call with their admin.", ["S1"], "q:1"),
      a("q:3", "experience", "Logins worked again the same afternoon.", ["S1"], "q:2"),
      a("q:4", "experience", "I improved our support process by writing the escalation runbook the team still uses.", ["S1"]),
    ], support);
    for (const answer of [first, second, third]) expect(answer!.issues).toEqual([]);
    expect(second!.continues).toBe("q:1");
    expect(fourth!.issues).toContain("Uses the same story as q:1; pick another that fits.");
  });

  it("flags a story reused from an earlier run on the same job", () => {
    const [answer] = checkAnswers([q("q:5", "Describe a time you improved a support process.")], [a("q:5", "experience", "I improved our support process with a shared runbook.", ["S2"])],
      { ...support, others: [{ ...a("q:1", "experience", "Earlier.", ["S2"]), words: 1, issues: [] }] });
    expect(answer!.issues).toContain("Uses the same story as q:1; pick another that fits.");
  });

  it("flags a why-us answer that tells a story or names the posting's tools, and passes one about the company and what they'd bring", () => {
    const why = q("q:1", "Why do you want to join Harbor Cloud?");
    const [storied] = checkAnswers([why], [a("q:1", "motivation", "I want to join Harbor Cloud because I once rebuilt a support queue for a clinic group.", ["S1"])], support);
    const [technical] = checkAnswers([why], [a("q:1", "motivation", "I want to join because your Kubernetes and Postgres platform is impressive.")], support);
    const [human] = checkAnswers([why], [a("q:1", "motivation", "I want to join a team that keeps small clinics online, because an outage there means patients wait. I'd bring calm escalations, clear write-ups, and a habit of fixing the cause.")], support);
    const flag = "Talks about a project or their product details; say what draws you and what you'd bring.";
    expect(storied!.issues).toContain(flag);
    expect(technical!.issues).toContain(flag);
    expect(human!.issues).toEqual([]);
  });

  // A fictional nurse.
  const nurse = { evidenceIds: new Set(["context:work:a"]), stories: [story("S1")], snapshot: null };

  it("flags a dated event when no example was asked for, but not when one was", () => {
    const [general] = checkAnswers([q("q:1", "How do you handle a patient handover?")], [a("q:1", "approach", "I handle a handover by walking the next nurse through each patient at the bedside. In March 2023 I started a checklist for it.")], nurse);
    expect(general!.issues).toContain("Tells a dated event; answer how you work instead.");
    const [example] = checkAnswers([q("q:1", "Tell us about a time you caught a medication error.")], [a("q:1", "experience", "I caught a medication error in 2023 when a dose didn't match the chart, so I paused it and called the doctor.", ["S1"])], nurse);
    expect(example!.issues).toEqual([]);
  });

  it("flags a first sentence that doesn't answer the question", () => {
    expect(answersInFirstSentence("How do you prioritise patients on a busy shift?", "I prioritise by how unstable each patient is.")).toBe(true);
    expect(answersInFirstSentence("How do you prioritise patients on a busy shift?", "Nursing has always been my calling. I sort by acuity.")).toBe(false);
    expect(answersInFirstSentence("Why?", "Anything.")).toBe(true);
    // A title, not a question, is never judged (#467).
    expect(answersInFirstSentence("Option B — Fast Leverage", "I build speed by turning repeat fixes into guides.")).toBe(true);
    expect(answersInFirstSentence("Provide any evidence of exceptional ability", "Nursing has always been my calling.")).toBe(false);
    const [answer] = checkAnswers([q("q:1", "How do you prioritise patients on a busy shift?")], [a("q:1", "approach", "Nursing has always been my calling. I sort by acuity and check the sickest first.")], nurse);
    expect(answer!.issues).toContain("Doesn't answer the question in its first sentence.");
  });
});

// U201: answers keep to the question. A fictional support analyst (Alex Morgan at Northstar Labs).
describe("answers keep to the question", () => {
  const q = (id: string, label: string, wordLimit: number | null = null): ApplicationQuestion => ({ id, label, wordLimit, writeYourself: false, required: true });
  const a = (id: string, kind: "experience" | "motivation" | "approach" | "other", text: string) => ({ id, decision: "answer" as const, kind, reason: null, text, notes: [], evidenceIds: ["context:work:sql"], storyIds: [] });
  const context = { evidenceIds: new Set(["context:work:sql"]), stories: [], snapshot: null, company: "Northstar Labs" };
  const persona = ["My career story: I moved from writing reports to talking with customers.", "Phrases I use: \"close the loop\".", "Avoid: \"synergy\", \"game-changer\".", "Closing: thank them simply and invite a conversation."];
  const phrases = ["\"close the loop with the customer\""];

  it("asks for no minimum and no word target unless the form states one", () => {
    const prompt = buildQuestionPrompt({ company: "Northstar Labs", title: "Support Analyst", questions: [q("q:1", "Do you have experience with SQL? If so, please specify."), q("q:2", "Why Northstar Labs? (150 words max)", 150)], evidenceRows: [], styleRules: [], stories: [], phrases: [] });
    expect(prompt).toContain("q:1: Do you have experience with SQL? If so, please specify.\n  Length: as short as the question needs (no minimum).");
    expect(prompt).toContain("Length: at most 150 words, and shorter when the question needs less.");
    expect(prompt).not.toMatch(/\b\d+\s*[–-]\s*\d+ words\b|at least \d+ words|minimum of \d+/i);
    const [long] = checkAnswers([q("q:1", "Do you have experience with SQL?")], [a("q:1", "experience", `Yes, I write SQL reports every week. ${"I write SQL reports for support. ".repeat(40)}`)], context);
    expect(long!.issues.join(" ")).not.toMatch(/the limit is/);
  });

  it("offers persona lines and phrases only to motivation and anything-else questions; letter closings never", () => {
    expect(voiceAllowed("Why do you want to join Northstar Labs?")).toBe(true);
    expect(voiceAllowed("Is there anything else you'd like us to know about you?")).toBe(true);
    expect(voiceAllowed("Do you have experience with SQL? If so, please specify.")).toBe(false);
    expect(answerStyle(persona)).toEqual({ avoid: [persona[2]], persona: [persona[0], persona[1]] });
    const technical = buildQuestionPrompt({ company: "Northstar Labs", title: "Support Analyst", questions: [q("q:1", "Do you have experience with SQL? If so, please specify.")], evidenceRows: [], styleRules: persona, stories: [], phrases });
    expect(technical).not.toContain("moved from writing reports");
    expect(technical).not.toContain("close the loop");
    expect(technical).toContain("Avoid: \"synergy\"");
    expect(technical).not.toContain("invite a conversation");
    const mixed = buildQuestionPrompt({ company: "Northstar Labs", title: "Support Analyst", questions: [q("q:1", "Do you have experience with SQL?"), q("q:2", "Is there anything else you'd like us to know?")], evidenceRows: [], styleRules: persona, stories: [], phrases });
    expect(mixed).toMatch(/q:1: Do you have experience with SQL\?\n  Length: [^\n]*\n- q:2/);
    expect(mixed).toMatch(/q:2: Is there anything else[^\n]*\n  Length: [^\n]*\n  Voice: may use at most one/);
    expect(mixed).toMatch(/## The candidate's own lines[^\n]*at most one per answer; never the same line in two answers[^\n]*\n- My career story/);
    expect(mixed).toContain("close the loop with the customer");
    expect(mixed).not.toContain("invite a conversation");
  });

  it("OFF_TOPIC: a padded answer that drifts into persona lines is sent back; one that stays on the question passes", () => {
    const question = q("q:1", "Do you have experience implementing reporting tools? If so, please specify.");
    const padded = "Yes, I implement reporting tools for support teams. I build SQL reports the team reads every week. Earlier in my career I wrote code in the background and chose to move into customer-facing roles. When something breaks, I dig in until it works.";
    expect(offTopicSentences(question.label, padded, "Northstar Labs")).toEqual(["Earlier in my career I wrote code in the background and chose to move into customer-facing roles.", "When something breaks, I dig in until it works."]);
    // Every drifting sentence is named, and generic words ("helping", "teams") don't keep a sentence on the question.
    const drift = "I want to join Northstar Labs because you help clinic teams keep patient records clean. Having moved from reporting into customer onboarding, I bridge the gap between teams. I also let AI handle repetitive steps while keeping my hands on helping debug.";
    expect(offTopicSentences("Why are you interested in joining Northstar Labs?", drift, "Northstar Labs", true)).toHaveLength(2);
    const [bad] = checkAnswers([question], [a("q:1", "experience", padded)], context);
    expect(bad!.issues.some((issue) => issue.startsWith(SEND_BACK.OFF_TOPIC))).toBe(true);
    const [good] = checkAnswers([question], [a("q:1", "experience", "Yes, I implement reporting tools for support teams. I build the SQL reports, check them with the team, and fix the queries when a number looks wrong.")], context);
    expect(good!.issues).toEqual([]);
    // A why-us answer's sentence on what the candidate would bring keeps to the question.
    const [why] = checkAnswers([q("q:2", "Why Northstar Labs?")], [a("q:2", "motivation", "I want to join Northstar Labs because clean clinic records mean patients wait less. I'd bring calm escalations, clear write-ups, and a habit of fixing the cause.")], context);
    expect(why!.issues).toEqual([]);
  });

  it("REPEATED_LINE: the same phrase in two answers of one job is sent back, including answers from an earlier run", () => {
    expect(sharedLine("I close the loop with the customer after a fix.", "After every ticket I close the loop with the customer.")).toMatch(/close the loop/);
    expect(sharedLine("I write SQL reports.", "I fix import errors.")).toBeNull();
    const questions = [q("q:1", "How do you handle a stuck ticket?"), q("q:2", "Is there anything else you'd like us to know?")];
    const [, second] = checkAnswers(questions, [
      a("q:1", "approach", "I handle a stuck ticket by finding the cause first, then I close the loop with the customer."),
      a("q:2", "other", "I like support work because I close the loop with the customer every time."),
    ], context);
    expect(second!.issues.find((issue) => issue.startsWith(SEND_BACK.REPEATED_LINE))).toMatch(/close the loop[^"]*" from q:1/);
    const earlier = { ...a("q:9", "other", "I always close the loop with the customer."), words: 8, issues: [] };
    const [again] = checkAnswers([questions[1]!], [a("q:2", "other", "I like support work because I close the loop with the customer every time.")], { ...context, others: [earlier] });
    expect(again!.issues.some((issue) => issue.startsWith(SEND_BACK.REPEATED_LINE))).toBe(true);
  });

  it("SIGN_OFF: a closing pleasantry in a form answer is sent back", () => {
    const [signed] = checkAnswers([q("q:1", "Is there anything else you'd like us to know?")], [a("q:1", "other", "I write SQL reports that support teams read every week. Thank you for your time, and I would welcome a conversation.")], context);
    expect(signed!.issues.find((issue) => issue.startsWith(SEND_BACK.SIGN_OFF))).toMatch(/Thank you for your time/);
  });

  it("sends a flagged answer back to Agy once and keeps what comes back", async () => {
    const root = await workspace();
    const prompts: string[] = [];
    const drafts = [
      "A customer's data import kept failing, so I traced it to a bad date column and wrote the fix guide. Thank you for your time.",
      GOOD,
      "Still the first draft. Thank you for your time.",
    ];
    const runner: AgyRunner = async (prompt) => {
      prompts.push(prompt);
      return { conversationId: "conv-1", response: JSON.stringify({ answers: [{ id: "q:1", decision: "answer", kind: "experience", text: drafts[prompts.length - 1], notes: [], evidenceIds: ["context:work:imports"], storyIds: ["S1"] }] }) };
    };
    const agent = new QuestionAgent({ workspace: () => root, runner: async () => runner });
    await agent.ask(JOB, "Tell us about a customer outcome you delivered. What did you do?");
    expect(prompts).toHaveLength(2);
    expect(prompts[1]).toMatch(/## Your first answers to these questions, sent back[\s\S]*- q:1: "A customer's data import[\s\S]*  Fix: Ends with a sign-off/);
    expect((await agent.get(JOB))!.answers[0]).toMatchObject({ text: GOOD, issues: [] });
  });
});
