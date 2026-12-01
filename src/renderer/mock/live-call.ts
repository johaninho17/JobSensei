// One spoken mock interview with Gemini Live (#255). The renderer opens the session with a single-use token from main
// (the key never reaches the page), streams the candidate's audio up, plays the interviewer's audio down, keeps both
// transcripts as turns, and ends when the interviewer calls end_interview, the user ends it, time runs out, or Gemini
// closes it. No React here; the page (#257) drives it.
import { GoogleGenAI, type LiveServerMessage, type Session } from "@google/genai/web";
import { END_INTERVIEW_TOOL, MOCK_FIRST_TURN, MOCK_HARD_STOP_MS, MOCK_INPUT_RATE, MOCK_NUDGE_AT_MS, MOCK_NUDGE_TEXT, MOCK_OUTPUT_RATE, type MockEndReason, type MockSessionStart, type MockTurn } from "../../shared/mock-interview";
import { base64ToBytes, bytesToBase64, floatToPcm16, pcm16ToFloat, pcmChunks } from "./pcm";
import workletUrl from "./mic-worklet.js?url";

/** Where the candidate's audio comes from: the microphone, or (development only) a recorded answer. */
export interface AudioSource {
  start(send: (pcm: Uint8Array) => void): Promise<void>;
  /** Called each time the interviewer finishes speaking. */
  interviewerDone?(): void;
  setMuted(muted: boolean): void;
  stop(): void;
}

/** How loud a slice of audio is, 0–1 (#284): the mic level bar on the mock screen. */
export function micLevel(samples: Float32Array): number {
  let sum = 0;
  for (let i = 0; i < samples.length; i += 1) sum += samples[i]! * samples[i]!;
  return Math.min(1, Math.sqrt(sum / Math.max(1, samples.length)) * 6);
}

export class MicSource implements AudioSource {
  /** `onLevel` gets the mic level for every 40 ms of audio (0 while muted). */
  constructor(private readonly onLevel?: (level: number) => void) {}
  private stream: MediaStream | null = null;
  private context: AudioContext | null = null;
  private muted = false;
  async start(send: (pcm: Uint8Array) => void) {
    this.stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    this.context = new AudioContext({ sampleRate: MOCK_INPUT_RATE });
    await this.context.audioWorklet.addModule(workletUrl);
    const node = new AudioWorkletNode(this.context, "mic-capture");
    // Muted still sends silence: Gemini closes a session that gets no audio for a while.
    node.port.onmessage = (event: MessageEvent<Float32Array>) => {
      this.onLevel?.(this.muted ? 0 : micLevel(event.data));
      send(floatToPcm16(this.muted ? new Float32Array(event.data.length) : event.data));
    };
    // The mic feeds only the capture node, never the speakers.
    this.context.createMediaStreamSource(this.stream).connect(node);
  }
  setMuted(muted: boolean) { this.muted = muted; }
  stop() {
    this.stream?.getTracks().forEach((track) => track.stop());
    void this.context?.close().catch(() => undefined);
    this.stream = null;
    this.context = null;
  }
}

/** Development only: answers each question with the next recording (the last one repeats), in real time, then silence. */
export class RecordedSource implements AudioSource {
  private send: ((pcm: Uint8Array) => void) | null = null;
  private stopped = false;
  private playing = false;
  private answers = 0;
  constructor(private readonly answers_: Uint8Array[], private readonly maxAnswers = 8, private readonly onLevel?: (level: number) => void) {}
  private silence: number | null = null;
  async start(send: (pcm: Uint8Array) => void) {
    this.send = send;
    // Between answers it sends silence, like an open microphone.
    const quiet = new Uint8Array(MOCK_INPUT_RATE * 2 * 0.04);
    this.silence = window.setInterval(() => { if (!this.playing && !this.stopped) send(quiet); }, 40);
  }
  interviewerDone() {
    if (this.playing || this.stopped || this.answers >= this.maxAnswers) return;
    this.playing = true;
    this.answers += 1;
    void (async () => {
      const answer = this.answers_[Math.min(this.answers - 1, this.answers_.length - 1)]!;
      for (const chunk of [...pcmChunks(answer, MOCK_INPUT_RATE, 40), ...pcmChunks(new Uint8Array(MOCK_INPUT_RATE * 2 * 2), MOCK_INPUT_RATE, 40)]) {
        if (this.stopped) break;
        this.onLevel?.(micLevel(pcm16ToFloat(chunk)));
        this.send?.(chunk);
        await new Promise((resolve) => setTimeout(resolve, 40));
      }
      this.playing = false;
    })();
  }
  setMuted() { /* nothing to mute */ }
  stop() { this.stopped = true; if (this.silence !== null) window.clearInterval(this.silence); }
}

