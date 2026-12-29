// One labelled field (U229): the label above, a short note under it, and the problem under the box, all tied to the box
// for screen readers. `children` gets the props the box needs, so any input, select or text box fits.
import { useId, type ReactNode } from "react";
import { Problem } from "./States";

export type FieldProps = { id: string; "aria-describedby"?: string; "aria-invalid"?: true };

export function Field({ label, note, problem, children }: { label: ReactNode; note?: ReactNode; problem?: string | null; children: (props: FieldProps) => ReactNode }) {
  const id = useId();
  const described = [note ? `${id}-note` : "", problem ? `${id}-problem` : ""].filter(Boolean).join(" ");
  return <div className="field">
    <label htmlFor={id}>{label}</label>
    {note && <small id={`${id}-note`}>{note}</small>}
    {children({ id, ...(described ? { "aria-describedby": described } : {}), ...(problem ? { "aria-invalid": true as const } : {}) })}
    {problem && <Problem id={`${id}-problem`}>{problem}</Problem>}
  </div>;
}
