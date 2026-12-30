import { Loading, Problem } from "./States";
import { MenuButton, type MenuChoice } from "./Menu";
import { useUnsavedEdits } from "./unsaved";
import { useEffect, useMemo, useRef, useState } from "react";
import { askConfirm, confirmDiscard } from "./confirm";
import { createPortal } from "react-dom";
import { theirWords } from "../shared/whose";
import { DEFAULT_PDF_TEXT_SIZE, type PdfFreshness, type ChallengeExercise, type ChallengePractice, type ComparedPages, type FilePreview, type PagePreview, type PdfTextSize } from "../shared/schemas";
// pdfjs-dist ships the browser runtime without declarations for this subpath.
// @ts-expect-error The Vite browser bundle is intentionally imported directly.
import * as pdfjsLib from "pdfjs-dist/build/pdf.mjs";
import pdfWorker from "pdfjs-dist/build/pdf.worker.mjs?url";
import { filterChallengeExercises, parseChallengePractice, type ChallengeFilter } from "./challenge-practice";
import { SCORE_NAME } from "../shared/evaluation";
import { evaluationCategoryLabels, evaluationCredits, evaluationLabel, evaluationSection, parseEvaluationRequirements } from "./evaluation-model";
import { parseQuestionBank, type QuestionEntry } from "./question-navigation";
import { inferCodeLanguage, markdownHtml, sanitizeHtml } from "./markdown";
import { formatBytes, messageOf, toast, useAnnounce } from "./app-shared";
import { useUiState } from "./ui-state";
import { dataViewOf } from "../shared/data-view";
import { DataDocument } from "./DataDocument";
import type { LineNote } from "../shared/line-notes";
import { markLines } from "./line-marks";

/** The check's reasons for a job's resume or letter, and what Keep and Use my base line do (U208). */
export type DocumentNotes = { notes: LineNote[]; /** A button under a line: the choice and the line's id. */ onAction: (value: string) => void; };

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorker;

/** Tells the app a job's resume or cover letter PDF was made (`jobs/<id>/…_Resume.md` or `cover_letter.md`). */
export function pdfsCreated(sourcePath: string): void {
  const [root, jobId, file] = sourcePath.split("/");
  if (root === "jobs" && jobId && file && (/_Resume\.md$/i.test(file) || file.toLowerCase() === "cover_letter.md")) window.dispatchEvent(new CustomEvent("sensei-pdfs-created", { detail: jobId }));
}

/** Tells open export controls that a document was saved or a PDF was made, so they re-check which PDFs are current. */
export function documentsChanged(): void { window.dispatchEvent(new CustomEvent("sensei-docs-changed")); }

/** A job's documents with each PDF's state (`electron/pdf-freshness.ts` owns the rule); re-read when documents change. */
export function usePdfFreshness(jobId: string | null): PdfFreshness[] {
  const [items, setItems] = useState<PdfFreshness[]>([]);
  useEffect(() => {
    if (!jobId) { setItems([]); return; }
    let cancelled = false;
    const load = () => void window.sensei.files.pdfFreshness(jobId).then((next) => { if (!cancelled) setItems(next); }, () => undefined);
    load();
    window.addEventListener("sensei-docs-changed", load);
    window.addEventListener("focus", load);
    return () => { cancelled = true; window.removeEventListener("sensei-docs-changed", load); window.removeEventListener("focus", load); };
  }, [jobId]);
  return items;
}

export function DocumentView({ preview, isBaseResume, focusAnchor, onExported, onSaved, exportHere = true, lineNotes }: { preview: FilePreview; lineNotes?: DocumentNotes; isBaseResume: boolean; focusAnchor?: string; /** False on the job page, where the main button makes the PDFs (U208). */ exportHere?: boolean; onExported: () => void; onSaved: (preview: FilePreview) => Promise<void> }) {
  if (!preview.canPreview) return <div className="unsupported-state"><div className="file-badge">{preview.fileType.toUpperCase()}</div><h2>Preview unavailable</h2><p>{preview.message}</p><div className="file-meta"><span>{formatBytes(preview.sizeBytes)}</span><span>Modified {new Date(preview.modifiedAt).toLocaleString()}</span></div>{isBaseResume && <span className="label verified">Configured base resume</span>}</div>;
  if (preview.contentType === "data-url" && preview.dataUrl) return preview.fileType === "pdf" ? <PdfDocument preview={preview} /> : <div className="image-document"><img src={preview.dataUrl} alt={preview.name} /></div>;
  if (preview.contentType === "html" && preview.content) return <article className="document rich-document"><div className="document-meta"><span>{preview.relativePath}</span><span>{formatBytes(preview.sizeBytes)} · {new Date(preview.modifiedAt).toLocaleDateString()}</span>{isBaseResume && <span className="label verified">Configured base resume</span>}</div><div dangerouslySetInnerHTML={{ __html: sanitizeHtml(preview.content) }} />{preview.message && <p className="preview-note">{preview.message}</p>}</article>;
  const challengePractice = preview.name === "practice_labs.json" ? parseChallengePractice(preview.content) : null;
  if (challengePractice) return <ChallengePracticeDocument preview={preview} practice={challengePractice} focusAnchor={focusAnchor} />;
  const dataView = preview.name.toLowerCase().endsWith(".json") && preview.content ? dataViewOf(preview.content) : null;
  if (dataView) return <DataDocument preview={preview} nodes={dataView} />;
  const isMarkdown = preview.name.toLowerCase().endsWith(".md");
  if (isMarkdown) return <MarkdownDocument preview={preview} focusAnchor={focusAnchor} exportHere={exportHere} lineNotes={lineNotes} onExported={onExported} onSaved={onSaved} />;
  return <article className="document"><div className="document-meta"><span>{preview.relativePath}</span><span>{formatBytes(preview.sizeBytes)} · {new Date(preview.modifiedAt).toLocaleDateString()}</span>{isBaseResume && <span className="label verified">Configured base resume</span>}</div><pre>{preview.content}</pre></article>;
}