export type LiveCallEvents = {
  onTurns(turns: MockTurn[]): void;
  /** What the candidate is saying right now, before the final transcript (live captions, #263). */
  onDraft?(text: string): void;
  onState(state: "connecting" | "live" | "ended"): void;
  onEnd(result: { reason: MockEndReason; turns: MockTurn[]; message: string | null; startedAt: string; endedAt: string }): void;
};

export class LiveCall {
  private session: Session | null = null;
  private ai: GoogleGenAI | null = null;
  private start: MockSessionStart | null = null;
  private playback: AudioContext | null = null;
  private playing: AudioBufferSourceNode[] = [];
  private nextTime = 0;
  private turns: MockTurn[] = [];
  private handle: string | null = null;
  private timers: number[] = [];
  private ended = false;
  private reconnecting = false;
  /** Each connection's number; only the newest one's close can end the mock (a resume closes the old one). */
  private generation = 0;
  /** The interviewer finished a turn: the next text of the same speaker starts a new sentence. */
  private turnClosed = false;
  /** When the interviewer's audio last finished: an answer is timed from here (transcripts arrive in a burst at its end). */
  private interviewerDoneAt: string | null = null;
  /** The interviewer called end_interview: hang up once its last words (and their transcripts) are in. */
  private endRequested = false;
  private startedAt = new Date().toISOString();

  constructor(private readonly source: AudioSource, private readonly events: LiveCallEvents, private readonly limits = { nudgeAtMs: MOCK_NUDGE_AT_MS, hardStopMs: MOCK_HARD_STOP_MS }) {}

  async begin(start: MockSessionStart): Promise<void> {
    this.start = start;
    this.startedAt = new Date().toISOString();
    this.events.onState("connecting");
    this.ai = new GoogleGenAI({ apiKey: start.token, httpOptions: { apiVersion: start.apiVersion } });
    this.playback = new AudioContext({ sampleRate: MOCK_OUTPUT_RATE });
    try {
      this.session = await this.connect(null);
      await this.source.start((pcm) => this.session?.sendRealtimeInput({ audio: { data: bytesToBase64(pcm), mimeType: `audio/pcm;rate=${MOCK_INPUT_RATE}` } }));
    } catch (error) {
      this.finish("error", error instanceof Error ? error.message : String(error));
      return;
    }
    this.session.sendClientContent({ turns: [{ role: "user", parts: [{ text: MOCK_FIRST_TURN }] }], turnComplete: true });
    this.events.onState("live");
    this.timers.push(window.setTimeout(() => this.session?.sendClientContent({ turns: [{ role: "user", parts: [{ text: MOCK_NUDGE_TEXT }] }], turnComplete: true }), this.limits.nudgeAtMs));
    this.timers.push(window.setTimeout(() => this.finish("time"), this.limits.hardStopMs));
  }

  setMuted(muted: boolean) { this.source.setMuted(muted); }

  /** The user ends the mock. */
  end() { this.finish("user"); }

  private connect(handle: string | null): Promise<Session> {
    const start = this.start!;
    const generation = ++this.generation;
    return this.ai!.live.connect({
      model: start.model,
      config: { ...start.config, sessionResumption: handle ? { handle } : {} } as never,
      callbacks: {
        onmessage: (message) => this.onMessage(message),
        onerror: (event) => console.warn("Gemini Live error", event),
        onclose: (event) => {
          if (this.ended || generation !== this.generation) return;
          const reason = event.reason || `connection closed (${event.code})`;
          this.finish(/429|RESOURCE_EXHAUSTED|quota/i.test(reason) ? "quota" : "error", reason);
        },
      },
    });
  }

