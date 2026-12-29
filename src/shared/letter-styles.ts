import { z } from "zod";

/**
 * Cover letter styles (#423), owner of what each style writes by. Each style has a default setup (rules in plain
 * sentences: the opening, one to three body paragraphs, the close) that the user can edit in Settings and reset. The
 * profile stores only the styles the user changed; the brief carries the active style's rules as its structure.
 */
export const LETTER_STYLES = ["career-story", "looking-for", "examples", "technical"] as const;
export type LetterStyle = (typeof LETTER_STYLES)[number];

export const LETTER_STYLE_LABELS: Record<LetterStyle, string> = {
  "career-story": "Career story",
  "looking-for": "What I'm looking for",
  examples: "Examples",
  technical: "Technical",
};

const rule = z.string().trim().min(1).max(800);
export const letterStyleSetupSchema = z.object({
  opening: rule,
  body: z.array(rule).min(1).max(3),
  close: rule,
});
export type LetterStyleSetup = z.infer<typeof letterStyleSetupSchema>;

/** Only the styles the user changed; a missing style uses its default. */
export const letterStyleSetupsSchema = z.object(Object.fromEntries(LETTER_STYLES.map((style) => [style, letterStyleSetupSchema.optional()])) as Record<LetterStyle, z.ZodOptional<typeof letterStyleSetupSchema>>);
export type LetterStyleSetups = z.infer<typeof letterStyleSetupsSchema>;

const OPENING = "Opening (2-3 sentences): state plainly that you are applying for the role at the company, say who you are professionally, and give one genuine reason this role fits your own direction. Every sentence is about the candidate; at most one short clause about the company.";
const CLOSE = "Close (1-2 sentences): thank the reader and invite a conversation. No separate 'why I fit' paragraph and no list of strengths.";

export const DEFAULT_LETTER_STYLE_SETUPS: Record<LetterStyle, LetterStyleSetup> = {
  "career-story": {
    opening: OPENING,
    body: [
      "Career story (3-4 sentences): the heart of the letter. Where the candidate started, the move they made (and why, only where their own career story or turning points say it), and where they are heading. A person's path, told plainly; not a list of jobs.",
      "How they work now (2-3 sentences): their current role in broad terms (what they are responsible for and who they work with) and how they operate when things get hard, with one concrete detail woven in: a kind of customer or problem, or a result the evidence states. Never a narrated scene.",
    ],
    close: CLOSE,
  },
  "looking-for": {
    opening: OPENING,
    body: [
      "What they are looking for (2-3 sentences): the kind of work, team, and problems the candidate wants next and why, from their own direction and values. Never a list of perks.",
      "Why this role matches (2-3 sentences): the part of their experience that shows they already do this kind of work, with one concrete detail from the evidence.",
    ],
    close: CLOSE,
  },
  examples: {
    opening: OPENING,
    body: [
      "Examples (1-2 paragraphs, at most 3 sentences each): one or two concrete, evidence-backed examples told properly, not a list of several. Show how the candidate works: owning problems, handling friction, learning fast. Add detail the resume does not give; never restate resume bullets or claim an outcome the evidence doesn't show.",
    ],
    close: CLOSE,
  },
  technical: {
    opening: OPENING,
    body: [
      "How they solve technical problems (2-3 sentences): one real problem from the evidence worked through: what was wrong, how they found it, and what they did. Methods and at most two tools may be named, only where the evidence names them.",
      "How they work with people around the technology (2 sentences): who they explain it to, and how they turn a technical answer into something the other person can act on.",
    ],
    close: CLOSE,
  },
};

/** The setup a style writes by: the user's edit when there is one, else the default. */
export function letterStyleSetup(style: LetterStyle, setups?: LetterStyleSetups | null): LetterStyleSetup {
  const saved = letterStyleSetupSchema.safeParse(setups?.[style]);
  return saved.success ? saved.data : DEFAULT_LETTER_STYLE_SETUPS[style];
}

/** Styles led by the candidate's story rather than worked examples (the checks allow a longer story paragraph). */
export const STORY_LED_STYLES: ReadonlySet<LetterStyle> = new Set<LetterStyle>(["career-story", "looking-for"]);