function ChallengePracticeDocument({ preview, practice, focusAnchor }: { preview: FilePreview; practice: ChallengePractice; focusAnchor?: string }) {
  const articleRef = useRef<HTMLElement>(null);
  const [filter, setFilter] = useUiState<ChallengeFilter>(`doc:${preview.relativePath}:filter`, "all");
  const [currentId, setCurrentId] = useState(practice.exercises[0]?.id ?? "");
  const [revealedHints, setRevealedHints] = useState<string[]>([]);
  const [solutionOpen, setSolutionOpen] = useState(false);
  const [showBackToTop, setShowBackToTop] = useState(false);
  const exercises = filterChallengeExercises(practice, filter);
  useEffect(() => {
    if (!focusAnchor) return;
    const target = practice.exercises.find((exercise) => exercise.id === focusAnchor || exercise.title === focusAnchor);
    if (target) { setFilter("all"); setCurrentId(target.id); }
  }, [focusAnchor, practice.exercises]);
  const current = exercises.find((exercise) => exercise.id === currentId) ?? exercises[0] ?? null;
  const currentIndex = current ? exercises.findIndex((exercise) => exercise.id === current.id) : -1;

  useEffect(() => {
    if (!exercises.some((exercise) => exercise.id === currentId)) setCurrentId(exercises[0]?.id ?? "");
  }, [filter, currentId, exercises]);

  useEffect(() => {
    setRevealedHints([]);
    setSolutionOpen(false);
  }, [current?.id]);

  useEffect(() => {
    const viewer = articleRef.current?.closest(".viewer-panel") as HTMLElement | null;
    if (!viewer) return;
    const sync = () => setShowBackToTop(viewer.scrollTop > 420);
    viewer.addEventListener("scroll", sync, { passive: true });
    sync();
    return () => viewer.removeEventListener("scroll", sync);
  }, []);

  function chooseExercise(id: string) {
    setCurrentId(id);
    const viewer = articleRef.current?.closest(".viewer-panel");
    viewer?.scrollTo({ top: Math.max(0, articleRef.current!.offsetTop - 18), behavior: "smooth" });
  }

  function step(direction: -1 | 1) {
    const next = exercises[Math.max(0, Math.min(exercises.length - 1, currentIndex + direction))];
    if (next) chooseExercise(next.id);
  }

  function resetReveals() {
    setRevealedHints([]);
    setSolutionOpen(false);
  }

  return <article ref={articleRef} className="document challenge-practice">
    <div className="document-meta">
      <span>{preview.relativePath}</span>
      <span>{formatBytes(preview.sizeBytes)} · {new Date(preview.modifiedAt).toLocaleDateString()}</span>
      <span className="label verified">Practice mode</span>
    </div>
    <header className="challenge-hero">
      <div><span className="eyebrow">Technical challenge</span><h2>{practice.title}</h2><p>{practice.company} · {practice.role}</p></div>
      <div className="challenge-mode"><small>Assessment mode</small><strong>{practice.assessmentMode.replaceAll("_", " ")}</strong><span>{practice.sourceBasis.replaceAll("_", " ")}</span></div>
    </header>
    {(practice.timeboxMinutes || practice.allowedTools.length > 0 || practice.constraints.length > 0 || practice.unknowns.length > 0) && <dl className="challenge-facts">
      {practice.timeboxMinutes && <div><dt>Time</dt><dd>{practice.timeboxMinutes} min</dd></div>}
      {practice.allowedTools.length > 0 && <div><dt>Tools</dt><dd>{practice.allowedTools.join(", ")}</dd></div>}
      {practice.constraints.length > 0 && <div><dt>Rules</dt><dd>{practice.constraints.join(" · ")}</dd></div>}
      {practice.unknowns.length > 0 && <div><dt>Not known yet</dt><dd>{practice.unknowns.join(" · ")}</dd></div>}
    </dl>}
    {!practice.realPromptSupplied && <p className="challenge-notice"><strong>Practice approximation.</strong> {practice.approximationNotice ?? "These exercises are based on the known process and role, not an employer-supplied assessment prompt."}</p>}
    <div className="challenge-toolbar">
      <div className="challenge-filters" aria-label="Filter challenge exercises">
        {([["all", "All"], ["coding", "Coding labs"], ["verbal", "Verbal scenarios"]] as Array<[ChallengeFilter, string]>).map(([value, label]) => <button key={value} className={filter === value ? "is-active" : ""} aria-pressed={filter === value} onClick={() => setFilter(value)}>{label}</button>)}
      </div>
      <div className="challenge-navigation">
        <label><span>Jump to exercise</span><select aria-label="Jump to challenge exercise" value={current?.id ?? ""} onChange={(event) => chooseExercise(event.target.value)}>{exercises.map((exercise) => <option key={exercise.id} value={exercise.id}>{exercise.title}</option>)}</select></label>
        <div className="challenge-stepper">
          <button disabled={currentIndex <= 0} onClick={() => step(-1)} aria-label="Previous exercise">←</button>
          <span>{exercises.length ? `${currentIndex + 1} of ${exercises.length}` : "No exercises"}</span>
          <button disabled={currentIndex < 0 || currentIndex >= exercises.length - 1} onClick={() => step(1)} aria-label="Next exercise">→</button>
        </div>
        <button className="challenge-reset" disabled={!revealedHints.length && !solutionOpen} onClick={resetReveals}>Reset reveals</button>
      </div>
    </div>
    {current ? <ChallengeExerciseCard exercise={current} revealedHints={revealedHints} solutionOpen={solutionOpen} onRevealHint={(key) => setRevealedHints((currentHints) => currentHints.includes(key) ? currentHints.filter((item) => item !== key) : [...currentHints, key])} onToggleSolution={() => setSolutionOpen((open) => !open)} /> : <div className="viewer-state">No exercises match this filter.</div>}
    {showBackToTop && <button className="question-back-top challenge-back-top" onClick={() => articleRef.current?.closest(".viewer-panel")?.scrollTo({ top: 0, behavior: "smooth" })}>↑ Top</button>}
  </article>;
}

