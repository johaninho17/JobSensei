import { describe, expect, it } from "vitest";
import { documentNotes, findingDocument, lineText } from "../src/shared/line-notes";
import type { FramingLine } from "../src/shared/schemas";

const finding = (code: string, message: string, extra: Record<string, unknown> = {}) => ({ code, artifact: ".sensei/application_evidence.json", field: null, message, expected: null, actual: null, repairHint: "Reword it.", severity: "warning" as const, explanation: null, ...extra });
const line = (text: string, kept = false): FramingLine => ({ text, artifact: "resume", kept, reason: "further than the record", revertTo: "Ran weekly calls." } as unknown as FramingLine);
const about = (sentence: string) => ({ explanation: { sentence, claimType: null, evidenceIds: [], sources: [{ evidenceId: "E1", sourcePath: "context/work.md", claim: "Took turns on escalations." }] } });

describe("the check's reasons under their lines (U208, keeps U74)", () => {
  it("knows which document a finding is about; the evaluation and the draft's records are neither", () => {
    expect(findingDocument(finding("RESUME_GROUNDING_INVALID", "x"))).toBe("resume");
    expect(findingDocument(finding("COVER_GROUNDING_INVALID", "x"))).toBe("letter");
    expect(findingDocument(finding("LINE_PAST_FRAMING_SETTING", "x", { artifact: "cover_letter.md" }))).toBe("letter");
    expect(findingDocument(finding("FIT_SCORING_UNVERIFIED", "x", { artifact: "evaluation.md" }))).toBeNull();
  });
  it("names its line despite bold marks, curly quotes, and a quote cut short", () => {
    const notes = documentNotes([finding("RESUME_GROUNDING_INVALID", "upgrades ownership", about("Led **escalation** triage for partners")), finding("RESUME_SINGLE_INSTANCE", 'The bullet "Relayed the customer\'s needs to…" is about one instance.', { severity: "error" })], [], "resume");
    expect(notes[0]).toMatchObject({ mustFix: true, what: "This line tells about one time, not work you do regularly." });
    expect(notes[1]).toMatchObject({ mustFix: false, says: "Took turns on escalations.", todo: "" });
    expect(notes.map((note) => lineText(note.sentence!))).toEqual(["relayed the customer's needs to", "led escalation triage for partners"]);
  });
  it("an undecided line past the setting offers Keep and the base line", () => {
    const past = [finding("LINE_PAST_FRAMING_SETTING", '"Owned the partner calls every week" reaches further than your framing setting', { artifact: "resume" })];
    const notes = documentNotes(past, [line("Owned the partner calls every week")], "resume");
    expect(notes).toHaveLength(1);
    expect(notes[0]!.framing).toEqual({ text: "Owned the partner calls every week", canRevert: true });
  });
});