  private onMessage(message: LiveServerMessage) {
    const content = message.serverContent;
    for (const part of content?.modelTurn?.parts ?? []) if (part.inlineData?.data && part.inlineData.mimeType?.startsWith("audio/")) this.play(base64ToBytes(part.inlineData.data));
    if (content?.outputTranscription?.text) this.append("interviewer", content.outputTranscription.text);
    if (content?.interimInputTranscription?.text) this.draft(content.interimInputTranscription.text);
    if (content?.inputTranscription?.text) { this.append("candidate", content.inputTranscription.text); this.draft(null); }
    if (content?.outputTranscription?.text) this.draft(null);
    if (content?.interrupted) this.flush();
    if (content?.turnComplete) this.turnClosed = true;
    if (content?.turnComplete && this.endRequested) void this.drained().then(() => this.finish("gemini"));
    if (content?.turnComplete) void this.drained().then(() => { this.interviewerDoneAt = new Date().toISOString(); this.source.interviewerDone?.(); });
    if (message.sessionResumptionUpdate?.resumable && message.sessionResumptionUpdate.newHandle) this.handle = message.sessionResumptionUpdate.newHandle;
    if (message.goAway) void this.resume();
    for (const call of message.toolCall?.functionCalls ?? []) {
      if (call.name !== END_INTERVIEW_TOOL) continue;
      this.session?.sendToolResponse({ functionResponses: [{ id: call.id, name: call.name, response: { ok: true } }] });
      // Hang up after the closing line has played and its transcript has arrived (the turn's end), or after 5 s.
      this.endRequested = true;
      window.setTimeout(() => void this.drained().then(() => this.finish("gemini")), 5000);
    }
  }

  /** Google closes a connection after about 10 minutes; reopen the same session with its handle before that. */
  private async resume() {
    if (!this.handle || this.reconnecting || this.ended) return;
    this.reconnecting = true;
    const old = this.session;
    try {
      this.session = await this.connect(this.handle);
      old?.close();
    } catch (error) {
      this.finish("error", error instanceof Error ? error.message : String(error));
    } finally {
      this.reconnecting = false;
    }
  }

  private draftText = "";
  /** Interim text can arrive as the whole sentence so far or as pieces; either way the caption shows the sentence so far. */
  private draft(text: string | null) {
    if (text === null) { if (this.draftText) { this.draftText = ""; this.events.onDraft?.(""); } return; }
    this.draftText = text.startsWith(this.draftText.slice(0, 12)) && text.length >= this.draftText.length ? text : `${this.draftText}${text}`;
    this.events.onDraft?.(this.draftText.trim());
  }

  private append(speaker: MockTurn["speaker"], text: string) {
    const now = new Date().toISOString();
    const last = this.turns.at(-1);
    if (last && last.speaker === speaker) { last.text += this.turnClosed && !/\s$/.test(last.text) ? ` ${text.trimStart()}` : text; last.endedAt = now; }
    else this.turns.push({ speaker, text: text.trimStart(), startedAt: speaker === "candidate" && this.interviewerDoneAt && this.interviewerDoneAt < now ? this.interviewerDoneAt : now, endedAt: now });
    this.turnClosed = false;
    this.events.onTurns(this.turns.map((turn) => ({ ...turn })));
  }

  private play(bytes: Uint8Array) {
    const context = this.playback;
    if (!context) return;
    const samples = pcm16ToFloat(bytes);
    const buffer = context.createBuffer(1, samples.length, MOCK_OUTPUT_RATE);
    buffer.copyToChannel(samples, 0);
    const node = context.createBufferSource();
    node.buffer = buffer;
    node.connect(context.destination);
    this.nextTime = Math.max(this.nextTime, context.currentTime);
    node.start(this.nextTime);
    this.nextTime += buffer.duration;
    this.playing.push(node);
    node.onended = () => { this.playing = this.playing.filter((other) => other !== node); };
  }

  /** The candidate talked over the interviewer: stop what's queued right away. */
  private flush() {
    for (const node of this.playing) { try { node.stop(); } catch { /* already done */ } }
    this.playing = [];
    this.nextTime = this.playback?.currentTime ?? 0;
  }

  private drained(): Promise<void> {
    const wait = Math.max(0, (this.nextTime - (this.playback?.currentTime ?? 0)) * 1000);
    return new Promise((resolve) => setTimeout(resolve, wait + 50));
  }

  private finish(reason: MockEndReason, message: string | null = null) {
    if (this.ended) return;
    this.ended = true;
    // Words still only in the live caption (the call ended before their final transcript) are kept.
    if (this.draftText.trim()) { this.append("candidate", this.draftText); this.draftText = ""; }
    this.timers.forEach((timer) => window.clearTimeout(timer));
    this.source.stop();
    try { this.session?.close(); } catch { /* already closed */ }
    this.flush();
    void this.playback?.close().catch(() => undefined);
    const turns = this.turns.map((turn) => ({ ...turn, text: turn.text.replace(/\s+/g, " ").trim() })).filter((turn) => turn.text);
    this.events.onState("ended");
    this.events.onEnd({ reason, turns, message, startedAt: this.startedAt, endedAt: new Date().toISOString() });
  }
}