function ChallengeExerciseCard({ exercise, revealedHints, solutionOpen, onRevealHint, onToggleSolution }: { exercise: ChallengeExercise; revealedHints: string[]; solutionOpen: boolean; onRevealHint: (key: string) => void; onToggleSolution: () => void }) {
  return <section className="panel challenge-exercise">
    <div className="challenge-exercise-heading">
      <div><span className={`challenge-type is-${exercise.type}`}>{exercise.type === "coding" ? "Coding / implementation" : "Verbal scenario"}</span><h3>{exercise.title}</h3></div>
      <div className="challenge-exercise-meta"><span>{exercise.difficulty}</span><strong>{exercise.timeboxMinutes} min</strong></div>
    </div>
    <p className="challenge-relevance"><strong>Why this fits the role</strong>{exercise.jobRelevance}</p>
    <ChallengeSection title="Challenge" content={exercise.prompt} />
    {exercise.starterContext && <ChallengeSection title={exercise.type === "coding" ? "Starter context" : "Answer setup"} content={exercise.starterContext} code={exercise.type === "coding"} />}
    <ChallengeList title="Requirements" items={exercise.requirements} />
    {exercise.expectedOutput && <ChallengeSection title="Expected output" content={exercise.expectedOutput} />}
    <ChallengeList title="Acceptance tests" items={exercise.acceptanceTests} />
    <div className="challenge-reveals">
      <h4>Progressive help</h4>
      {exercise.hints.map((hint, index) => {
        const key = `${exercise.id}-hint-${index}`;
        const open = revealedHints.includes(key);
        return <div className="challenge-reveal" key={key}><button aria-expanded={open} onClick={() => onRevealHint(key)}><span>{open ? "Hide" : "Reveal"} hint {index + 1}</span><span>{open ? "−" : "+"}</span></button>{open && <div className="challenge-reveal-content" dangerouslySetInnerHTML={{ __html: markdownHtml(hint) }} />}</div>;
      })}
      <div className="challenge-reveal is-solution"><button aria-expanded={solutionOpen} onClick={onToggleSolution}><span>{solutionOpen ? "Hide solution" : "Show solution"}</span><span>{solutionOpen ? "−" : "+"}</span></button>{solutionOpen && <div className="challenge-reveal-content"><div dangerouslySetInnerHTML={{ __html: markdownHtml(exercise.solution) }} /><h5>Why it works</h5><div dangerouslySetInnerHTML={{ __html: markdownHtml(exercise.explanation) }} /></div>}</div>
    </div>
    <div className="challenge-review-grid">
      <ChallengeList title="What the interviewer evaluates" items={exercise.evaluationCriteria} />
      <ChallengeList title="Common mistakes" items={exercise.commonMistakes} />
      <ChallengeList title="Likely follow-ups" items={exercise.followUpProbes} />
    </div>
    <div className="challenge-score"><h4>Self-scoring rubric</h4>{exercise.scoringRubric.map((item) => <div key={item.criterion}><strong>{item.points} pts</strong><span>{item.criterion}</span><p>{item.strongPerformance}</p></div>)}</div>
  </section>;
}

function ChallengeSection({ title, content, code = false }: { title: string; content: string; code?: boolean }) {
  const codeLanguage = inferCodeLanguage(content);
  return <section className="challenge-section"><h4>{title}</h4>{code
    ? <div dangerouslySetInnerHTML={{ __html: markdownHtml(`\`\`\`${codeLanguage}\n${content}\n\`\`\``) }} />
    : <div dangerouslySetInnerHTML={{ __html: markdownHtml(content) }} />}</section>;
}

function ChallengeList({ title, items }: { title: string; items: string[] }) {
  if (!items.length) return null;
  return <section className="challenge-section"><h4>{title}</h4><ul>{items.map((item) => <li key={item}>{item}</li>)}</ul></section>;
}

