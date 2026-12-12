import { describe, expect, it } from "vitest";
import { stepLabel, turnsFrom } from "../electron/agy-transcript";
import { sameRequest } from "../src/renderer/TerminalPanel";

// A tiny protobuf writer: field(n, bytes) for length-delimited fields, nested by passing a message.
const varint = (value: number) => { const out: number[] = []; do { let byte = value & 0x7f; value >>>= 7; if (value) byte |= 0x80; out.push(byte); } while (value); return out; };
const field = (n: number, body: Uint8Array | string) => { const bytes = typeof body === "string" ? new TextEncoder().encode(body) : body; return new Uint8Array([...varint(n * 8 + 2), ...varint(bytes.length), ...bytes]); };
const join = (...parts: Uint8Array[]) => new Uint8Array(parts.flatMap((part) => [...part]));

describe("the chat shows Agy's own reply and steps (#488)", () => {
  it("reads prompt, steps, and reply, and never the private reasoning", () => {
    const user = { type: 14, payload: field(19, field(2, "Draft the Northstar Labs support engineer job")) };
    const tool = { type: 15, payload: field(20, join(field(3, "thinking about the posting"), field(7, field(3, JSON.stringify({ CommandLine: "sensei context:snapshot northstar", toolSummary: "generate the snapshot" }))))) };
    const reply = { type: 15, payload: field(20, join(field(1, "The draft passed."), field(3, "Rules say stop now."))) };
    const [turn] = turnsFrom([user, tool, reply]);
    expect(turn).toEqual({ prompt: "Draft the Northstar Labs support engineer job", steps: ["Generate the snapshot"], reply: "The draft passed." });
    expect(JSON.stringify(turn)).not.toMatch(/thinking|Rules say/);
  });

  it("names steps from what Agy ran, read, or wrote", () => {
    expect(stepLabel(JSON.stringify({ CommandLine: "sensei application:finalize northstar" }))).toBe("Ran sensei application:finalize northstar");
    expect(stepLabel(JSON.stringify({ Path: "/w/jobs/northstar/.sensei/application_context.json" }))).toBe("Read application_context.json");
    expect(stepLabel(JSON.stringify({ TargetFile: "/w/x/application_bundle.json", CodeContent: "{}" }))).toBe("Wrote application_bundle.json");
  });

  it("matches a chat entry to its turn by the start of the prompt", () => {
    expect(sameRequest("Draft the Northstar   Labs job\nwith more", "Draft the Northstar Labs job with more text")).toBe(true);
    expect(sameRequest("Answer the questions", "Draft the job")).toBe(false);
  });
});
