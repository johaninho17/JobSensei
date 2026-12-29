// Application questions IPC. Loaded only when the edition has `features.applicationQuestions` (src/shared/edition.ts).
import { ipcMain } from "electron";
import { parsePastedQuestions } from "./application-questions";
import { saveProfileFact } from "./candidate-facts";
import { PROFILE_FACT_KEYS, type ProfileFactKey } from "../src/shared/profile-answers";
import type { FeatureContext } from "./feature-context";
import { ANSWER_SCHEMA, QuestionAgent } from "./question-agent";
import { headlessAgy } from "./headless-agy";
import { resolveAgyExecutable } from "./terminal";
import { deleteSavedAnswer, readAnswerBank, updateSavedAnswer } from "./answer-bank";

export function registerQuestionIpc(ctx: FeatureContext): void {
  // Written application questions: answered by a separate headless Agy in the background (never the terminal Agy).
  const questionAgent = new QuestionAgent({
    workspace: ctx.requireWorkspace,
    runner: async () => {
      const agyPath = resolveAgyExecutable();
      if (!agyPath) throw new Error("Agy isn't installed, so questions can't be answered.");
      const workspace = ctx.requireWorkspace();
      // The same app-owned Agy home (and sign-in) as the terminal; prepared here when the terminal hasn't started yet.
      const agyHome = await ctx.agyHomeFor(workspace);
      return headlessAgy({ task: "answers", agyPath, agyHome, cwd: workspace, jsonSchema: ANSWER_SCHEMA });
    },
    onUpdate: (jobId, state) => ctx.mainWindow()?.webContents.send("questions:updated", jobId, state),
  });
  const questionJobId = (value: unknown) => { const jobId = String(value ?? ""); if (!/^[a-z0-9][a-z0-9._-]*$/i.test(jobId)) throw new Error("Invalid job."); return jobId; };
  ipcMain.handle("questions:get", async (_event, jobId: unknown) => { const id = questionJobId(jobId); return { state: await questionAgent.get(id), running: questionAgent.isRunning(id) }; });
  ipcMain.handle("questions:auto", async (_event, jobId: unknown) => { void questionAgent.auto(questionJobId(jobId)); });
  ipcMain.handle("questions:ask", async (_event, jobId: unknown, text: unknown) => {
    if (typeof text !== "string" || text.length > 20_000) throw new Error("Paste the questions as text.");
    if (!parsePastedQuestions(text).length) throw new Error("Paste at least one question.");
    void questionAgent.ask(questionJobId(jobId), text).catch(() => undefined);
  });
  ipcMain.handle("questions:answer-anyway", async (_event, jobId: unknown, questionId: unknown) => {
    if (typeof questionId !== "string" || !/^q:\d+$/.test(questionId)) throw new Error("Invalid question.");
    void questionAgent.answerAnyway(questionJobId(jobId), questionId);
  });
  ipcMain.handle("questions:set-answer", async (_event, jobId: unknown, questionId: unknown, text: unknown) => {
    if (typeof questionId !== "string" || !/^q:\d+$/.test(questionId)) throw new Error("Invalid question.");
    if (typeof text !== "string" || text.length > 2_000) throw new Error("Type the answer as text.");
    await questionAgent.setAnswer(questionJobId(jobId), questionId, text);
  });
  // A blank profile fact filled in from a question: saved to the profile, then this job's form answers follow it.
  ipcMain.handle("questions:save-fact", async (_event, jobId: unknown, key: unknown, value: unknown) => {
    if (typeof key !== "string" || !(PROFILE_FACT_KEYS as readonly string[]).includes(key)) throw new Error("Unknown profile fact.");
    if (typeof value !== "string" || !value.trim() || value.length > 300) throw new Error("Type the answer in a line.");
    await saveProfileFact(ctx.requireWorkspace(), key as ProfileFactKey, value);
    return (await questionAgent.get(questionJobId(jobId)));
  });
  ipcMain.handle("questions:keep", async (_event, jobId: unknown, questionId: unknown) => {
    if (questionId !== undefined && (typeof questionId !== "string" || !/^q:\d+$/.test(questionId))) throw new Error("Invalid question.");
    return questionAgent.keep(questionJobId(jobId), questionId as string | undefined);
  });
  ipcMain.handle("answer-bank:list", async () => readAnswerBank(ctx.requireWorkspace()));
  ipcMain.handle("answer-bank:remove", async (_event, id: unknown) => {
    if (typeof id !== "string" || !/^answer-[a-z0-9-]{1,40}$/.test(id)) throw new Error("Invalid saved answer.");
    return deleteSavedAnswer(ctx.requireWorkspace(), id);
  });
  ipcMain.handle("answer-bank:update", async (_event, id: unknown, answer: unknown, expected: unknown) => {
    if (typeof id !== "string" || typeof answer !== "string" || typeof expected !== "string" || answer.length > 20_000) throw new Error("Invalid saved answer.");
    return updateSavedAnswer(ctx.requireWorkspace(), id, answer, expected);
  });
  ipcMain.handle("questions:retry", async (_event, jobId: unknown) => {
    const id = questionJobId(jobId);
    const state = await questionAgent.get(id);
    if (!state || state.source === "posting") { void questionAgent.auto(id, true); return; }
    void questionAgent.ask(id, state.questions.map((question) => question.label).join("\n\n"));
  });
}