function MarkdownDocument({ preview, focusAnchor, exportHere, lineNotes, onExported, onSaved }: { lineNotes?: DocumentNotes; preview: FilePreview; focusAnchor?: string; exportHere: boolean; onExported: () => void; onSaved: (preview: FilePreview) => Promise<void> }) {
  const articleRef = useRef<HTMLElement>(null);
  const initialContent = preview.content ?? "";
  const [mode, setMode] = useState<"view" | "edit">("view");
  const [baseline, setBaseline] = useState(initialContent);
  const [draft, setDraft] = useState(initialContent);
  const [expectedModifiedAt, setExpectedModifiedAt] = useState(preview.modifiedAt);
  const [state, setState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [message, setMessage] = useState("");
  const [questionFilter, setQuestionFilter] = useUiState<QuestionFilter>(`doc:${preview.relativePath}:question-filter`, "all");
  const [currentQuestionId, setCurrentQuestionId] = useState<string | null>(null);
  const [backButtonPosition, setBackButtonPosition] = useState<{ left: number; top: number } | null>(null);
  const editable = /^(jobs|debrief|resumes|ready-to-send)\//.test(preview.relativePath);
  const isQuestionBank = preview.name === "question_bank.md";
  const isEvaluation = preview.name.toLowerCase() === "evaluation.md";
  const dirty = draft !== baseline;
  const canExport = /_Resume\.md$/i.test(preview.name) || preview.name === "cover_letter.md" || preview.name === "submission_checklist.md" || (preview.relativePath.startsWith("resumes/") && preview.name.toLowerCase().endsWith(".md"));
  const visibleMarkdown = isQuestionBank ? filterQuestionBank(draft, questionFilter) : draft;
  const questions = isQuestionBank ? parseQuestionBank(visibleMarkdown) : [];
  const questionKey = questions.map((question) => question.id).join("|");
  const markedHtml = useMemo(() => lineNotes ? markLines(sectionHeadings(markdownHtml(draft), true), lineNotes.notes) : null, [lineNotes?.notes, draft]);
  useEffect(() => {
    if (!focusAnchor || mode !== "view" || !articleRef.current) return;
    const normalized = focusAnchor.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 54);
    const target = articleRef.current.querySelector<HTMLElement>(`#question-${normalized}, #question-${normalized}-1, #heading-${normalized}`);
    const viewer = articleRef.current.closest(".viewer-panel") as HTMLElement | null;
    if (!target || !viewer) return;
    window.requestAnimationFrame(() => {
      const top = viewer.scrollTop + target.getBoundingClientRect().top - viewer.getBoundingClientRect().top - 92;
      viewer.scrollTo({ top: Math.max(0, top), behavior: "smooth" });
      target.classList.add("is-question-target");
      window.setTimeout(() => target.classList.remove("is-question-target"), 1300);
    });
  }, [focusAnchor, mode, questionKey]);

  useUnsavedEdits(dirty, () => { setDraft(baseline); setState("idle"); setMessage(""); });

  async function save() {
    if (!editable || !dirty || state === "saving") return;
    setState("saving");
    setMessage("");
    let saved: FilePreview;
    try {
      if (typeof window.sensei.files.saveMarkdown !== "function") throw new Error("The editor bridge is out of date. Fully quit Sensei and run npm run dev again.");
      saved = await window.sensei.files.saveMarkdown({ relativePath: preview.relativePath, content: draft, expectedContent: baseline, expectedModifiedAt });
      const content = saved.content ?? draft;
      setBaseline(content);
      setDraft(content);
      setExpectedModifiedAt(saved.modifiedAt);
      setState("saved");
      setMessage("");
      toast("Saved.");
      documentsChanged();
    } catch (caught) {
      setState("error");
      setMessage(messageOf(caught, "Unable to save this Markdown file."));
      return;
    }
    try { await onSaved(saved); }
    catch { setMessage("Saved locally. Rescan to refresh the sidebar."); }
  }

  async function reloadFromDisk() {
    if (dirty && !(await confirmDiscard("your unsaved changes and reload this file"))) return;
    try {
      const latest = await window.sensei.files.preview(preview.relativePath);
      const content = latest.content ?? "";
      setBaseline(content);
      setDraft(content);
      setExpectedModifiedAt(latest.modifiedAt);
      setState("idle");
      setMessage("");
      await onSaved(latest);
    } catch (caught) {
      setState("error");
      setMessage(messageOf(caught, "Unable to reload this Markdown file."));
    }
  }

  useEffect(() => {
    if (mode !== "edit") return;
    const saveShortcut = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") {
        event.preventDefault();
        void save();
      }
    };
    window.addEventListener("keydown", saveShortcut);
    return () => window.removeEventListener("keydown", saveShortcut);
  });

  useEffect(() => {
    if (!isQuestionBank || mode !== "view" || !articleRef.current) {
      setBackButtonPosition(null);
      return;
    }
    const viewer = articleRef.current.closest(".viewer-panel") as HTMLElement | null;
    if (!viewer) return;
    const syncNavigation = () => {
      const viewerRect = viewer.getBoundingClientRect();
      setBackButtonPosition(viewer.scrollTop > 420 ? { left: viewerRect.right - 82, top: viewerRect.bottom - 56 } : null);
      const threshold = viewerRect.top + 145;
      let active = questions[0]?.id ?? null;
      for (const question of questions) {
        const element = articleRef.current?.querySelector<HTMLElement>(`#${question.id}`);
        if (element && element.getBoundingClientRect().top <= threshold) active = question.id;
      }
      setCurrentQuestionId((current) => current === active ? current : active);
    };
    const observer = new ResizeObserver(syncNavigation);
    observer.observe(viewer);
    viewer.addEventListener("scroll", syncNavigation, { passive: true });
    window.addEventListener("resize", syncNavigation);
    syncNavigation();
    return () => {
      observer.disconnect();
      viewer.removeEventListener("scroll", syncNavigation);
      window.removeEventListener("resize", syncNavigation);
    };
  }, [isQuestionBank, mode, questionKey]);

  function jumpToQuestion(questionId: string) {
    const article = articleRef.current;
    const viewer = article?.closest(".viewer-panel") as HTMLElement | null;
    const target = article?.querySelector<HTMLElement>(`#${questionId}`);
    if (!article || !viewer || !target) return;
    const toolbarHeight = article.querySelector<HTMLElement>(".question-toolbar")?.offsetHeight ?? 72;
    const top = viewer.scrollTop + target.getBoundingClientRect().top - viewer.getBoundingClientRect().top - toolbarHeight - 18;
    viewer.scrollTo({ top: Math.max(0, top), behavior: "smooth" });
    setCurrentQuestionId(questionId);
    target.classList.add("is-question-target");
    window.setTimeout(() => target.classList.remove("is-question-target"), 1100);
  }

  function stepQuestion(direction: -1 | 1) {
    if (!questions.length) return;
    const currentIndex = Math.max(0, questions.findIndex((question) => question.id === currentQuestionId));
    const nextIndex = Math.max(0, Math.min(questions.length - 1, currentIndex + direction));
    jumpToQuestion(questions[nextIndex].id);
  }

  function backToTop() {
    const viewer = articleRef.current?.closest(".viewer-panel");
    viewer?.scrollTo({ top: 0, behavior: "smooth" });
  }

  // The document's actions sit above the sheet, not on it: the sheet holds only the document (#534).
  return <><div className="document-meta document-toolbar">
      {/* Saved is a toast, not a label that stays (U89); unsaved changes and a locked source stay visible. */}
      {(dirty || !editable) && <span className={`edit-status ${dirty ? "is-dirty" : ""}`}>{dirty ? "Unsaved changes" : "Source locked"}</span>}
      <span className="markdown-actions">
        {editable && <button className={`editor-button ${mode === "edit" ? "is-active" : ""}`} onClick={() => setMode(mode === "view" ? "edit" : "view")}>{mode === "view" ? "Edit" : "Done editing"}</button>}
        {mode === "edit" && <button className="editor-button" disabled={!dirty || state === "saving"} onClick={() => void save()}>{state === "saving" ? "Saving…" : "Save"}</button>}
        {mode === "edit" && <button className="editor-button" onClick={() => void reloadFromDisk()}>Reload</button>}
        {mode === "view" && canExport && exportHere && <MarkdownExportButton relativePath={preview.relativePath} onExported={onExported} />}
        {/* The file's path, size, and date live in the document's ⋯ menu, not a lone ? (U82, #324). */}
        <details className="jobs-more doc-more"><summary aria-label="File details" title="File details">⋯</summary><div className="jobs-more-menu menu"><p className="menu-note">{preview.relativePath}</p><p className="menu-note">{formatBytes(new Blob([draft]).size)} · {new Date(expectedModifiedAt).toLocaleDateString()}{editable ? "" : " · source file, read only"}</p>{!exportHere && canExport && <PdfFileItems source={preview.relativePath} />}</div></details>
      </span>
    </div>
  <article ref={articleRef} className={`document markdown-document markdown-workspace ${isQuestionBank ? "question-bank-document" : ""}`}>
    {message && <p className={`editor-message ${state === "error" ? "is-error" : ""}`} role="status">{message}</p>}
    {mode === "view" && isQuestionBank && <QuestionBankToolbar value={questionFilter} onChange={setQuestionFilter} questions={questions} currentQuestionId={currentQuestionId} onJump={jumpToQuestion} onStep={stepQuestion} />}
    {mode === "edit"
      ? <div className="markdown-editor-grid"><div className="editor-pane"><div className="editor-pane-title">Markdown <span>Ctrl/⌘ S to save</span></div><textarea aria-label={`Edit ${preview.name}`} value={draft} spellCheck="true" onChange={(event) => { setDraft(event.target.value); setState("idle"); setMessage(""); }} /></div><div className="editor-preview"><div className="editor-pane-title">Live preview</div><div dangerouslySetInnerHTML={{ __html: markdownHtml(draft) }} /></div></div>
      : isEvaluation
        ? <EvaluationDocument markdown={visibleMarkdown} />
        : markedHtml !== null
          ? <div onClick={(event) => { const button = (event.target as HTMLElement).closest<HTMLButtonElement>("button[data-line]"); if (button) lineNotes!.onAction(button.dataset.line!); }} dangerouslySetInnerHTML={{ __html: markedHtml }} />
        : <div className={isQuestionBank ? "question-bank-content" : undefined} dangerouslySetInnerHTML={{ __html: canExport ? sectionHeadings(markdownHtml(visibleMarkdown, questions), true) : markdownHtml(visibleMarkdown, questions) }} />}
    {isQuestionBank && backButtonPosition && createPortal(<button className="question-back-top" style={backButtonPosition} onClick={backToTop} aria-label="Back to top of question bank">↑ Top</button>, document.body)}
  </article></>;
}

