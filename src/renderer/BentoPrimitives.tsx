// Fit ring and the "?" tip (ledger U78, U82). Page frames, panels and headers are in Templates.tsx (#551, U202).
import type { ReactNode } from "react";

/** Ring band from a 1–5 fit rating, the same cut-offs as fitBandOf (job-organize.ts). */
export function fitRingBand(rating: number | null | undefined): "high" | "mid" | "low" | "unrated" {
  if (rating === null || rating === undefined || Number.isNaN(rating)) return "unrated";
  return rating >= 4 ? "high" : rating >= 3 ? "mid" : "low";
}

const BAND_TEXT = { high: "strong fit", mid: "fair fit", low: "weak fit", unrated: "not rated" } as const;
const RADIUS = 16;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

/** A fit rating (1–5) as a ring with the number inside. Screen readers get the text, never the color alone. */
export function FitRing({ rating, size = 44 }: { rating: number | null | undefined; size?: number }) {
  const band = fitRingBand(rating);
  const share = band === "unrated" ? 0 : Math.min(Math.max(rating! / 5, 0), 1);
  const label = band === "unrated" ? "Fit not rated" : `Fit ${rating!.toFixed(1)} of 5, ${BAND_TEXT[band]}`;
  return <span className={`fit-ring band-${band}`} role="img" aria-label={label} style={{ width: size, height: size }}>
    <svg viewBox="0 0 40 40" aria-hidden="true">
      <circle className="fit-ring-track" cx="20" cy="20" r={RADIUS} />
      <circle className="fit-ring-value" cx="20" cy="20" r={RADIUS} strokeDasharray={`${share * CIRCUMFERENCE} ${CIRCUMFERENCE}`} transform="rotate(-90 20 20)" />
    </svg>
    <span className="fit-ring-number tabular" aria-hidden="true">{band === "unrated" ? "–" : rating!.toFixed(1)}</span>
  </span>;
}

/** A small "?" that opens a short explanation in place (native details, so it works by keyboard). */
export function InfoTip({ label, children }: { label: string; children: ReactNode }) {
  return <details className="info-tip">
    <summary aria-label={label} title={label}>?</summary>
    <div className="info-tip-body" role="note">{children}</div>
  </details>;
}
