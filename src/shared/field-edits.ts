// The user's own text for a line Agy left empty or got wrong (#309, ledger U140): kept in
// `jobs/<id>/.sensei/field-edits.json`, beside Agy's JSON and never in it, so a new run never overwrites it. Only the
// user writes it (the pencil on the line). The page shows the user's text over Agy's; clearing it goes back to Agy's.
import { z } from "zod";

/** Words that mean "unknown". Agy leaves such a field null (or out) instead; every Agy schema rejects them (U140). */
export const FILLER = /^(?:tbd|tba|n\/?a|none|unknown|not available|not known|-+)\.?$/i;

export const FIELD_EDITS_FILE = ".sensei/field-edits.json";

/** Every line that can be edited this way. A round's lines carry the round ID. */
export const FIELD_EDIT_KEY = /^(?:evaluation\.(?:topStrength|mainGap|recommendation)|research\.(?:competitors|pay)|debrief\.0[1-4]-[a-z-]+\.nextSteps)$/;

const value = z.string().transform((text) => text.replace(/\s+/g, " ").trim()).pipe(z.string().min(1).max(600));

export const fieldEditsSchema = z.object({
  schemaVersion: z.literal(1).default(1),
  fields: z.record(z.string().regex(FIELD_EDIT_KEY), value).default({}),
});
export type FieldEdits = z.infer<typeof fieldEditsSchema>;
export const NO_FIELD_EDITS: FieldEdits = { schemaVersion: 1, fields: {} };

/** The edits as saved after one change: a blank value removes the edit. */
export function applyFieldEdit(edits: FieldEdits, key: string, text: string | null): FieldEdits {
  if (!FIELD_EDIT_KEY.test(key)) throw new Error("That line can't be edited.");
  const fields = { ...edits.fields };
  const clean = (text ?? "").replace(/\s+/g, " ").trim();
  if (clean) fields[key] = clean.slice(0, 600); else delete fields[key];
  return { schemaVersion: 1, fields };
}

/** What a line shows: the user's text when there is one, else Agy's (null when Agy left it empty). */
export function shownField(edits: FieldEdits, key: string, agy: string | null | undefined): { text: string | null; edited: boolean } {
  const own = edits.fields[key];
  return own ? { text: own, edited: true } : { text: agy ?? null, edited: false };
}