function EvaluationDocument({ markdown }: { markdown: string }) {
  const requirements = parseEvaluationRequirements(markdown);
  const [openCategory, setOpenCategory] = useState<string | null>(null);
  if (!requirements.length) return <div dangerouslySetInnerHTML={{ __html: markdownHtml(markdown) }} />;
  const score = evaluationLabel(markdown, SCORE_NAME) ?? "Not recorded";
  const recommendation = evaluationLabel(markdown, /Apply Recommendation/i) ?? evaluationLabel(markdown, /Gate Status/i) ?? "Review the evidence breakdown";
  const confidence = evaluationLabel(markdown, /Fit Confidence/i) ?? "Not recorded";
  const insightSections = [
    ["Direct matches", /Direct Matches/i],
    ["Transferable evidence", /Transferable Evidence/i],
    ["Gaps and risks", /(?:Important Gaps|Gaps and Risks|Hard Blockers)/i],
    ["Tailoring rationale", /Tailoring Rationale/i],
  ] as const;
  const insights = insightSections
    .map(([title, pattern]) => ({ title, content: evaluationSection(markdown, pattern) }))
    .filter((section) => section.content);
  const audit = /<!-- jobsensei-application-audit:start -->([\s\S]*?)<!-- jobsensei-application-audit:end -->/i.exec(markdown)?.[1]?.trim() ?? "";
  const categories = Object.keys(evaluationCategoryLabels).map((category) => {
    const rows = requirements.filter((row) => row.category === category);
    const available = rows.reduce((sum, row) => sum + row.weight, 0);
    const earned = rows.reduce((sum, row) => sum + row.weight * (evaluationCredits[row.classification] ?? 0), 0);
    return { category, rows, available, earned };
  }).filter((group) => group.rows.length);
  const narrative = markdown
    .replace(/###\s+Requirement Scoring\s*\n[\s\S]*?(?=\n#{1,3}\s+|<!-- jobsensei-application-audit:start -->|$)/i, "")
    .replace(/<!-- jobsensei-application-audit:start -->[\s\S]*?<!-- jobsensei-application-audit:end -->/i, "")
    .trim();
  const activeCategory = openCategory ?? categories[0]?.category ?? null;
  function openCategoryDetails(category: string) {
    setOpenCategory(category);
    window.requestAnimationFrame(() => document.getElementById(`evaluation-category-${category}`)?.scrollIntoView({ behavior: "smooth", block: "nearest" }));
  }
  return <div className="evaluation-document">
    <section className="panel evaluation-summary" aria-label="Evaluation summary">
      <div className="evaluation-score"><span>Score</span><strong>{score.replace(/^.*?(\d(?:\.\d+)?\s*\/\s*5).*$/i, "$1")}</strong><small>Direct 100% · strong 75% · adjacent 55%</small></div>
      <div><span>Apply recommendation</span><strong>{recommendation}</strong></div>
      <div><span>Confidence</span><strong>{confidence}</strong></div>
    </section>
    <section className="evaluation-category-section">
      <div className="evaluation-section-heading"><div><span className="eyebrow">Category coverage</span><h2>Where the score comes from</h2></div><small>{requirements.length} scored requirements</small></div>
      <div className="evaluation-category-grid">{categories.map((group) => {
        const percent = group.available ? Math.round(group.earned / group.available * 100) : 0;
        return <button className={`panel evaluation-category ${activeCategory === group.category ? "is-active" : ""}`} type="button" key={group.category} aria-controls={`evaluation-category-${group.category}`} aria-expanded={activeCategory === group.category} onClick={() => openCategoryDetails(group.category)}><span>{evaluationCategoryLabels[group.category]}</span><strong>{group.earned.toFixed(1)} <small>/ {Math.round(group.available)}%</small></strong><span className="evaluation-category-bar" aria-label={`${percent}% credit`}><i style={{ width: `${percent}%` }} /></span><small>{percent}% of available credit · View requirements</small></button>;
      })}</div>
    </section>
    {insights.length > 0 && <section className="evaluation-insights"><div className="evaluation-section-heading"><div><span className="eyebrow">Decision context</span><h2>What matters most</h2></div></div><div>{insights.map((section) => <article key={section.title}><h3>{section.title}</h3><div dangerouslySetInnerHTML={{ __html: markdownHtml(section.content) }} /></article>)}</div></section>}
    <section className="evaluation-requirements">
      <div className="evaluation-section-heading"><div><span className="eyebrow">Requirement breakdown</span><h2>Evidence by requirement</h2></div><small>Open a category to inspect its evidence</small></div>
      {categories.map((group) => <details id={`evaluation-category-${group.category}`} key={group.category} open={activeCategory === group.category} onToggle={(event) => { if (event.currentTarget.open) setOpenCategory(group.category); }}><summary><span>{evaluationCategoryLabels[group.category]}</span><small>{group.rows.length} requirements · {group.earned.toFixed(1)} / {Math.round(group.available)}%</small></summary><div className="evaluation-requirement-list">{group.rows.map((row, rowIndex) => <article className="evaluation-requirement" key={`${row.requirement}-${rowIndex}`}><div><span className={`evaluation-classification is-${row.classification}`}>{row.classification.replaceAll("_", " ")}</span>{row.material && <span className="evaluation-material">Material</span>}<strong>{row.requirement}</strong></div><dl><div><dt>Weight</dt><dd>{Math.round(row.weight)}%</dd></div><div><dt>Evidence</dt><dd><code>{row.evidence || "No eligible evidence"}</code></dd></div></dl></article>)}</div></details>)}
    </section>
    {audit && <details className="evaluation-audit"><summary><span>Application audits and review warnings</span><small>Resume, cover letter, and grounding details</small></summary><div dangerouslySetInnerHTML={{ __html: markdownHtml(audit) }} /></details>}
    <details className="evaluation-source-notes"><summary>Full evaluation notes</summary><div dangerouslySetInnerHTML={{ __html: markdownHtml(narrative) }} /></details>
  </div>;
}

type QuestionFilter = "all" | "primary" | "followups" | "later" | "ask";

function QuestionBankToolbar({ value, onChange, questions, currentQuestionId, onJump, onStep }: { value: QuestionFilter; onChange: (value: QuestionFilter) => void; questions: QuestionEntry[]; currentQuestionId: string | null; onJump: (questionId: string) => void; onStep: (direction: -1 | 1) => void }) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const options: Array<[QuestionFilter, string]> = [["all", "All"], ["primary", "Primary"], ["followups", "Follow-ups"], ["later", "Later round"], ["ask", "Questions to ask"]];
  const normalizedQuery = query.trim().toLowerCase();
  const matches = questions.filter((question) => !normalizedQuery || `${question.text} ${question.section}`.toLowerCase().includes(normalizedQuery));
  const currentIndex = questions.findIndex((question) => question.id === currentQuestionId);
  function choose(question: QuestionEntry) {
    onJump(question.id);
    setQuery("");
    setOpen(false);
  }
  return <div className="question-toolbar">
    <div className="question-filters" aria-label="Filter interview questions">{options.map(([id, label]) => <button key={id} className={value === id ? "is-active" : ""} aria-pressed={value === id} onClick={() => { onChange(id); setQuery(""); setOpen(false); }}>{label}</button>)}</div>
    <div className="question-navigation">
      <div className="question-jump" onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false); }}>
        <input
          aria-label="Jump to an interview question"
          aria-autocomplete="list"
          aria-controls="question-jump-results"
          aria-expanded={open}
          placeholder="Jump to question…"
          value={query}
          onFocus={() => setOpen(true)}
          onChange={(event) => { setQuery(event.target.value); setOpen(true); setActiveIndex(0); }}
          onKeyDown={(event) => {
            if (event.key === "ArrowDown") { event.preventDefault(); setOpen(true); setActiveIndex((index) => Math.max(0, Math.min(matches.length - 1, index + 1))); }
            if (event.key === "ArrowUp") { event.preventDefault(); setActiveIndex((index) => Math.max(0, index - 1)); }
            if (event.key === "Enter" && open && matches[activeIndex]) { event.preventDefault(); choose(matches[activeIndex]); }
            if (event.key === "Escape") setOpen(false);
          }}
        />
        {open && <div className="question-jump-results" id="question-jump-results" role="listbox">
          {matches.length === 0 && <span className="question-jump-empty">No matching questions</span>}
          {matches.map((question, index) => <div key={question.id}>
            {(index === 0 || matches[index - 1].section !== question.section) && <span className="question-result-section">{question.section}</span>}
            <button className={index === activeIndex ? "is-active" : ""} role="option" aria-selected={question.id === currentQuestionId} title={question.text} onMouseEnter={() => setActiveIndex(index)} onClick={() => choose(question)}>{question.text}</button>
          </div>)}
        </div>}
      </div>
      <div className="question-stepper">
        <button disabled={currentIndex <= 0} onClick={() => onStep(-1)} aria-label="Previous question">←</button>
        <span>{questions.length ? `Question ${Math.max(0, currentIndex) + 1} of ${questions.length}` : "No questions"}</span>
        <button disabled={currentIndex < 0 || currentIndex >= questions.length - 1} onClick={() => onStep(1)} aria-label="Next question">→</button>
      </div>
    </div>
  </div>;
}

