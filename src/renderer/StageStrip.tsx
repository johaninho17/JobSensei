// The strip above the jobs (#817): one large count per stage. A click shows that stage, a second click clears it.
import { STAGE_CLASS } from "./StagePill";
import type { StatusGroup } from "../shared/tracker";

export function StageStrip<T extends string>({ stages, value, onChange }: { stages: Array<{ id: T; label: string; stage: StatusGroup; count: number }>; value: string; onChange: (id: T | null) => void }) {
  return <div className="stage-strip" role="group" aria-label="Jobs by stage">
    {stages.map(({ id, label, stage, count }) => <button key={id} type="button" className={STAGE_CLASS[stage]} aria-pressed={id === value} onClick={() => onChange(id === value ? null : id)}>
      <strong className="tabular">{count}</strong> <span>{label}</span>
    </button>)}
  </div>;
}
