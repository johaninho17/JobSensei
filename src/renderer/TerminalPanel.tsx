import { AgyLineBox } from "./AgyLine";
import { leaveLine, lineInView, useAgyLine, type LineRef } from "./agy-line";
import { useEffect, useRef, useState } from "react";
import { AGY_PRIVACY, GetAgy } from "./GetAgy";
import { looksLikePastedPosting } from "../shared/paste-limits";
import type { AddJobPrefill } from "./AddJobPanel";
import { formatElapsed } from "../shared/duration";
import { markdownHtml, sanitizeHtml } from "./markdown";
import { clearChatHistory, loadChatHistory, saveChatHistory, type ChatEntry, type PastedBlock } from "./chat-history";
import { agyScreenStep, agyWaitsOnScreen, chatRunState, drawnScreenText } from "../shared/job-queue";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import { type RunStatus } from "../shared/schemas";
import { type JobAction } from "./job-actions";
import "@xterm/xterm/css/xterm.css";
import { agyChat, consoleInput, watchConsole } from "./agy-chat";
import { waitForAgyReady } from "./agy-ready";
import { modelName, taskForAction } from "../shared/agy-models";
import { type PromptRequest, type QueueJob, formatRelativeDate, messageOf } from "./app-shared";
import { savedStore } from "./ui-state";
import { useDismiss } from "./menu-dismiss";

function stripAnsi(raw: string): string {
  return raw
    .replace(/\x1b\[[0-9;?]*[a-zA-Z]/g, "")
    .replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, "")
    .replace(/\x1b[()][AB012]/g, "")
    .replace(/[\x00-\x08\x0b-\x0c\x0e-\x1f\x7f]/g, "")
    .replace(/\r+/g, "\n");
}

const formatDuration = (ms: number) => formatElapsed(ms / 1000);

/** Agy's reply as Markdown; links to local files show as their names (they open from the job page, not the chat). */
/** Whether Agy's turn is the request a chat entry sent (prompts are compared by their start, spaces ignored). */
export function sameRequest(sent: string, turnPrompt: string): boolean {
  const norm = (value: string) => value.replace(/\s+/g, " ").trim().slice(0, 60);
  const a = norm(sent);
  const b = norm(turnPrompt);
  return Boolean(a && b) && (a.startsWith(b) || b.startsWith(a));
}

function replyHtml(reply: string): string {
  return sanitizeHtml(markdownHtml(reply.replace(/\[([^\]]+)\]\(file:[^)]+\)/g, "$1")));
}

/** Agy's steps for one request: all of them while it works, then folded to a count. */
function ChatSteps({ steps, running }: { steps: string[]; running: boolean }) {
  const list = <ol className="chat-steps">{steps.map((step, index) => <li key={index} className={running && index === steps.length - 1 ? "is-current" : undefined}>{step}</li>)}</ol>;
  if (running) return list;
  return <details className="chat-steps-fold"><summary>{steps.length} step{steps.length === 1 ? "" : "s"}</summary>{list}</details>;
}

export const RUN_KIND_LABEL: Record<RunStatus["kind"], string> = { fetch: "Job posting read", application: "Application", interview: "Interview prep" };
export const RUN_STATE_LABEL: Record<RunStatus["state"], string> = { running: "Running", passed: "Passed", warnings: "Passed with warnings", failed: "Needs fixes" };