function filterQuestionBank(markdown: string, filter: QuestionFilter): string {
  if (filter === "all") return markdown;
  const lines = markdown.replaceAll("\r\n", "\n").split("\n");
  const preamble: string[] = [];
  const sections: Array<{ heading: string; lines: string[] }> = [];
  let current: { heading: string; lines: string[] } | null = null;
  for (const line of lines) {
    const heading = /^##\s+(.+)$/.exec(line);
    if (heading) {
      current = { heading: heading[1].toLowerCase(), lines: [line] };
      sections.push(current);
    } else if (current) current.lines.push(line);
    else preamble.push(line);
  }
  const matches = (heading: string): boolean => {
    if (filter === "primary") return /primary(?:.*round)?|recruiter|hiring.manager|customer.facing|behavioral/i.test(heading);
    if (filter === "followups") return /follow.?up/i.test(heading);
    if (filter === "later") return /secondary|later.round|technical|domain/i.test(heading);
    return /questions to ask|reverse/i.test(heading);
  };
  const selected = sections.filter((section) => matches(section.heading));
  if (!selected.length) return `${preamble.join("\n")}\n\n## No matching section\n\nThis legacy question bank does not label questions for this filter.`;
  return [...preamble, ...selected.flatMap((section) => ["", ...section.lines])].join("\n");
}

export function PdfTextSizeSelect({ value, onChange, disabled }: { value: PdfTextSize; onChange: (value: PdfTextSize) => void; disabled: boolean }) {
  return <label className="pdf-text-size"><span>PDF text</span><select aria-label="PDF text size" value={value} disabled={disabled} onChange={(event) => onChange(event.target.value as PdfTextSize)}><option value="auto">Automatic</option><option value="large">5% larger</option><option value="largest">10% larger</option></select></label>;
}

/**
 * Downloads one document's PDF (#236): an out-of-date or missing PDF is made first, then a save dialog opens for that
 * one file. Returns where it was saved, or null when cancelled.
 */
/**
 * One document's PDF, saved in the job's own folder (`jobs/<id>/pdfs/`), never copied elsewhere (U136, #303): a missing
 * or out-of-date PDF is made; a current one is left as it is. Returns the PDF's workspace path.
 */
export async function saveDocumentPdf(source: string, textSize: PdfTextSize = DEFAULT_PDF_TEXT_SIZE): Promise<string> {
  const jobId = source.split("/")[1] ?? "";
  const current = (await window.sensei.files.pdfFreshness(jobId).catch(() => [] as PdfFreshness[])).find((item) => item.source === source && item.state === "current" && item.pdf);
  if (current?.pdf) { toast("This PDF is already up to date in the job's PDFs."); return current.pdf; }
  const pdf = (await window.sensei.files.exportMarkdownPdf(source, textSize)).relativePath;
  pdfsCreated(source);
  documentsChanged();
  toast(`PDF saved in the job: ${pdf.split("/").slice(-2).join("/")}.`);
  return pdf;
}

/**
 * The one way a PDF leaves the app for an application (#536): in the job's header, on every tab, a chip you drag onto the
 * application's file field or press to open (#823). The header's main button makes the PDFs (U208), so nothing shows before that. One older
 * than the last edit says so, with Update; it still drags, since the user may want the sent version.
 */
