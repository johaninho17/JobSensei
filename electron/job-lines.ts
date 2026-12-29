// The two texts of a job page (U229): every line of the resume and the letter with what changed, why to check it, what
// the person's files say, and which request of the posting it answers; and the choices made on a line. A choice changes
// only that line of the file. Read from what the draft saved; what it didn't save is left out, never guessed.
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { letterBody } from "../src/shared/base-cover-letter";
import { findingWords } from "../src/shared/check-wording";
import { boldStart, plainLine, requestState, unseenWords, withMarks, type DocumentNote, type JobBlock, type JobDocument, type JobLine, type JobLines, type JobRequest, type LineChoice } from "../src/shared/job-lines";
import { documentNotes, lineText, type NoteDocument } from "../src/shared/line-notes";
import { compareResume, type BulletChange } from "../src/shared/resume-changes";
import { FRAMING_CHOICES_FILE, framingChoicesSchema } from "../src/shared/schemas";
import { baseLineShowing, unseenIn } from "./application-artifacts";
import { addedNames, filesText } from "./asked-names";
import { loadApplication, validateJobApplication, type LoadedApplication } from "./application-validation";
import { readBaseCoverLetter } from "./base-cover-letter";
import { isBaseResumeRow } from "./candidate-evidence";
import { resumeBulletSections } from "./canonical-resume";
import { changeDocumentState, changeStateLocked, fingerprint, noteOwnSaveLocked, partKey, protectedDrifts, type DocumentState } from "./document-state";
import { evaluationView, fitSettingsOf, jobRequirements } from "./fit-scoring";
import { missingKeywords, namesTerm } from "./keyword-check";
import { readJson, writeJsonAtomic, writeTextAtomic } from "./persistence";
import { lineKey } from "./stretch-score";
import { jobLock, withWriteLock } from "./write-lock";
import { theirWords } from "../src/shared/whose";

const BULLET = /^\s*(?:[-*+]\s+)/;
/** One line of a document in its file: where it starts, how many lines of the file it takes, and what it is compared with. */
type Place = { at: number; span: number; raw: string; bullet: boolean; change: BulletChange | null };
type ReadDocument = { file: string[]; places: Place[]; base: string[]; leftOut: string[]; compared: boolean };

const joined = (file: string[], at: number, span: number) => file.slice(at, at + span).map((line) => line.trim()).join(" ").replace(BULLET, "");

/** Finds each known line in the file, in order; one the file wraps over several lines is taken whole. */
function placesOf(file: string[], lines: Array<{ text: string; change: BulletChange | null }>): Place[] {
  const places: Place[] = [];
  let from = 0;
  for (const { text, change } of lines) {
    const wanted = lineKey(text.replace(BULLET, ""));
    search: for (let at = from; at < file.length; at += 1) {
      if (!file[at]!.trim()) continue;
      for (let span = 1; span <= 12 && at + span <= file.length && file[at + span - 1]!.trim(); span += 1) {
        const raw = joined(file, at, span);
        const key = lineKey(raw);
        if (key === wanted) { places.push({ at, span, raw, bullet: BULLET.test(file[at]!), change }); from = at + span; break search; }
        if (!wanted.startsWith(key)) break;
      }
    }
  }
  return places;
}

function readResume(loaded: LoadedApplication): ReadDocument {
  const markdown = loaded.resumeMarkdown!;
  const file = markdown.split("\n");
  const baseline = loaded.snapshot?.canonicalResume;
  if (baseline) {
    try {
      const base = resumeBulletSections(baseline);
      const now = resumeBulletSections(baseline, markdown);
      const { sections } = compareResume(base, now);
      const lines = now.flatMap((section, index) => {
        const changes = sections[index]!.changes.filter((change) => change.state !== "removed");
        return section.lines.map((text, line) => ({ text, change: changes[line] ?? null }));
      });
      const leftOut = sections.flatMap((section) => section.changes.filter((change) => change.state === "removed").map((change) => change.text));
      return { file, places: placesOf(file, lines), base: base.flatMap((section) => section.lines), leftOut, compared: true };
    } catch { /* Its sections can't be read the base resume's way: the lines show without a comparison. */ }
  }
  return { file, places: placesOf(file, file.filter((line) => BULLET.test(line)).map((text) => ({ text, change: null }))), base: [], leftOut: [], compared: false };
}