/** The latest pipeline run, refreshed every few seconds while the Agy panel is open. */
function RunStatusBar({ run, onOpen }: { run: RunStatus | null; onOpen: (run: RunStatus) => void }) {
  // The run comes from the app's one run watcher; only the elapsed time ticks here, and only while a run is going.
  const [now, setNow] = useState(Date.now());
  const running = run?.state === "running";
  useEffect(() => {
    if (!running) return;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [running]);
  if (!run) return null;
  const elapsed = Math.max(0, Math.round((now - Date.parse(run.at)) / 1000));
  const duration = run.state === "running" ? formatElapsed(elapsed) : run.durationSeconds !== null ? formatElapsed(run.durationSeconds) : null;
  const when = run.state === "running" ? null : formatRelativeDate(run.at);
  const toCheck = run.issues.length;
  // No count here (U207): the job's header owns the count from its latest check; this run's saved findings can be older.
  const line = <>
    <span className="run-dot" aria-hidden="true" />
    {/* The workspace's latest run, whichever job is open, so a finished one says it is the last run (U207). */}
    {!running && <span className="run-last">Last run ·</span>}
    <strong>{RUN_KIND_LABEL[run.kind]}</strong>
    <span className="run-label" title={run.label}>{run.label}</span>
    {running ? <span className="run-when tabular">{duration}</span> : run.state === "passed" ? <span className="run-done" aria-label="Done">✓</span> : toCheck > 0 ? <span className={`run-count is-${run.state}`}>{RUN_STATE_LABEL[run.state]}</span> : null}
  </>;
  // A running job is one live line; a finished one is one line that opens for details (U89). A failed run opens.
  if (running) return <section className="run-status is-running" aria-label="Latest run" aria-live="polite"><div className="run-status-line">{line}</div></section>;
  return <details className={`run-status is-${run.state}`} aria-label="Latest run" open={run.state === "failed"}>
    <summary className="run-status-line">{line}</summary>
    <p className="run-status-meta">{[toCheck > 0 && run.state !== "passed" ? null : RUN_STATE_LABEL[run.state], duration, run.model ? modelName(run.model) : null, run.fitScore !== null ? `fit ${run.fitScore.toFixed(1)}` : null, run.gate, when].filter(Boolean).join(", ")}{run.jobId && run.kind !== "fetch" && <> · <button className="btn-link" onClick={() => onOpen(run)}>Open</button></>}</p>
    {toCheck > 0 && <ul className="run-issues">{run.issues.map((issue, index) => <li key={`${issue.code}-${index}`} className={`is-${issue.severity}`}>{issue.message}</li>)}</ul>}
  </details>;
}

type AgyPanelTask = NonNullable<PromptRequest["task"]>;

/**
 * Said when the panel switches to Console because Agy waits on its own screen (U207): what Agy is, why it asks, and
 * which keys answer it. Agy's first run asks for a colour scheme and a sign-in; no Agy setting skips them.
 */
export const AGY_SCREEN_NOTE = "Agy, the AI that drafts your applications, needs you on its own screen: first-time setup, sign-in, or an approval. The screen may call itself Antigravity or Gemini. Use ↑ and ↓ to choose and Enter to confirm, then switch back to Chat.";
/** Said on Chat while Agy still waits on its own screen (U207), so going back to Chat never hides that Agy is stuck. */
export const AGY_WAITING_BANNER = "Agy needs you on its own screen before it can do anything.";

export function TerminalPanel({ jobOnScreen, latestRun, cwd, historyKey, selectedJobFiles, selectedCareerPaths, theme, visible, signIn = false, signInStarts = 0, agyMissing = false, agyInstalling = false, onClose, jobActions, promptRequest, onPromptHandled, onInsertPrompt, onOpenRun, onShowLine, onQueueJob, onAddJob, busyLabel }: { /** The job whose page is open; null anywhere else. */ jobOnScreen: string | null; latestRun: RunStatus | null; onOpenRun: (run: RunStatus) => void; /** Brings the page of a line's job to the front. */ onShowLine: (about: LineRef) => void; onQueueJob: QueueJob; /** Opens the add-job panel (#516); null in the Recruiter Edition, which queues from the chat. */ onAddJob: ((prefill: AddJobPrefill) => void) | null; busyLabel: string | null; cwd: string; /** The open workspace (or candidate) folder: one chat history each. */ historyKey: string; selectedJobFiles: string[]; selectedCareerPaths: string[]; theme: "dark" | "light"; visible: boolean; /** First setup (#576): Agy's own screen alone, without the chat, run card and panel controls. */ signIn?: boolean; /** Changes each time the sign-in starts, to give Agy's screen the keyboard. */ signInStarts?: number; /** Agy isn't on this computer: the panel offers to get it from Google (#646). */ agyMissing?: boolean; agyInstalling?: boolean; onClose: () => void; jobActions: JobAction[]; promptRequest: PromptRequest | null; onPromptHandled: (id: number) => void; onInsertPrompt: (action: JobAction) => void }) {
  // One line of a resume or letter takes the chat's place while the person asks about it (U229).
  const { about } = useAgyLine();
  const aboutLine = visible && !signIn && !agyMissing ? lineInView(about, jobOnScreen) : null;
  const hostRef = useRef<HTMLDivElement>(null);
  const terminalRef = useRef<Terminal | null>(null);
  const fitRef = useRef<FitAddon | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const [status, setStatus] = useState("Starting terminal…");
  const [terminalReady, setTerminalReady] = useState(false);
  const terminalReadyRef = useRef(false);
  const [agyActive, setAgyActive] = useState(false);
  const [promptNotice, setPromptNotice] = useState("");
  const handledPromptId = useRef(0);
  const [viewMode, setViewMode] = useState<"chat" | "console">("chat");
  // Agy's own screens (first-run colour scheme and terms, sign-in, trust, file approvals) only show in Console; when
  // Agy is waiting on one, the panel switches there and says why, so nobody answers a screen they can't see.
  const [consoleNote, setConsoleNote] = useState<string | null>(null);
  // Once per waiting screen: switching back to Chat while it waits keeps Chat.
  const toldAboutScreen = useRef(false);
  const [agyWaiting, setAgyWaiting] = useState(false);
  // Agy just arrived (#646): the panel ran a plain shell until now, so start Agy and show its screen for the sign-in.
  const wasMissing = useRef(agyMissing);
  useEffect(() => {
    if (wasMissing.current && !agyMissing) {
      terminalRef.current?.reset();
      void window.sensei.terminal.restart().then((res) => { setAgyActive(Boolean(res?.agyStarted)); setViewMode("console"); }).catch(() => undefined);
    }
    wasMissing.current = agyMissing;
  }, [agyMissing]);
  // Polled in both views and at once, so Chat shows the banner whatever its history holds (U207).
  useEffect(() => {
    const check = () => {
      void window.sensei.terminal.status().then((state) => {
        const waiting = agyWaitsOnScreen(state);
        setAgyWaiting(waiting);
        const step = agyScreenStep({ waiting, told: toldAboutScreen.current, view: viewMode });
        toldAboutScreen.current = step.told;
        if (step.note !== "keep") setConsoleNote(step.note === "show" ? AGY_SCREEN_NOTE : null);
        if (!step.switchToConsole) return;
        setViewMode("console");
        window.setTimeout(() => fitRef.current?.fit(), 60);
      }).catch(() => undefined);
    };
    check();
    const timer = window.setInterval(check, 3000);
    return () => window.clearInterval(timer);
  }, [viewMode]);
  const signInRef = useRef(signIn);
  signInRef.current = signIn;
  // Setup's own directions say what to do on Agy's screen; afterwards the panel opens on Chat as usual.
  useEffect(() => { if (!signIn) return; return () => { setViewMode("chat"); setConsoleNote(null); }; }, [signIn]);
  const showConsole = signIn || viewMode === "console";
  const [chatInput, setChatInput] = useState("");
  const [pastedAttachment, setPastedAttachment] = useState<PastedBlock | null>(null);
  const [expandedPastes, setExpandedPastes] = useState<Record<string, boolean>>({});
  const [expandedRawLogs, setExpandedRawLogs] = useState<Record<string, boolean>>({});
  const [liveNow, setLiveNow] = useState(Date.now());
  const chatStreamRef = useRef<HTMLDivElement>(null);
  const activeAsstIdRef = useRef<string | null>(null);
  const lastOutputAtRef = useRef(0);
  const activeStartedAtRef = useRef(0);
  const beginChatRunRef = useRef<(text: string, label?: string, attachedPaste?: PastedBlock, fromQueue?: boolean) => string>(() => "");
  const finishChatRunRef = useRef<(status: "success" | "error", note?: string) => void>(() => undefined);
  // No greeting (#212): an empty chat is just the input. Earlier entries for this workspace come back (`chat-history.ts`).
  const [chatEntries, setChatEntries] = useState<ChatEntry[]>(() => loadChatHistory(savedStore, historyKey));
  const historyWorkspace = useRef(historyKey);
  useEffect(() => {
    // Another workspace: show its own history, never the previous one's.
    if (historyWorkspace.current !== historyKey) {
      historyWorkspace.current = historyKey;
      activeAsstIdRef.current = null;
      setChatEntries(loadChatHistory(savedStore, historyKey));
      return;
    }
    saveChatHistory(savedStore, historyKey, chatEntries);
  }, [historyKey, chatEntries]);

  // A chat run ends when Agy is idle again (`chatRunState`, the queue's rule), not after a pause in its output.
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (!activeAsstIdRef.current) return;
      void window.sensei.terminal.status().then((state) => {
        if (!activeAsstIdRef.current) return;
        const now = Date.now();
        const run = chatRunState(state, activeStartedAtRef.current, now);
        readTurn(activeAsstIdRef.current);
        if (run === "done") finishChatRunRef.current("success");
        else if (run === "stopped") finishChatRunRef.current("error", "The terminal stopped before this finished. Use Restart, then send it again.");
        // A plain shell (Agy not running) has no status line to read: quiet output is the only signal there.
        else if (run === "unknown" && now - Math.max(lastOutputAtRef.current, activeStartedAtRef.current) > 2500) finishChatRunRef.current("success");
      }).catch(() => undefined);
    }, 1500);
    return () => window.clearInterval(timer);
  }, []);
  // A request typed in the Console is asked about like one from the chat, until Agy is idle again.
  useEffect(() => {
    if (!FEATURES.candidates) return;
    const check = () => void window.sensei.terminal.status().then((state) => watchConsole(state, Date.now())).catch(() => undefined);
    check();
    const timer = window.setInterval(check, 1500);
    return () => window.clearInterval(timer);
  }, []);
  // A job the queue sends to Agy shows in the chat like one the user sent (the queue has already written it).
  useEffect(() => {
    const onSent = (event: Event) => {
      const detail = (event as CustomEvent<{ text: string; label: string }>).detail;
      if (detail?.text) beginChatRunRef.current(detail.text, detail.label, undefined, true);
    };
    window.addEventListener("sensei-agy-sent", onSent);
    return () => window.removeEventListener("sensei-agy-sent", onSent);
  }, []);

  useEffect(() => {
    const interval = window.setInterval(() => {
      if (activeAsstIdRef.current) {
        setLiveNow(Date.now());
      }
    }, 1000);
    return () => window.clearInterval(interval);
  }, []);

  useEffect(() => {
    const textarea = textareaRef.current;
    if (!textarea) return;
    textarea.style.height = "auto";
    // The box is measured with its border, the text without it; short of that a scrollbar would show.
    const nextHeight = Math.min(Math.max(textarea.scrollHeight + textarea.offsetHeight - textarea.clientHeight, 38), 160);
    textarea.style.height = `${nextHeight}px`;
  }, [chatInput]);

  /** Puts Agy's own steps and reply on a chat entry, when its latest turn is this entry's request (#488). */
  const readTurn = (entryId: string) => {
    void window.sensei.terminal.latestTurn?.().then((turn) => {
      if (!turn) return;
      setChatEntries((prev) => prev.map((entry) => entry.id === entryId && entry.prompt && sameRequest(entry.prompt, turn.prompt)
        ? { ...entry, steps: turn.steps, reply: turn.reply ?? entry.reply }
        : entry));
    }).catch(() => undefined);
  };

  /** Ends the chat entry of the run in progress (if any) with a result. */
  const finishChatRun = (status: "success" | "error", note?: string) => {
    const finishedId = activeAsstIdRef.current;
    if (!finishedId) return;
    activeAsstIdRef.current = null;
    agyChat.answering = false;
    const finishTime = Date.now();
    // Agy writes its last reply as it finishes: read the turn once more a moment later.
    window.setTimeout(() => readTurn(finishedId), 1200);
    setChatEntries((prev) => prev.map((entry) => entry.id === finishedId
      ? { ...entry, status, durationMs: entry.startTime ? finishTime - entry.startTime : undefined, content: note ?? entry.content }
      : entry));
  };

  /** Shows a request in the chat as a running entry and returns the text to send. `fromQueue`: the job queue sent it. */
  const beginChatRun = (text: string, label?: string, attachedPaste?: PastedBlock, fromQueue = false): string => {
    // One run at a time in the chat: a new request closes the previous entry.
    finishChatRun("success");
    const time = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    const now = Date.now();
    const userContent = fromQueue ? `From the queue: ${label ?? "job"}` : label ?? text;
    const userMsg: ChatEntry = {
      id: `user-${now}`,
      sender: "user",
      content: userContent,
      pastedBlock: attachedPaste,
      timestamp: time,
    };

    let payload = text;
    if (attachedPaste) {
      payload = text.trim() ? `${text.trim()}\n${attachedPaste.content}` : attachedPaste.content;
    }

    const asstId = `asst-${now}`;
    activeAsstIdRef.current = asstId;
    agyChat.answering = !fromQueue;
    activeStartedAtRef.current = now;

    const asstMsg: ChatEntry = {
      id: asstId,
      sender: "assistant",
      content: "",
      status: "running",
      startTime: now,
      timestamp: time,
      prompt: payload.slice(0, 200),
    };

    setChatEntries((prev) => [...prev, userMsg, asstMsg]);
    return payload;
  };

  beginChatRunRef.current = beginChatRun;
  finishChatRunRef.current = finishChatRun;
  const executeCommand = (text: string, label?: string, attachedPaste?: PastedBlock) => {
    const payload = beginChatRun(text, label, attachedPaste);
    if (attachedPaste) {
      // A long paste that is not a job description goes to Agy as one bracketed paste.
      void window.sensei.terminal.write(`\x1b[200~${payload.replace(/\x1b\[20[01]~/g, "")}\x1b[201~`)
        .then(() => window.setTimeout(() => void window.sensei.terminal.write("\r"), 80));
    } else {
      void window.sensei.terminal.write(payload.endsWith("\n") ? payload : `${payload}\r`);
    }
  };

  /**
   * Sends a message to Agy, after asking first if a queued job is running (a new message would interrupt it). When
   * Agy is free, the panel first moves to the task's model (#110); a restart waits until Agy is ready again.
   */
  const sendToAgy = (text: string, label?: string, attachedPaste?: PastedBlock, task: AgyPanelTask = "panel") => {
    // Without Agy the panel runs a plain shell, which would run the message as a command (#646): keep the text instead.
    if (agyMissing) {
      setViewMode("chat");
      setChatInput(text);
      if (attachedPaste) setPastedAttachment(attachedPaste);
      setChatEntries((prev) => [...prev, { id: `no-agy-${Date.now()}`, sender: "system", title: "Not sent", content: "Agy isn't on this computer yet. Get it above, then send this.", timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) }]);
      return;
    }
    if (busyLabel) {
      if (!window.confirm(`Agy is working on ${busyLabel}. Send this now? It interrupts that run. Choose Cancel to keep your message and send it when the run is done.`)) {
        setChatInput(text);
        if (attachedPaste) setPastedAttachment(attachedPaste);
        return;
      }
      executeCommand(text, label, attachedPaste);
      return;
    }
    void (async () => {
      const use = await window.sensei.terminal.useTask?.(task).catch(() => null);
      if (use?.switched) await waitForAgyReady();
      executeCommand(text, label, attachedPaste);
    })();
  };

  /**
   * A pasted JD or a bare job link goes to the job queue, so it never replaces a job that is running.
   * A long paste that is not a job description is sent to Agy as before.
   */
  const queueFromChat = async (text: string, attachedPaste?: PastedBlock) => {
    let ahead: number;
    try {
      ahead = await onQueueJob(attachedPaste ? { kind: "paste", text: attachedPaste.content, note: text, html: pastedHtml.current.get(attachedPaste.id) } : { kind: "link", url: text }, true);
    } catch (caught) {
      if (caught instanceof Error && caught.name === "NotQueued") return;
      // A link the app couldn't read: say why and ask for a paste (Agy can't fetch it either).
      if (!attachedPaste) {
        const now = Date.now();
        const time = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
        setChatEntries((prev) => [...prev,
          { id: `user-${now}`, sender: "user", content: text, timestamp: time },
          { id: `queue-failed-${now}`, sender: "system", title: "Couldn't add this job", content: messageOf(caught, "This posting couldn't be read. Paste the job description instead."), timestamp: time },
        ]);
        return;
      }
      sendToAgy(text, undefined, attachedPaste);
      return;
    }
    const time = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    const now = Date.now();
    setChatEntries((prev) => [...prev,
      { id: `user-${now}`, sender: "user", content: text, pastedBlock: attachedPaste, timestamp: time },
      { id: `queued-${now}`, sender: "system", title: "Added to the job queue", content: ahead ? `${ahead} ${ahead === 1 ? "job is" : "jobs are"} ahead of it. Agy starts it when the current run finishes.` : "Agy starts it as soon as it is free.", timestamp: time },
    ]);
  };

  const handleChatSubmit = (event?: React.FormEvent) => {
    if (event) event.preventDefault();
    const prompt = chatInput.trim();
    if (!prompt && !pastedAttachment) return;
    const pasteToSend = pastedAttachment ?? undefined;
    setPastedAttachment(null);
    setChatInput("");
    if (textareaRef.current) {
      textareaRef.current.style.height = "auto";
    }
    // The chat doesn't add jobs (#516, U183): a pasted posting or a bare job link opens the add-job panel to confirm it.
    if (onAddJob && /^https?:\/\/\S+$/i.test(prompt) && !pasteToSend) { onAddJob({ kind: "link", urls: [prompt] }); return; }
    if (onAddJob && pasteToSend && looksLikePastedPosting(pasteToSend.content)) { onAddJob({ kind: "paste", text: pasteToSend.content, html: pastedHtml.current.get(pasteToSend.id) }); return; }
    if (onAddJob) { sendToAgy(prompt, undefined, pasteToSend); return; }
    if (pasteToSend || /^https?:\/\/\S+$/i.test(prompt)) void queueFromChat(prompt, pasteToSend);
    else sendToAgy(prompt);
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      handleChatSubmit();
    }
  };

  const pastedHtml = useRef(new Map<string, string>());
  const handlePaste = (event: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const text = event.clipboardData.getData("text");
    if (!text) return;
    const lines = text.split(/\r\n|\r|\n/);
    if (lines.length >= 3 || looksLikePastedPosting(text)) {
      event.preventDefault();
      const id = `paste-${Date.now()}`;
      // The page's own formatting, kept beside the chat (not in its saved history) for the job queue (#505).
      const html = event.clipboardData.getData("text/html");
      if (html) pastedHtml.current.set(id, html);
      const preview = lines.filter((l) => l.trim().length > 0).slice(0, 3).join("\n") || text.slice(0, 150);
      setPastedAttachment({
        id,
        lineCount: lines.length,
        byteCount: new Blob([text]).size,
        content: text,
        preview,
      });
    }
  };

  const handleClear = () => {
    if (viewMode === "chat") {
      clearChatHistory(savedStore, historyKey);
      setChatEntries([]);
    } else {
      terminalRef.current?.clear();
      void window.sensei.terminal.write("\x0c");
    }
  };

  const toggleExpandPaste = (id: string) => {
    setExpandedPastes((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const toggleExpandRaw = (id: string) => {
    setExpandedRawLogs((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  useEffect(() => {
    if (!hostRef.current) return;
    if (!window.sensei?.terminal) {
      setStatus("Terminal bridge unavailable; restart the app.");
      return;
    }
    // convertEol stays off: output comes from a real pty, and Agy's screen (raw mode) uses a bare line feed to move
    // down a row in the same column. Turning it into CR+LF made redraws land in the wrong place while typing (#11).
    const terminal = new Terminal({ cursorBlink: true, convertEol: false, fontFamily: terminalFont(), fontSize: 12, theme: terminalTheme(theme), scrollback: 4000 });
    const fit = new FitAddon();
    terminal.loadAddon(fit);
    terminal.open(hostRef.current);
    // Signing in needs only the arrows and Enter, so Tab leaves Agy's screen there instead of trapping the keyboard.
    terminal.attachCustomKeyEventHandler((event) => !(signInRef.current && event.key === "Tab"));
    const focusTerminal = () => terminal.focus();
    hostRef.current.addEventListener("click", focusTerminal);
    terminalRef.current = terminal;
    fitRef.current = fit;
    // Agy's screen is read as drawn (U207): after a burst of output, the visible rows go to the main process, which the
    // job queue and the "Agy needs you" banner both read. Raw output can't be read this way: redraws come in pieces.
    let drawnTimer: number | null = null;
    const reportDrawn = () => {
      drawnTimer = null;
      const buffer = terminal.buffer.active;
      const rows: string[] = [];
      for (let y = buffer.baseY; y < buffer.baseY + terminal.rows; y += 1) rows.push(buffer.getLine(y)?.translateToString(true) ?? "");
      void window.sensei.terminal.reportScreen(drawnScreenText(rows)).catch(() => undefined);
    };
    const removeData = window.sensei.terminal.onData((data) => {
      terminal.write(data, () => { if (drawnTimer === null) drawnTimer = window.setTimeout(reportDrawn, 250); });
      const clean = stripAnsi(data).trim();
      if (!clean) return;

      const rawLines = clean.split("\n").map((l) => l.trim()).filter((l) => l.length > 0);
      const meaningfulLines = rawLines.filter((l) => l.length > 3 && !l.endsWith("%") && !l.endsWith("$") && !l.startsWith("]0;"));

      if (meaningfulLines.length && activeAsstIdRef.current) {
        const activeId = activeAsstIdRef.current;
        setChatEntries((prev) => prev.map((entry) => {
          if (entry.id !== activeId) return entry;
          const existingRaw = entry.rawOutput ?? [];
          const updatedRaw = [...existingRaw, ...meaningfulLines].slice(-60);
          return { ...entry, rawOutput: updatedRaw };
        }));
      }

      lastOutputAtRef.current = Date.now();
    });
    const removeExit = window.sensei.terminal.onExit((code) => setStatus(`Terminal exited (${code})`));
    let resizeFrame: number | null = null;
    let lastSize = "";
    const resize = () => {
      if (resizeFrame !== null) cancelAnimationFrame(resizeFrame);
      resizeFrame = requestAnimationFrame(() => {
        try {
          if (!terminalReadyRef.current || !hostRef.current || hostRef.current.clientWidth < 2 || hostRef.current.clientHeight < 2 || !terminal.element) return;
          fit.fit();
          terminal.refresh(0, Math.max(0, terminal.rows - 1));
          const size = `${terminal.cols}x${terminal.rows}`;
          if (terminal.cols >= 2 && terminal.rows >= 2 && terminal.cols <= 500 && terminal.rows <= 200 && size !== lastSize) {
            lastSize = size;
            void window.sensei.terminal.resize({ cols: terminal.cols, rows: terminal.rows }).catch(() => undefined);
          }
        } catch { /* The panel can be between layout states during window resize. */ }
      });
    };
    const resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(hostRef.current);
    window.addEventListener("resize", resize);
    terminal.onData((data) => { consoleInput(data, Date.now()); void window.sensei.terminal.write(data); });
    terminalReadyRef.current = false;
    setTerminalReady(false);
    void window.sensei.terminal.start({}).then(({ cwd: startedCwd, agyStarted }) => {
      terminalReadyRef.current = true;
      setAgyActive(Boolean(agyStarted));
      setStatus(`${startedCwd} · ${agyStarted ? "Agy ready" : "shell ready"}`);
      setTerminalReady(true);
      resize();
      terminal.focus();
    }).catch((caught: unknown) => {
      terminalReadyRef.current = false;
      setTerminalReady(false);
      const problem = messageOf(caught, "Agy failed to start");
      setStatus(problem);
      // Said in the panel itself, not only the status line, so a failed start is never a blank panel.
      terminal.write(`\r\n\x1b[31mAgy didn't start: ${problem}\x1b[0m\r\nUse Restart to try again. The app's log (Docs → Troubleshooting) has the details.\r\n`);
    });
    const initialResize = window.setTimeout(resize, 80);
    return () => { if (drawnTimer !== null) window.clearTimeout(drawnTimer); terminalReadyRef.current = false; resizeObserver.disconnect(); window.removeEventListener("resize", resize); hostRef.current?.removeEventListener("click", focusTerminal); window.clearTimeout(initialResize); if (resizeFrame !== null) cancelAnimationFrame(resizeFrame); removeData(); removeExit(); void window.sensei.terminal.stop(); terminal.dispose(); terminalRef.current = null; fitRef.current = null; };
  }, [cwd]);

  useEffect(() => { if (terminalRef.current) terminalRef.current.options.theme = terminalTheme(theme); }, [theme]);

  useEffect(() => {
    if (!visible) return;
    const resizeTimer = window.setTimeout(() => {
      const terminal = terminalRef.current;
      try {
        if (!terminalReadyRef.current || !terminal?.element) return;
        fitRef.current?.fit();
        if (terminal && terminal.cols >= 2 && terminal.rows >= 2 && terminal.cols <= 500 && terminal.rows <= 200) {
          terminal.refresh(0, Math.max(0, terminal.rows - 1));
          void window.sensei.terminal.resize({ cols: terminal.cols, rows: terminal.rows }).catch(() => undefined);
        }
      } catch { /* The panel may still be settling after it is reopened. */ }
      if (signIn) terminal?.focus();
    }, 60);
    return () => window.clearTimeout(resizeTimer);
  }, [visible, signIn, signInStarts]);

  useEffect(() => {
    if (viewMode === "chat" && chatStreamRef.current) {
      chatStreamRef.current.scrollTop = chatStreamRef.current.scrollHeight;
    }
  }, [chatEntries, viewMode, expandedPastes, expandedRawLogs]);

  useEffect(() => {
    if (!visible || !terminalReady || !promptRequest || handledPromptId.current === promptRequest.id) return;
    leaveLine();
    handledPromptId.current = promptRequest.id;
    if (viewMode === "chat" || agyMissing) {
      sendToAgy(promptRequest.text, promptRequest.label, undefined, promptRequest.task ?? "panel");
      onPromptHandled(promptRequest.id);
    } else {
      void window.sensei.terminal.insertPrompt(promptRequest.text)
        .then(() => {
          setPromptNotice(`Prompt ready: ${promptRequest.label} · Press Enter to run`);
          terminalRef.current?.focus();
          window.setTimeout(() => setPromptNotice(""), 4500);
        })
        .catch((caught: unknown) => setPromptNotice(messageOf(caught, "Unable to insert that prompt.")))
        .finally(() => onPromptHandled(promptRequest.id));
    }
  }, [visible, terminalReady, promptRequest?.id, viewMode]);

  useEffect(() => {
    if (!cwd) return;
    void window.sensei.terminal.setContext({ careerPaths: selectedCareerPaths, structuredPaths: selectedCareerPaths.filter((path) => path.startsWith("context/structured/")), broadPaths: selectedCareerPaths.filter((path) => path.startsWith("context/broad/")), jobPaths: selectedJobFiles, jobIds: [] })
      .then((manifest) => setStatus(`${cwd} · ${manifest.scope} context ready`))
      .catch(() => setStatus(`${cwd} · context update failed`));
  }, [cwd, selectedCareerPaths.join(","), selectedJobFiles.join(",")]);

  return (
    <aside className={`terminal-panel ${visible ? "" : "is-collapsed"}${signIn ? " is-sign-in" : ""}${aboutLine ? " is-line" : ""}`} aria-label={signIn ? "Agy's screen" : undefined}>
      {signIn && <h2 className="terminal-sign-in-title">Agy's screen <span>· it may call itself Antigravity</span></h2>}
      {!signIn && <div className="terminal-header">
        <div className="terminal-header-title-group">
          <div className="terminal-brand-badge">
            <div className="terminal-title">Agy</div>
          </div>
          <div className="terminal-header-view-toggle" hidden={aboutLine !== null} role="group" aria-label="Command center view mode">
            <button
              className={`view-toggle-btn ${viewMode === "chat" ? "is-active" : ""}`}
              onClick={() => setViewMode("chat")}
              type="button"
              aria-pressed={viewMode === "chat"}
            >
              Chat
            </button>
            <button
              className={`view-toggle-btn ${viewMode === "console" ? "is-active" : ""}`}
              onClick={() => {
                setViewMode("console");
                window.setTimeout(() => fitRef.current?.fit(), 60);
              }}
              type="button"
              aria-pressed={viewMode === "console"}
            >
              Console
            </button>
          </div>
        </div>
        <div className="terminal-header-actions">
          {!aboutLine && <JobActionsMenu actions={jobActions} onInsert={onInsertPrompt} />}
          {/* Clear and Restart are rare: one ⋯ menu, and Hide is an icon (U89). */}
          <details className="jobs-more terminal-more" hidden={aboutLine !== null}>
            <summary className="terminal-action" aria-label="More Agy panel actions" title="More">⋯</summary>
            <div className="jobs-more-menu menu">
              <button className="menu-item" onClick={(event) => { (event.currentTarget.closest("details") as HTMLDetailsElement | null)?.removeAttribute("open"); handleClear(); }} title="Clear conversation or console output">Clear</button>
              <button className="menu-item" onClick={(event) => { (event.currentTarget.closest("details") as HTMLDetailsElement | null)?.removeAttribute("open"); void window.sensei.terminal.restart().then((res) => { if (res?.agyStarted !== undefined) setAgyActive(Boolean(res.agyStarted)); }); }} title="Restart session">Restart</button>
            </div>
          </details>
          <button className="terminal-action terminal-hide" aria-label="Hide terminal panel" title="Hide" onClick={onClose}>×</button>
        </div>
      </div>}

      {!signIn && agyMissing && <section className="get-agy" aria-label="Get Agy"><GetAgy installing={agyInstalling} /><p className="muted">{AGY_PRIVACY}</p></section>}
      {/* Above the run card and the chat history, so a returning user sees it too (U207). */}
      {aboutLine && <AgyLineBox about={aboutLine} onShow={onShowLine} />}
      {!signIn && !aboutLine && <>
      {viewMode === "chat" && agyWaiting && <p className="console-note chat-agy-waiting" role="status">{AGY_WAITING_BANNER} <button className="btn-link" onClick={() => { setViewMode("console"); setConsoleNote(AGY_SCREEN_NOTE); window.setTimeout(() => fitRef.current?.fit(), 60); }}>Open Agy's screen</button></p>}
      {visible && <RunStatusBar run={latestRun} onOpen={onOpenRun} />}
      </>}
      <div className="terminal-body" hidden={aboutLine !== null}>
        {!showConsole ? (
          <div className="chat-container">
            <div className="chat-stream" ref={chatStreamRef}>
              {chatEntries.length === 0 && <p className="chat-empty">Ask Agy anything, or paste a job link to add it.</p>}
              {chatEntries.map((entry) => entry.sender === "user" ? (
                <div key={entry.id} className="chat-msg is-user">
                  <div className="chat-user-bubble">
                    {entry.content && <div className="chat-user-text">{entry.content}</div>}
                    {entry.pastedBlock && <button type="button" className="chat-paste-chip" onClick={() => toggleExpandPaste(entry.id)}>Pasted text · {entry.pastedBlock.lineCount} lines {expandedPastes[entry.id] ? "▴" : "▾"}</button>}
                    {entry.pastedBlock && expandedPastes[entry.id] && <pre className="chat-pasted-full-content">{entry.pastedBlock.content || entry.pastedBlock.preview}</pre>}
                  </div>
                  <span className="chat-timestamp">{entry.timestamp}</span>
                </div>
              ) : (
                <div key={entry.id} className={`chat-msg is-${entry.sender}`}>
                  {/* One status line: working with a live timer, or done/stopped with how long it took (#488). */}
                  <div className="chat-agy-head">
                    <span className="chat-sender-name">{entry.sender === "assistant" ? "Agy" : "Note"}</span>
                    {entry.status === "running" && entry.startTime ? <span className="chat-status is-running"><span className="chat-pulse-dot" aria-hidden="true" />Working · {formatDuration(liveNow - entry.startTime)}</span>
                      : entry.status === "error" ? <span className="chat-status is-error">Stopped{entry.durationMs !== undefined ? ` after ${formatDuration(entry.durationMs)}` : ""}</span>
                      : entry.status === "success" ? <span className="chat-status is-done">✓ Done{entry.durationMs !== undefined ? ` in ${formatDuration(entry.durationMs)}` : ""}</span> : null}
                    <span className="chat-timestamp">{entry.timestamp}</span>
                  </div>
                  {entry.steps && entry.steps.length > 0 && <ChatSteps steps={entry.steps} running={entry.status === "running"} />}
                  {entry.reply ? <div className="chat-reply markdown-body" onClick={(event) => { if ((event.target as HTMLElement).closest("a[href^='file:']")) event.preventDefault(); }} dangerouslySetInnerHTML={{ __html: replyHtml(entry.reply) }} />
                    : entry.content ? <div className="chat-reply">{entry.content}</div> : null}
                  {/* The terminal's text only when Agy's reply couldn't be read; the Console always has it. */}
                  {!entry.reply && !(entry.steps?.length) && entry.status !== "running" && entry.rawOutput && entry.rawOutput.length > 0 && (
                    <details className="chat-raw-output-container">
                      <summary className="chat-raw-toggle-btn">Console output</summary>
                      <pre className="chat-raw-content">{entry.rawOutput.join("\n")}</pre>
                    </details>
                  )}
                </div>
              ))}
            </div>

            <div className="chat-footer">
              {pastedAttachment && (
                <div className="chat-staged-attachment">
                  <div className="chat-staged-body">
                    <div className="chat-staged-info">
                      <span className="chat-staged-label">
                        Pasted text · {pastedAttachment.lineCount} lines
                      </span>
                      <span className="chat-staged-snippet">{pastedAttachment.preview.replace(/\n/g, " · ").slice(0, 75)}…</span>
                    </div>
                  </div>
                  <button
                    type="button"
                    className="chat-staged-remove"
                    onClick={() => setPastedAttachment(null)}
                    title="Remove pasted attachment"
                  >
                    ✕
                  </button>
                </div>
              )}
              {jobActions.some((action) => action.recommended) && (
                <div className="chat-quick-actions">
                  {/* One suggestion: the recommended next step, as on the job page (U207). The rest are in Job Actions (U89). */}
                  {jobActions.filter((action) => action.recommended).slice(0, 1).map((action) => (
                    <button
                      key={action.id}
                      type="button"
                      className="chat-action-pill"
                      onClick={() => sendToAgy(action.prompt, action.label, undefined, taskForAction(action.id) as AgyPanelTask)}
                      title={action.prompt}
                    >
                      Next: {action.label}
                    </button>
                  ))}
                </div>
              )}
              <div className="chat-input-bar">
                <textarea
                  ref={textareaRef}
                  className="chat-textarea"
                  aria-label="Message Agy"
                  value={chatInput}
                  rows={1}
                  onChange={(e) => setChatInput(e.target.value)}
                  onPaste={handlePaste}
                  onKeyDown={handleKeyDown}
                  placeholder={
                    pastedAttachment
                      ? "Add a note, or press Enter"
                      : "Message Agy or paste a job link"
                  }
                />
                <button
                  type="button"
                  className="chat-send-btn"
                  onClick={() => handleChatSubmit()}
                  disabled={!chatInput.trim() && !pastedAttachment}
                  aria-label="Send prompt"
                  title="Send (Enter)"
                >
                  ↑
                </button>
              </div>
            </div>
          </div>
        ) : null}

        {!signIn && viewMode === "console" && consoleNote && <p className="console-note" role="status">{consoleNote} <button className="btn-link" onClick={() => setConsoleNote(null)}>OK</button></p>}
        <div
          className="terminal-host"
          ref={hostRef}
          style={{ display: showConsole ? "block" : "none" }}
        />
      </div>

      {!aboutLine && (promptNotice || /fail|unavailable|stopped/i.test(status)) && <div className="terminal-status">
        <span className={`status-dot ${terminalReady ? "is-ready" : ""}`} />
        <span>{promptNotice || status}</span>
      </div>}
    </aside>
  );
}

function JobActionsMenu({ actions, onInsert }: { actions: JobAction[]; onInsert: (action: JobAction) => void }) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  useDismiss(rootRef, open, () => setOpen(false));
  function insert(action: JobAction) {
    onInsert(action);
    setOpen(false);
  }
  const groups: JobAction["group"][] = ["Recommended", "Interview", "Application"];
  return <div className="job-actions" ref={rootRef}>
    <button className="terminal-action job-actions-toggle" disabled={!actions.length} aria-haspopup="menu" aria-expanded={open} title={actions.length ? undefined : "Open a job to see its actions"} onClick={() => setOpen((value) => !value)}>Job actions ▾</button>
    {open && <div className="job-actions-menu menu" role="menu" aria-label={`Actions for ${actions[0]?.company ?? "this job"}`}>{actions[0] && <p className="menu-note">For {actions[0].company} <code>(job: {actions[0].jobId})</code></p>}{groups.map((group) => {
      const grouped = actions.filter((action) => action.group === group);
      if (!grouped.length) return null;
      return <div key={group} className="menu-group" role="group" aria-label={group}><p className="menu-label">{group}</p>{grouped.map((action) => <button key={action.id} role="menuitem" className="menu-item" onClick={() => insert(action)}>{action.label}</button>)}</div>;
    })}</div>}
  </div>;
}
/** A value from tokens.css (the one owner of colours and fonts), with a fallback when the page has no styles. */
function token(name: string, fallback: string): string {
  try { return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback; } catch { return fallback; }
}

/** The console's font: the system monospace from `--font-mono` (no web font that could change cell width after start). */
function terminalFont(): string { return token("--font-mono", "ui-monospace, Menlo, monospace"); }

/** The console stays dark in both themes (U1); its colours are the `--term-*` tokens. */
function terminalTheme(_theme: "dark" | "light") {
  return {
    background: token("--term-bg", "#0e1913"), foreground: token("--term-ink", "#e6eee7"), cursor: token("--term-leaf", "#82c99d"),
    selectionBackground: `${token("--term-leaf", "#82c99d").slice(0, 7)}55`, black: token("--term-raised", "#15241c"), brightBlack: token("--term-muted", "#93a99a"),
    green: token("--term-leaf", "#82c99d"), brightGreen: token("--term-leaf", "#82c99d"), yellow: token("--term-brass", "#d8b26b"), red: token("--term-risk", "#ec9483"),
  };
}
