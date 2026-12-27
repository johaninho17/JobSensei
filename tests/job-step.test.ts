// The one next step of a job's page (U229), and typed words that follow their line. Fictional people only.
import { afterEach, describe, expect, it } from "vitest";
import type { JobFolderSummary, JobTracker } from "../src/shared/schemas";
import type { JobLine } from "../src/shared/job-lines";
import { draftKeyOf, rehome } from "../src/renderer/JobDocument";
import { jobStep } from "../src/renderer/job-step";
import { readSession, writeSession } from "../src/renderer/ui-state";

const now = new Date(2026, 11, 20, 12);
const job = (drafted: boolean, tracker: Partial<JobTracker> | null = null) => ({ id: "northwind", hasApplicationMaterials: drafted, tracker: tracker && { status: "saved", appliedAt: null, archivedAt: null, notes: "", history: [], ...tracker } }) as unknown as JobFolderSummary;
type Input = Parameters<typeof jobStep>[0];
const base = { posting: true, baseResume: true, queue: null, letters: true, documents: { toCheck: 0, notOpened: 0, resume: true }, otherErrors: 0, pdf: "none", link: true, onePdf: false, round: null, prepare: null, now } satisfies Omit<Input, "job">;
const step = (over: Partial<Input>) => jobStep({ ...base, job: job(true), ...over });

describe("the next step of a job", () => {
  it("goes from writing, to checking, to the PDFs, to applied", () => {
    expect(step({ job: job(false) })).toMatchObject({ kind: "write", sentence: "Write a resume and letter for this job", action: "Write them" });
    expect(step({ job: job(false), letters: false })).toMatchObject({ sentence: "Write a resume for this job", action: "Write it" });
    expect(step({ documents: { toCheck: 2, notOpened: 0, resume: true } })).toMatchObject({ kind: "check" });
    expect(step({ otherErrors: 1 })).toMatchObject({ kind: "found" });
    expect(step({})).toMatchObject({ kind: "pdfs" });
    expect(step({ pdf: "stale" })).toMatchObject({ kind: "pdfs", sentence: "The PDFs are older than your last change" });
    expect(step({ pdf: "current" })).toMatchObject({ kind: "mark", detail: "Drag the PDFs into the application.", action: "Open the posting", quiet: "Mark applied" });
    expect(step({ pdf: "current", link: false })).toMatchObject({ kind: "mark", action: "Mark applied" });
    expect(step({ job: job(true, { status: "applied", appliedAt: "2026-12-20", history: [{ status: "applied", at: "2026-12-20T09:00:00" }] as never }) })).toMatchObject({ kind: "applied", sentence: "Marked as applied today" });
  });
  it("on the day it is marked applied, the posting is the button and taking it back is quiet, with or without a link", () => {
    const applied = job(true, { status: "applied", appliedAt: "2026-12-20", history: [{ status: "applied", at: "2026-12-20T09:00:00" }] as never });
    expect(step({ job: applied, pdf: "current" })).toEqual({ kind: "applied", sentence: "Marked as applied today", detail: "Drag the PDFs into the application.", action: "Open the posting", quiet: "I didn't send it" });
    expect(step({ job: applied, link: false })).toEqual({ kind: "applied", sentence: "Marked as applied today", quiet: "I didn't send it" });
  });
  it("asks for the person's own resume before a draft", () => {
    expect(step({ job: job(false), baseResume: false })).toEqual({ kind: "resume", sentence: "Your resume comes first", action: "Add your resume" });
    expect(step({ baseResume: false })?.kind).toBe("pdfs");
  });
  it("a line to check comes before the PDFs, even when they are made", () => {
    expect(step({ documents: { toCheck: 1, notOpened: 0, resume: true }, pdf: "current" })?.kind).toBe("check");
  });
  it("never offers PDFs of a resume that is empty or gone", () => {
    expect(step({ documents: { toCheck: 0, notOpened: 0, resume: false } })).toMatchObject({ kind: "write", action: "Write it again" });
  });
  it("speaks of one PDF where only a resume goes out", () => {
    expect(step({ onePdf: true })).toMatchObject({ sentence: "The PDF isn't made yet", action: "Make the PDF and mark applied" });
    expect(step({ onePdf: true, pdf: "stale" })?.sentence).toBe("The PDF is older than your last change");
    expect(step({ onePdf: true, pdf: "current" })?.detail).toBe("Drag the PDF into the application.");
  });
  it("says nothing while the documents are read, without a posting, or for an archived job", () => {
    expect(step({ documents: null })).toBeNull();
    expect(step({ pdf: null })).toBeNull();
    expect(step({ job: job(false), posting: false })).toBeNull();
    expect(step({ job: job(true, { archivedAt: "2026-12-01" }) })).toBeNull();
  });
  it("offers nothing to press while the job waits for Agy, and the draft again when it stopped", () => {
    expect(step({ job: job(false), queue: { state: "waiting", text: "Next in Agy's line" } })).toEqual({ kind: "queued", sentence: "Next in Agy's line" });
    expect(step({ job: job(false), queue: { state: "stopped", text: "The posting could not be read." } })).toMatchObject({ kind: "write", detail: "Last time it stopped: The posting could not be read." });
  });
  it("asks what was answered to an offer until it is answered (17d)", () => {
    const offer = (result?: string) => job(true, { status: "offer", ...(result ? { outcome: { stageReached: "offer", result, reason: "", date: null } } : {}) } as never);
    expect(step({ job: offer() })).toMatchObject({ kind: "offer", action: "I accepted it" });
    expect(step({ job: offer("accepted") })).toBeNull();
    expect(step({ job: offer("declined") })).toBeNull();
  });
  it("at an interview, the round's own step", () => {
    const interviewing = job(true, { status: "interviewing" });
    expect(step({ job: interviewing, round: { sentence: "The recruiter screen is today", label: "Start live mode" } })).toEqual({ kind: "round", sentence: "The recruiter screen is today", action: "Start live mode" });
    expect(step({ job: interviewing, prepare: "Prepare the next round" })).toMatchObject({ kind: "prepare", action: "Ask Agy" });
  });
});

describe("words being typed go with their line", () => {
  const line = (id: string, text: string) => ({ id, text }) as JobLine;
  const type = (id: string, from: string, draft: string) => { writeSession(draftKeyOf("j", id), draft); writeSession(`${draftKeyOf("j", id)}:from`, from); };
  const typed = (id: string) => [readSession(draftKeyOf("j", id)) || null, readSession(`${draftKeyOf("j", id)}:from`) || null];
  afterEach(() => { for (const id of ["0", "1", "2"]) { writeSession(draftKeyOf("j", id), ""); writeSession(`${draftKeyOf("j", id)}:from`, null); } });

  it("moves them when a line above is taken out, also for two lines at once", () => {
    type("1", "B", "B, better"); type("2", "C", "C, better");
    expect(rehome("j", [line("0", "A"), line("1", "B"), line("2", "C")], [line("0", "B"), line("1", "C")])).toBe(true);
    expect([typed("0"), typed("1"), typed("2")]).toEqual([["B, better", "B"], ["C, better", "C"], [null, null]]);
  });
  it("leaves them where they are when the line stayed or is gone", () => {
    type("1", "B", "B, better");
    expect(rehome("j", [line("0", "A"), line("1", "B")], [line("0", "A2"), line("1", "B")])).toBe(false);
    expect(rehome("j", [line("0", "A"), line("1", "B")], [line("0", "A"), line("1", "X")])).toBe(false);
    expect(typed("1")).toEqual(["B, better", "B"]);
  });
});