function readLetter(markdown: string, base: string[] | null): ReadDocument {
  const file = markdown.split("\n");
  const paragraphs = letterBody(markdown);
  const changes = base ? compareResume([{ name: "Letter", lines: base }], [{ name: "Letter", lines: paragraphs }]).sections[0]!.changes : [];
  const kept = changes.filter((change) => change.state !== "removed");
  return { file, places: placesOf(file, paragraphs.map((text, index) => ({ text, change: kept[index] ?? null }))), base: base ?? [], leftOut: changes.filter((change) => change.state === "removed").map((change) => change.text), compared: Boolean(base) };
}

async function readDocuments(workspacePath: string, loaded: LoadedApplication): Promise<Record<NoteDocument, ReadDocument | null>> {
  const base = loaded.coverMarkdown ? await readBaseCoverLetter(workspacePath, loaded.candidateProfile).catch(() => null) : null;
  return { resume: loaded.resumeMarkdown ? readResume(loaded) : null, letter: loaded.coverMarkdown ? readLetter(loaded.coverMarkdown, base?.body ?? null) : null };
}

/** Whether the person kept these words as they are. */
const isKept = (loaded: LoadedApplication, text: string) => loaded.keptLines.has(lineKey(text));

/** What the person did not ask for and nothing of theirs shows; null when the app can't tell. */
export function unprovenAfterAsk(loaded: LoadedApplication, document: NoteDocument, text: string, before: string, words: string): string | null {
  if (!loaded.snapshot) return null;
  const files = filesText(loaded.snapshot);
  // A letter may name the job and the company it is written for.
  if (document === "letter") files.push(...(loaded.jobDescriptionText ?? "").split("\n").filter((row) => /^# |^\W*(?:company|role|title)\b\W*:/i.test(row)).slice(0, 4));
  const added = addedNames(text, [before, words], files);
  const other = unseenIn(text, [before, words], loaded.snapshot, loaded.evidence?.keywords ?? []).filter((name) => /^[^\p{L}]*\d/u.test(name));
  const names = [...other, ...added];
  return names.length ? unseenWords(names, true) : null;
}

/** What the draft cited for a line. */
function citedBy(loaded: LoadedApplication, document: NoteDocument, raw: string) {
  const text = lineText(plainLine(raw));
  const mappings = (document === "resume" ? loaded.evidence?.resume.claimMappings : loaded.evidence?.coverLetter?.claimMappings) ?? [];
  return mappings.filter((mapping) => document === "resume" ? lineText(plainLine(mapping.publicText)) === text : text.includes(lineText(plainLine(mapping.publicText))));
}
/**
 * Agy names what each sentence it wrote rests on, and a line reworded on this page is recorded with the line it stood
 * for. Words changed anywhere else could be anyone's.
 */
const writtenBy = (state: DocumentState, document: NoteDocument, text: string, asked: boolean, cited: boolean): JobLine["by"] =>
  asked ? "agy" : state.reworded.some((entry) => entry.document === document && entry.line === lineKey(text)) || earlierLine(state, document, text) !== null ? "you" : cited ? "agy" : null;
/** Agy's rows an earlier line stands in place of, while the draft is the same. */
const replacedBy = (state: DocumentState, runId: string | null, document: NoteDocument, text: string) => state.replaced.find((entry) => entry.document === document && entry.runId === runId && entry.line === lineKey(text));

export async function jobLinesFor(workspacePath: string, jobId: string, /** Requests Agy is working on now; one the app no longer runs has failed. */ running: ReadonlySet<string> = new Set()): Promise<JobLines> {
  const loaded = await loadApplication(workspacePath, jobId);
  const report = await validateJobApplication(workspacePath, jobId, false);
  const state = loaded.documentState;
  const documents = await readDocuments(workspacePath, loaded);
  const rows = new Map((loaded.snapshot?.evidenceRows ?? []).map((row) => [row.evidenceId, row]));
  const evaluation = loaded.evaluationMarkdown ? evaluationView(loaded.evaluationMarkdown, fitSettingsOf(loaded.snapshot)) : null;
  const asked = evaluation?.requirements ?? [];
  const paired = asked.some((row) => row.evidenceId);
  const openedNow = new Set(state.opened.runId === (loaded.run?.runId ?? null) ? state.opened.lines : []);

  const requestLines: Array<Record<NoteDocument, string[]>> = asked.map(() => ({ resume: [], letter: [] }));

  const draw = (document: NoteDocument, read: ReadDocument, name: string): JobDocument => {
    const shownKeys = new Set(read.places.map((place) => lineKey(plainLine(place.raw))));
    const taken = new Set<string>();
    /** The base line a rewritten line stood for, when nothing else in the document shows it. */
    const earlierOf = (text: string): string | null => {
      const before = earlierLine(state, document, text);
      if (before === null || shownKeys.has(lineKey(before)) || !read.base.some((line) => lineKey(plainLine(line)) === lineKey(before))) return null;
      taken.add(lineKey(before));
      return before;
    };
    const notes = documentNotes(report.issues, document);
    const placed = new Set<(typeof notes)[number]>();
    const lines = new Map(read.places.map((place): [number, { place: Place; line: JobLine }] => {
      const text = plainLine(place.raw);
      const id = `${document}-${place.at}`;
      const cited = citedBy(loaded, document, place.raw);
      const earlier = place.change?.state === "added" ? earlierOf(text) : null;
      const kind = place.change?.state === "reworded" || earlier ? "changed" as const : place.change?.state === "added" ? "new" as const : "same" as const;
      const own = notes.filter((note) => note.sentence && lineText(text).includes(lineText(plainLine(note.sentence))));
      own.forEach((note) => placed.add(note));
      const ask = state.agy.find((candidate) => candidate.state === "changed" && candidate.document === document && lineKey(candidate.line) === lineKey(text));
      const kept = isKept(loaded, text);
      const by = writtenBy(state, document, text, Boolean(ask), cited.length > 0);
      const replaced = replacedBy(state, loaded.run?.runId ?? null, document, text);
      // Words nobody cited anything for: the person's own rewording. Its numbers and tools are looked up again.
      const unseen = !own.length && !cited.length && kind !== "same" && !ask && loaded.snapshot ? unseenIn(text, read.base, loaded.snapshot, loaded.evidence?.keywords ?? []) : [];
      const reasons = [...new Set(own.filter((note) => note.mustFix || !kept).map((note) => note.what))];
      const check = ask ? ask.check : reasons.length ? reasons.join(" ") : unseen.length && !kept ? unseenWords(unseen) : null;
      const ids = new Set(cited.flatMap((mapping) => mapping.evidenceIds));
      asked.forEach((row, index) => {
        const claim = row.evidenceId && isBaseResumeRow(row.evidenceId) ? rows.get(row.evidenceId)?.claim : null;
        if (row.evidenceId && (ids.has(row.evidenceId) || (claim && lineKey(claim) === lineKey(text)))) requestLines[index]![document].push(id);
      });
      return [place.at, { place, line: {
        id, text, kind, by, bold: boldStart(place.raw),
        before: place.change?.state === "reworded" ? place.change.before : earlier,
        beforeAgy: ask?.before ? plainLine(ask.before.replace(BULLET, "")) : null,
        agysLine: replaced ? plainLine(joined(replaced.rows, 0, replaced.rows.length)) : null,
        check,
        asks: [],
        source: sourceFor(loaded, text, cited, rows),
        opened: kept || openedNow.has(lineKey(text)),
      } }];
    }));
    const blocks: JobBlock[] = [];
    let still: string[] = [];
    const flush = () => { const markdown = still.join("\n"); if (markdown.trim()) blocks.push({ kind: "text", markdown }); still = []; };
    for (let at = 0; at < read.file.length; at += 1) {
      const known = lines.get(at);
      if (!known) { still.push(read.file[at]!); continue; }
      flush();
      blocks.push({ kind: "line", bullet: known.place.bullet, line: known.line });
      at += known.place.span - 1;
    }
    flush();
    return {
      path: `jobs/${jobId}/${name}`, blocks, leftOut: read.leftOut.filter((line) => !taken.has(lineKey(plainLine(line)))), compared: read.compared,
      notes: noteworthy(report.issues, document, loaded),
    };
  };

  const resume = documents.resume ? draw("resume", documents.resume, loaded.resumeName!) : null;
  const letter = documents.letter ? draw("letter", documents.letter, "cover_letter.md") : null;
  const unused = missingKeywords(loaded.resumeMarkdown ?? "", loaded.evidence?.keywords ?? []);
  const kinds = new Map((loaded.jobDescriptionText ? jobRequirements(loaded.jobDescriptionText) : []).map((row) => [lineKey(plainLine(row.text)), row.kind]));
  const requests: JobRequest[] = asked.map((row, index) => {
    const lines = requestLines[index]!;
    const known = (loaded.evidence?.keywords ?? []).filter((keyword) => namesTerm(row.requirement, keyword.term));
    return {
      id: `ask-${index + 1}`, text: row.requirement, lines, kind: kinds.get(lineKey(plainLine(row.requirement))) ?? null,
      state: requestState(row, {
        paired, hasLines: lines.resume.length + lines.letter.length > 0,
        unusedSkill: Boolean(loaded.resumeMarkdown) && !lines.resume.length && known.some((keyword) => unused.includes(keyword.term)),
        knownSkill: known.some((keyword) => keyword.status === "backed" || namesTerm(loaded.resumeMarkdown ?? "", keyword.term)),
      }),
    };
  });
  for (const document of [resume, letter]) for (const block of document?.blocks ?? []) {
    if (block.kind === "line") block.line.asks = requests.filter((request) => request.lines.resume.includes(block.line.id) || request.lines.letter.includes(block.line.id)).map((request) => request.text);
  }
  return {
    resume, letter, requests, paired, sent: loaded.sent,
    asks: state.agy.map(({ id, document, line, words, state: at, reason }) => ({ id, document, line, words, reason, state: (at === "waiting" || at === "working") && !running.has(id) ? "failed" : at })),
  };
}

/** What a person's file says about a line. A number only their base resume shows is backed by that line, by name (U229). */
function sourceFor(loaded: LoadedApplication, text: string, cited: Array<{ publicText: string; evidenceIds: string[] }>, rows: Map<string, { claim: string }>): JobLine["source"] {
  const claims = cited.flatMap((mapping) => mapping.evidenceIds).filter((id) => !isBaseResumeRow(id) && !id.startsWith("job:")).map((id) => rows.get(id)?.claim).filter((claim) => claim !== undefined);
  const numbers = text.match(/\d+(?:[.,]\d+)*/g) ?? [];
  const shows = (claim: string, number: string) => new RegExp(`(?<![\\d.])${number.replace(".", "\\.")}(?!\\d)`).test(claim);
  const inBase = loaded.snapshot && cited.length ? numbers.filter((number) => !claims.some((claim) => shows(claim, number))).map((number) => baseLineShowing(text, number, loaded.snapshot!)).find((line) => line !== null) : null;
  if (inBase) return { says: `${theirWords("Your base resume:")} ${plainLine(inBase)}`, of: text };
  // Of several records, the one that shows most of the line's numbers.
  const best = [...claims].sort((a, b) => numbers.filter((number) => shows(b, number)).length - numbers.filter((number) => shows(a, number)).length)[0];
  return best ? { says: plainLine(best), of: text } : null;
}

/** What is about the document itself: something to fix, the person's own change to a protected part, an old phone or email. */
function noteworthy(issues: Awaited<ReturnType<typeof validateJobApplication>>["issues"], document: NoteDocument, loaded: LoadedApplication): DocumentNote[] {
  const markdown = document === "resume" ? loaded.resumeMarkdown : loaded.coverMarkdown;
  const name = document === "resume" ? loaded.resumeName : "cover_letter.md";
  const drifts = markdown && loaded.snapshot?.canonicalResume ? protectedDrifts(document, markdown, loaded.snapshot.canonicalResume, loaded.contactChanges) : [];
  return issues.filter((finding) => finding.artifact === name && (finding.severity === "error" || /_EDITED_BY_USER$|^OLD_CONTACT/.test(finding.code)))
    .map((finding) => {
      const drift = drifts.find((candidate) => candidate.field === finding.field && candidate.actual === finding.actual);
      return { ...findingWords(finding), mustFix: !/_EDITED_BY_USER$/.test(finding.code), contact: /^OLD_CONTACT/.test(finding.code), before: drift ? drift.expected : null, now: drift ? drift.actual : null, keep: drift ? partKey(drift) : null };
    });
}

/** The person looked at these lines, or was shown them; remembered until the next draft. */
export async function linesOpened(workspacePath: string, jobId: string, texts: string[]): Promise<void> {
  const { run } = await loadApplication(workspacePath, jobId);
  await changeDocumentState(workspacePath, jobId, (state) => {
    openedIn(state, run?.runId ?? null, texts);
  });
}

function openedIn(state: DocumentState, runId: string | null, texts: string[]): void {
  if (state.opened.runId !== runId) state.opened = { runId, lines: [] };
  state.opened.lines = [...new Set([...state.opened.lines, ...texts.map(lineKey)])];
}

const GONE = "That line isn't in the document any more. The page shows it as it is now.";

/** One line of a document in its file, by its words and the place the page showed it at. */
function findPlace(read: ReadDocument, text: string, id: string | null): Place {
  const same = read.places.filter((place) => lineKey(plainLine(place.raw)) === lineKey(text));
  const place = same.find((candidate) => id?.endsWith(`-${candidate.at}`)) ?? same[0];
  if (!place) throw new Error(GONE);
  return place;
}
const documentPath = (loaded: LoadedApplication, document: NoteDocument) => join(loaded.jobPath, document === "resume" ? loaded.resumeName! : "cover_letter.md");

/** Writes one line in place of another, or takes it out; the rest of the file stays letter for letter. Under the job's lock. */
async function writeLineLocked(workspacePath: string, jobId: string, loaded: LoadedApplication, document: NoteDocument, read: ReadDocument, place: Place, raw: string | null): Promise<void> {
  const path = documentPath(loaded, document);
  const before = read.file.join("\n");
  if (await readFile(path, "utf8") !== before) throw new Error("The document just changed on disk. Look at the line again and choose once more.");
  const file = [...read.file];
  // A paragraph goes with the empty line after it, so two others don't end up apart.
  const extra = raw === null && !place.bullet && !file[place.at + place.span]?.trim() ? 1 : 0;
  file.splice(place.at, place.span + extra, ...(raw === null ? [] : [`${file[place.at]!.match(BULLET)?.[0] ?? ""}${raw}`]));
  const after = file.join("\n");
  await writeTextAtomic(path, after);
  await noteOwnSaveLocked(workspacePath, jobId, document, before, after);
}

export type LineChoiceInput = { document: NoteDocument; id: string | null; line: string; choice: LineChoice | "putIn" | "oldWords"; text?: string };

const earlierLine = (state: DocumentState, document: NoteDocument, text: string): string | null => state.earlier.find((entry) => entry.document === document && entry.line === lineKey(text))?.before ?? null;

/** Lines taken out or reworded since the app started, the last one first, so Undo can put the old rows back. `now` is what stands there instead. */
type TakenOut = { path: string; line: string; rows: string[]; now: string[]; at: number; bullet: boolean; above: string | undefined; below: string | undefined; ask: DocumentState["agy"][number] | undefined };
const takenOut: TakenOut[] = [];

/** Puts the old words back where the new ones stand, if they still stand as they were written; the rest of the file stays. */
async function oldWordsLocked(workspacePath: string, jobId: string, loaded: LoadedApplication, input: LineChoiceInput): Promise<void> {
  const path = documentPath(loaded, input.document);
  const index = takenOut.findIndex((candidate) => candidate.path === path && candidate.now.length > 0 && candidate.line === lineKey(input.line));
  const entry = takenOut[index];
  const before = await readFile(path, "utf8");
  const file = before.split("\n");
  const found = entry ? file.flatMap((_, start) => entry.now.every((row, offset) => file[start + offset] === row) ? [start] : []) : [];
  const at = found.sort((a, b) => Math.abs(a - entry!.at) - Math.abs(b - entry!.at))[0];
  if (!entry || at === undefined) throw new Error("That line has changed since, so it stays as it is.");
  file.splice(at, entry.now.length, ...entry.rows);
  await restoreLocked(workspacePath, jobId, input.document, path, before, file, index);
}

/** Writes the file with the old rows back, and brings back the request to Agy the choice had settled. */
async function restoreLocked(workspacePath: string, jobId: string, document: NoteDocument, path: string, before: string, file: string[], index: number): Promise<void> {
  const { ask } = takenOut[index]!;
  const after = file.join("\n");
  await writeTextAtomic(path, after);
  await noteOwnSaveLocked(workspacePath, jobId, document, before, after);
  const { line } = takenOut[index]!;
  await changeStateLocked(workspacePath, jobId, (state) => {
    if (ask) state.agy.push(ask);
    state.replaced = state.replaced.filter((entry) => entry.document !== document || entry.line !== line);
  });
  takenOut.splice(index, 1);
}

/** Puts a line that was taken out back between the lines it stood between; the rest of the file stays as it is now. */
async function putBackLocked(workspacePath: string, jobId: string, loaded: LoadedApplication, input: LineChoiceInput): Promise<void> {
  const path = documentPath(loaded, input.document);
  const index = takenOut.findIndex((candidate) => candidate.path === path && !candidate.now.length && candidate.line === lineKey(input.line));
  const entry = takenOut[index];
  if (!entry) throw new Error("That line can't be put back any more.");
  const before = await readFile(path, "utf8");
  const file = before.split("\n");
  const nearest = (row: string | undefined) => row?.trim() ? file.flatMap((text, at) => text === row ? [at] : []).sort((a, b) => Math.abs(a - entry.at) - Math.abs(b - entry.at))[0] : undefined;
  const below = nearest(entry.below);
  const above = nearest(entry.above);
  // A paragraph keeps the empty line between it and the one above.
  const at = below ?? (above === undefined ? undefined : above + (entry.bullet || file[above + 1]?.trim() !== "" ? 1 : 2));
  if (at === undefined) throw new Error("The lines around it changed, so the app can't tell where it stood.");
  file.splice(at, 0, ...entry.rows);
  await restoreLocked(workspacePath, jobId, input.document, path, before, file, index);
}

/** Agy's words again, letter for letter, where the person had put an earlier line; a request they settled waits again. */
async function agysRowsLocked(workspacePath: string, jobId: string, loaded: LoadedApplication, document: NoteDocument, read: ReadDocument, place: Place): Promise<void> {
  const runId = loaded.run?.runId ?? null;
  const entry = replacedBy(loaded.documentState, runId, document, plainLine(place.raw));
  if (!entry) throw new Error("Agy's line isn't there any more.");
  const path = documentPath(loaded, document);
  const before = read.file.join("\n");
  if (await readFile(path, "utf8") !== before) throw new Error("The document just changed on disk. Look at the line again and choose once more.");
  const file = [...read.file];
  file.splice(place.at, place.span, ...entry.rows);
  const after = file.join("\n");
  await writeTextAtomic(path, after);
  await noteOwnSaveLocked(workspacePath, jobId, document, before, after);
  await changeStateLocked(workspacePath, jobId, (state) => {
    if (entry.ask) state.agy.push(entry.ask);
    state.replaced = state.replaced.filter((other) => other.document !== document || other.line !== entry.line);
    openedIn(state, runId, [plainLine(joined(entry.rows, 0, entry.rows.length))]);
  });
}

/** Saves what the person decided about one line. */
export async function chooseLine(workspacePath: string, jobId: string, input: LineChoiceInput): Promise<void> {
  await withWriteLock(jobLock(jobId), async () => {
    const loaded = await loadApplication(workspacePath, jobId);
    const read = (await readDocuments(workspacePath, loaded))[input.document];
    if (!read) throw new Error("The document could not be found.");
    if (input.choice === "putIn") { await putBackLocked(workspacePath, jobId, loaded, input); return; }
    if (input.choice === "oldWords") { await oldWordsLocked(workspacePath, jobId, loaded, input); return; }
    const place = findPlace(read, input.line, input.id);
    const ask = loaded.documentState.agy.find((candidate) => candidate.state === "changed" && candidate.document === input.document && lineKey(candidate.line) === lineKey(input.line));
    if (input.choice === "useAgy") { await agysRowsLocked(workspacePath, jobId, loaded, input.document, read, place); return; }
    const settle = (written: string | null = null) => changeStateLocked(workspacePath, jobId, (state) => {
      if (ask) state.agy = state.agy.filter((candidate) => candidate.id !== ask.id);
      // Words the person chose themselves need no second look.
      if (written !== null) openedIn(state, loaded.run?.runId ?? null, [plainLine(written)]);
    });
    if (input.choice === "keep") {
      const report = await validateJobApplication(workspacePath, jobId, false);
      const text = plainLine(place.raw);
      // A letter's paragraph is kept with the sentences the check named in it.
      const named = documentNotes(report.issues, input.document).map((note) => note.sentence)
        .filter((sentence): sentence is string => Boolean(sentence) && lineText(text).includes(lineText(plainLine(sentence!))));
      const path = join(loaded.statePath, FRAMING_CHOICES_FILE);
      const choices = framingChoicesSchema.parse(await readJson<unknown>(path) ?? {});
      for (const words of new Set([text, ...named])) if (!choices.kept.some((kept) => lineKey(kept) === lineKey(words))) choices.kept.push(words);
      await writeJsonAtomic(path, choices);
      await settle();
      return;
    }
    const raw = nextLine(input, place, read, ask?.before ?? null, earlierLine(loaded.documentState, input.document, plainLine(place.raw)));
    await writeLineLocked(workspacePath, jobId, loaded, input.document, read, place, raw);
    await settle(raw);
    const path = documentPath(loaded, input.document);
    if (raw !== null && input.choice !== "reword" && writtenBy(loaded.documentState, input.document, plainLine(place.raw), Boolean(ask), citedBy(loaded, input.document, place.raw).length > 0) === "agy") {
      const line = lineKey(plainLine(raw));
      const runId = loaded.run?.runId ?? null;
      await changeStateLocked(workspacePath, jobId, (state) => {
        state.replaced = [...state.replaced.filter((entry) => entry.runId === runId && (entry.document !== input.document || entry.line !== line)), { document: input.document, runId, line, rows: read.file.slice(place.at, place.at + place.span), ask: ask ?? null }];
      });
    }
    if (input.choice === "reword" && raw !== null) {
      const text = plainLine(place.raw);
      const stoodFor = place.change?.state === "reworded" ? place.change.before : read.base.find((line) => lineKey(plainLine(line)) === lineKey(text)) ?? earlierLine(loaded.documentState, input.document, text);
      const key = lineKey(plainLine(raw));
      await changeStateLocked(workspacePath, jobId, (state) => {
        state.reworded = [...state.reworded.filter((entry) => entry.document !== input.document || entry.line !== key), { document: input.document, line: key }];
        if (stoodFor) state.earlier = [...state.earlier.filter((entry) => entry.document !== input.document || entry.line !== key), { document: input.document, line: key, before: plainLine(stoodFor) }];
      });
    }
    // Every choice that writes other words can be undone: the person's own, their earlier line, the words before Agy's.
    if (raw !== null) {
      const now = (await readFile(path, "utf8")).split("\n").slice(place.at, place.at + 1);
      takenOut.unshift({ path, line: lineKey(plainLine(raw)), rows: read.file.slice(place.at, place.at + place.span), now, at: place.at, bullet: place.bullet, above: undefined, below: undefined, ask });
    }
    if (raw === null) {
      const extra = !place.bullet && !read.file[place.at + place.span]?.trim() ? 1 : 0;
      const end = place.at + place.span + extra;
      const near = (rows: string[]) => rows.find((row) => row.trim());
      takenOut.unshift({ path, line: lineKey(input.line), rows: read.file.slice(place.at, end), now: [], at: place.at, bullet: place.bullet, above: near(read.file.slice(0, place.at).reverse()), below: read.file[end]?.trim() ? read.file[end] : undefined, ask });
    }
  });
}

function nextLine({ choice, text }: LineChoiceInput, place: Place, read: ReadDocument, beforeAgy: string | null, earlier: string | null): string | null {
  if (choice === "takeOut") return null;
  if (choice === "undoAgy") {
    if (beforeAgy === null) throw new Error("The line from before Agy isn't there any more.");
    return beforeAgy;
  }
  if (choice === "back") {
    const before = place.change?.state === "reworded" ? place.change.before : place.change?.state === "added" ? earlier : null;
    const base = before === null ? undefined : read.base.find((line) => lineKey(plainLine(line)) === lineKey(before)) ?? read.base.find((line) => lineText(plainLine(line)) === lineText(before));
    if (!base) throw new Error(theirWords("Your base document has no earlier line for this one."));
    return base.trim().replace(BULLET, "");
  }
  const words = text?.replace(/\s+/g, " ").trim();
  if (!words) throw new Error("Write the new words first, or take the line out.");
  return withMarks(place.raw, words);
}

/** Keeps a part the person changed outside the lines (a date, a heading, a school). The document is theirs from then on. */
export async function keepPart(workspacePath: string, jobId: string, document: NoteDocument, part: string): Promise<void> {
  await withWriteLock(jobLock(jobId), async () => {
    const loaded = await loadApplication(workspacePath, jobId);
    const markdown = document === "resume" ? loaded.resumeMarkdown : loaded.coverMarkdown;
    const drifts = markdown && loaded.snapshot?.canonicalResume ? protectedDrifts(document, markdown, loaded.snapshot.canonicalResume, loaded.contactChanges) : [];
    if (!markdown || !drifts.some((drift) => partKey(drift) === part)) throw new Error("That part has changed again. Look at it once more.");
    await changeStateLocked(workspacePath, jobId, (state) => {
      state.keptParts = [...new Set([...state.keptParts, part])];
      // With every difference kept, the document is the person's from here on.
      if (drifts.every((drift) => state.keptParts.includes(partKey(drift)))) state.saved[document] = fingerprint(markdown);
    });
  });
}

/** What Agy needs for one line, or an error when the line is gone. */
export async function lineForAgy(workspacePath: string, jobId: string, document: NoteDocument, line: string): Promise<{ loaded: LoadedApplication; raw: string; around: string[]; facts: string[] }> {
  const loaded = await loadApplication(workspacePath, jobId);
  const read = (await readDocuments(workspacePath, loaded))[document];
  if (!read) throw new Error("The document could not be found.");
  const place = findPlace(read, line, null);
  const at = read.places.indexOf(place);
  const rows = (loaded.snapshot?.evidenceRows ?? []).filter((row) => !row.evidenceId.startsWith("job:") && row.eligibility !== "blocked");
  const cited = new Set((document === "resume" ? loaded.evidence?.resume.claimMappings : loaded.evidence?.coverLetter?.claimMappings)?.filter((mapping) => lineText(plainLine(place.raw)).includes(lineText(plainLine(mapping.publicText)))).flatMap((mapping) => mapping.evidenceIds) ?? []);
  const selected = new Set(loaded.snapshot?.applicationRouting?.selectedEvidenceIds ?? []);
  const facts = [...rows.filter((row) => cited.has(row.evidenceId)), ...rows.filter((row) => !cited.has(row.evidenceId) && (selected.has(row.evidenceId) || isBaseResumeRow(row.evidenceId)))].slice(0, 40).map((row) => plainLine(row.claim));
  return { loaded, raw: place.raw, around: read.places.slice(Math.max(0, at - 2), at + 3).filter((other) => other !== place).map((other) => plainLine(other.raw)), facts };
}

/** Puts Agy's words in the place of the line and remembers the line before. False when the line changed meanwhile. */
export async function writeAgyLine(workspacePath: string, jobId: string, askId: string, words: string): Promise<boolean> {
  return withWriteLock(jobLock(jobId), async () => {
    const loaded = await loadApplication(workspacePath, jobId);
    const ask = loaded.documentState.agy.find((candidate) => candidate.id === askId);
    const read = ask && (await readDocuments(workspacePath, loaded))[ask.document];
    if (!ask || !read) return false;
    let place: Place;
    try { place = findPlace(read, ask.line, null); } catch { return false; }
    // A second request about a line that still waits: Undo goes back to the line before the first one.
    const earlier = loaded.documentState.agy.find((candidate) => candidate.id !== askId && candidate.state === "changed" && candidate.document === ask.document && lineKey(candidate.line) === lineKey(ask.line));
    const before = earlier?.before ?? place.raw;
    const raw = withMarks(place.raw, words);
    await writeLineLocked(workspacePath, jobId, loaded, ask.document, read, place, raw);
    const text = plainLine(raw);
    const check = unprovenAfterAsk(loaded, ask.document, text, plainLine(before), `${earlier?.words ?? ""} ${ask.words}`);
    await changeStateLocked(workspacePath, jobId, (state) => {
      state.agy = state.agy.filter((candidate) => candidate.id !== earlier?.id).map((candidate) => candidate.id === askId ? { ...candidate, state: "changed" as const, line: text, before, check, reason: null } : candidate);
    });
    return true;
  });
}