/** A cover letter's Markdown, by its file name. */
export const isLetterFile = (path: string) => /(^|\/)cover_letter\.md$/i.test(path);

export function PdfChips({ jobId, onOpen }: { jobId: string; onOpen: (path: string) => void }) {
  const made = usePdfFreshness(jobId).filter((entry) => entry.pdf && entry.source.startsWith(`jobs/${jobId}/`) && (FEATURES.coverLetters || !isLetterFile(entry.source)));
  if (!made.length) return null;
  return <div className="pdf-chips">{made.map((entry) => <PdfChip key={entry.source} pdf={entry} onOpen={onOpen} />)}</div>;
}
function PdfChip({ pdf, onOpen }: { pdf: PdfFreshness; onOpen: (path: string) => void }) {
  const source = pdf.source;
  const [working, setWorking] = useState(false);
  if (!pdf.pdf) return null;
  const path = pdf.pdf;
  const make = () => { setWorking(true); void saveDocumentPdf(source).catch((caught: unknown) => toast(messageOf(caught, "Couldn't make the PDF."))).finally(() => setWorking(false)); };
  return <FileChip kind={pdf.kind} file={path} type="PDF" state={pdf.state} onOpen={onOpen} working={working} onUpdate={make} />;
}

/** The draggable file itself: a job's PDF, or a file sent without an application in the app (#835, #836). */
function FileChip({ kind, file, type, state, onOpen, working, onUpdate }: { kind: PdfFreshness["kind"]; file: string; type: string; state: PdfFreshness["state"]; onOpen: (path: string) => void; working: boolean; onUpdate?: () => void }) {
  const what = kind === "resume" ? "resume" : "cover letter";
  const stale = state === "stale";
  return <span className={`pdf-chip${stale ? " is-stale" : ""}`}>
    <MenuButton className="pdf-chip-file-place" listClassName="tab-menu-list" label={`The ${what} ${type}`} choices={[{ id: "open", label: `Open the ${type}`, run: () => onOpen(file) }, ...pdfFileActions({ pdf: file, kind, state }, type)]} buttonProps={{ className: "pdf-chip-file", draggable: true, title: stale ? `Made before your last edit. Drag it onto a file field, or Update first.` : `${file.split("/").pop()}: drag it onto the application's file field, or press to open it`,
      onDragStart: (event) => { event.preventDefault(); window.sensei.files.startPdfDrag(file); } }}>
      <svg aria-hidden="true" width="14" height="14" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round"><path d="M5 2h7l4 4v12H5z" /><path d="M12 2v4h4" /></svg>
      <span className="pdf-chip-text"><strong>{kind === "resume" ? "Resume" : "Cover letter"} {type}</strong><small>{stale ? "Out of date" : "Drag or open"}</small></span>
    </MenuButton>
    {stale && onUpdate && <button className="editor-button" disabled={working} onClick={onUpdate} aria-label={`Update the ${what} PDF`}>{working ? "Updating…" : "Update"}</button>}
  </span>;
}

/** A file sent without an application in the app; a Markdown source without its PDF gets the button that makes it. */
export function ReadyChip({ kind, source, send, state, canMake, onOpen, onMade }: { kind: PdfFreshness["kind"]; source: string; send: string | null; state: PdfFreshness["state"]; canMake: boolean; onOpen: (path: string) => void; onMade: () => void }) {
  const [making, setMaking] = useState(false);
  const what = kind === "resume" ? "resume" : "cover letter";
  async function make() {
    setMaking(true);
    try { await window.sensei.files.exportMarkdownPdf(source, DEFAULT_PDF_TEXT_SIZE); documentsChanged(); onMade(); toast(`The ${what} PDF is ready.`); }
    catch (caught) { toast(messageOf(caught, "Couldn't make the PDF.")); }
    finally { setMaking(false); }
  }
  if (!send) return canMake ? <button className="btn-primary" disabled={making} onClick={() => void make()}>{making ? "Making the PDF…" : `Make ${what} PDF`}</button> : null;
  return <FileChip kind={kind} file={send} type={/\.pdf$/i.test(send) ? "PDF" : "Word file"} state={state} onOpen={onOpen} working={making} onUpdate={canMake ? () => void make() : undefined} />;
}

/** What can be done with a finished PDF's file, in its chip and in its document's ⋯ menu (#127, U208). Copying an out-of-date one asks first. */
export function pdfFileActions({ pdf, kind: document, state }: { pdf: string; kind: string; state: string }, type = "PDF"): MenuChoice[] {
  const kind = document === "resume" ? "resume" : "cover letter";
  async function copyPath() {
    if (state === "stale" && !await askConfirm({ title: `Copy the out-of-date ${kind} PDF?`, body: "It was made before your last edit, so it has the old text. Update it first to send the new one.", confirmLabel: "Copy anyway", risk: "old" })) return;
    try { await window.sensei.files.copyPdfPath(pdf); toast(`The ${kind} ${type}'s path is copied.`); }
    catch (caught) { toast(messageOf(caught, "Couldn't copy the path.")); }
  }
  return [
    { id: "show", label: `Show the ${type} in ${navigator.userAgent.includes("Mac") ? "Finder" : "Explorer"}`, run: () => void window.sensei.files.revealPdf(pdf).catch((caught: unknown) => toast(messageOf(caught, "Couldn't show the PDF."))) },
    { id: "copy", label: `Copy the ${type}'s path`, run: () => void copyPath() },
  ];
}
function PdfFileItems({ source }: { source: string }) {
  const item = usePdfFreshness(source.split("/")[1] ?? null).find((entry) => entry.source === source);
  if (!item?.pdf) return null;
  return <>{pdfFileActions({ ...item, pdf: item.pdf }).map((action) => <button key={action.id} className="menu-item" onClick={action.run}>{action.label}</button>)}</>;
}

