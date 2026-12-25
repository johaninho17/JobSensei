// What the review screen shows for a drafted job (Recruiter Edition, plan R8 P2); built by electron/application-review.ts.
export type ReviewEvidence = { id: string; text: string; source: string };
export type ReviewLine = {
  text: string;
  changed: boolean;
  /** How it changed, when it isn't the draft's own wording: written after the draft, or a base line the resume no longer has. */
  how?: "after" | "removed";
  evidence: ReviewEvidence[];
};
export type ReviewSection = { title: string; lines: ReviewLine[] };
export type ApplicationReview = { resumeName: string; sections: ReviewSection[]; changed: number; total: number; letter: boolean } | null;