function MarkdownExportButton({ relativePath, onExported }: { relativePath: string; onExported: () => void }) {
  const stale = usePdfFreshness(relativePath.startsWith("jobs/") ? relativePath.split("/")[1] ?? null : null).some((item) => item.source === relativePath && item.state === "stale");
  const announce = useAnnounce();
  const [state, setState] = useState<"idle" | "working" | "done" | "warning" | "error">("idle");
  const [message, setMessage] = useState("");
  const [textSize, setTextSize] = useState<PdfTextSize>(DEFAULT_PDF_TEXT_SIZE);
  // Recruiter Edition: start from the recruiter's default PDF text size (Settings → Defaults for every candidate).
  useEffect(() => { if (FEATURES.candidates) void window.sensei.candidates.recruiterSettings().then((settings) => setTextSize(settings.defaults.pdfTextSize), () => undefined); }, []);
  async function exportPdf() {
    setState("working");
    try {
      const result = await window.sensei.files.exportMarkdownPdf(relativePath, textSize);
      const pageUse = result.pageFillRatio === null ? "" : `, ${Math.round(result.pageFillRatio * 100)}% page use`;
      setState(result.validationStatus === "passed" ? "done" : "warning");
      // Done is a toast; only a PDF that needs a look (two pages) keeps a note beside the button (U89).
      setMessage(result.validationStatus === "passed" ? "" : `${result.pageCount} pages${pageUse}: review the PDF`);
      toast(`PDF saved (${result.pageCount} page${result.pageCount === 1 ? "" : "s"}).`);
      pdfsCreated(relativePath);
      documentsChanged();
      onExported();
    } catch (caught) {
      setState("error");
      setMessage(messageOf(caught, "PDF export failed."));
      announce(`PDF export failed: ${messageOf(caught, "unknown error")}`);
    }
  }
  return <span className="markdown-actions"><PdfTextSizeSelect value={textSize} onChange={setTextSize} disabled={state === "working"} /><button className="export-button" disabled={state === "working"} onClick={() => void exportPdf()}>{state === "working" ? "Creating PDF…" : stale ? "Update PDF" : "Approve & Export PDF"}</button>{stale && state !== "working" ? <span className="export-message is-stale" role="status">PDF out of date</span> : message && <span className={`export-message ${state === "error" ? "is-error" : ""}`} title={message}>{state === "done" ? "PDF saved" : state === "warning" ? message : message}</span>}</span>;
}

/** Beside the finished page of a document that is longer than it may be (#799). */
export const pagesTooLong = (name: string, page: Pick<PagePreview, "pages" | "allowedPages">) =>
  `The ${name} takes ${page.pages} pages and may take ${page.allowedPages}.`;

/**
 * A drafted resume or letter as its PDF will look (#799), drawn by the code that makes the PDF. Looking at it saves
 * nothing. `text` is the document's words: when they change, the page is drawn again.
 */
/** A section's title is a bold line in the file ("SKILLS"); a screen reader hears it as a heading. The name at the top is none. */
export function sectionHeadings(html: string, top: boolean): string {
  return html.replace(/<p>(<strong>(?:[A-Z]{3,}\b|(?:Summary|Profile|Skills|Experience|Education|Projects|Certifications)\b)[^<]*<\/strong><\/p>)/g, (found, rest: string, at: number) => top && at === 0 ? found : `<p role="heading" aria-level="2">${rest}`);
}

export function FinishedPage({ path, name, text, textSize }: { path: string; name: string; text: string; textSize: PdfTextSize }) {
  const [page, setPage] = useState<PagePreview | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    setProblem(null);
    void window.sensei.files.previewPdf(path, textSize).then((next) => { if (!cancelled) setPage(next); }, (caught: unknown) => { if (!cancelled) setProblem(messageOf(caught, "The page could not be drawn.")); });
    return () => { cancelled = true; };
  }, [path, text, textSize]);
  if (problem) return <Problem>{problem}</Problem>;
  if (!page) return <Loading>Drawing the page…</Loading>;
  return <>
    {page.tooLong && <Problem>{pagesTooLong(name, page)}</Problem>}
    <div role="img" aria-label={`The ${name} as its PDF will look, ${page.pages} page${page.pages === 1 ? "" : "s"}`}><PdfDocument preview={{ dataUrl: page.dataUrl }} /></div>
  </>;
}


/** Compare with base (#839): the base page and this job's page beside each other, the differing words marked. */
export function ComparePages({ path, name, text, textSize }: { path: string; name: string; text: string; textSize: PdfTextSize }) {
  const [pages, setPages] = useState<ComparedPages | null | undefined>(undefined);
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    setProblem(null);
    void window.sensei.files.comparePages(path, textSize).then((next) => { if (!cancelled) setPages(next); }, (caught: unknown) => { if (!cancelled) setProblem(messageOf(caught, "The pages could not be drawn.")); });
    return () => { cancelled = true; };
  }, [path, text, textSize]);
  if (problem) return <Problem>{problem}</Problem>;
  if (pages === undefined) return <Loading>Drawing both pages…</Loading>;
  if (!pages) return <p className="doc-inline-empty">{theirWords(`There is no base ${name} to compare with.`)}</p>;
  return <div className="compare-pages">
    {!pages.changed && <p className="compare-same" role="status">{theirWords(`This ${name} is the same as your base ${name}, word for word.`)}</p>}
    <section><h3>{theirWords(`Your base ${name}`)}</h3>{pages.changed > 0 && <p className="muted">Red: not in this job's {name}</p>}<PdfDocument preview={{ dataUrl: pages.base }} /></section>
    <section><h3>This job's {name}</h3>{pages.changed > 0 && <p className="muted">{theirWords(`Green: not in your base ${name}`)}</p>}<PdfDocument preview={{ dataUrl: pages.draft }} /></section>
  </div>;
}

function PdfDocument({ preview }: { preview: Pick<FilePreview, "dataUrl"> }) {
  const hostRef = useRef<HTMLDivElement>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    setError(null);
    if (!hostRef.current || !preview.dataUrl) return;
    hostRef.current.replaceChildren();
    const bytes = Uint8Array.from(atob(preview.dataUrl.split(",")[1] ?? ""), (char) => char.charCodeAt(0));
    void pdfjsLib.getDocument({ data: bytes }).promise.then(async (pdf: any) => {
      for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
        if (cancelled || !hostRef.current) return;
        const page = await pdf.getPage(pageNumber);
        // As many dots as the screen has, so the text is as sharp as the app's own.
        const dots = Math.max(1, window.devicePixelRatio || 1);
        const viewport = page.getViewport({ scale: 1.25 * dots });
        const canvas = document.createElement("canvas");
        canvas.className = "pdf-page";
        canvas.width = viewport.width;
        canvas.height = viewport.height;
        canvas.style.width = `${viewport.width / dots}px`;
        hostRef.current.appendChild(canvas);
        await page.render({ canvas, viewport }).promise;
      }
    }).catch((caught: unknown) => { if (!cancelled) setError(messageOf(caught, "Unable to render this PDF.")); });
    return () => { cancelled = true; };
  }, [preview.dataUrl]);
  return <div className="pdf-document">{error ? <div className="unsupported-state"><h2>PDF preview unavailable</h2><p>{error}</p></div> : <div className="pdf-pages" ref={hostRef} />}</div>;
}
