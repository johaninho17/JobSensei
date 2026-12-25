// One line the user can fill or correct in place (#309, ledger U140): Agy leaves a line it can't support empty, and the
// user adds it here, like the job's details (U75). Saved in the job's field edits, never in Agy's JSON.
import { useCallback, useEffect, useState, type KeyboardEvent } from "react";
import { NO_FIELD_EDITS, shownField, type FieldEdits } from "../shared/field-edits";
import { toast } from "./app-shared";
import { useUnsavedEdits } from "./unsaved";

/** A job's field edits and a save that keeps them current. */
export function useFieldEdits(jobId: string | null): { edits: FieldEdits; save: (key: string, text: string | null) => Promise<void> } {
  const [edits, setEdits] = useState<FieldEdits>(NO_FIELD_EDITS);
  useEffect(() => {
    let cancelled = false;
    setEdits(NO_FIELD_EDITS);
    if (jobId) void window.sensei.jobs.fieldEdits(jobId).then((next) => { if (!cancelled) setEdits(next); }).catch(() => undefined);
    return () => { cancelled = true; };
  }, [jobId]);
  const save = useCallback(async (key: string, text: string | null) => {
    if (!jobId) return;
    setEdits(await window.sensei.jobs.saveFieldEdit(jobId, key, text));
    toast(text?.trim() ? "Saved" : "Back to Agy's version");
  }, [jobId]);
  return { edits, save };
}

export function EditableLine({ label, fieldKey, agy, edits, onSave, multiline = false }: {
  label: string; fieldKey: string; agy: string | null | undefined; edits: FieldEdits;
  onSave: (key: string, text: string | null) => Promise<void>; multiline?: boolean;
}) {
  const shown = shownField(edits, fieldKey, agy);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  useUnsavedEdits(editing && draft !== (shown.text ?? ""), () => setEditing(false));
  function start() { setDraft(shown.text ?? ""); setEditing(true); }
  async function commit(text: string | null) {
    setBusy(true);
    try { await onSave(fieldKey, text); setEditing(false); } catch (error) { toast(error instanceof Error ? error.message : String(error)); } finally { setBusy(false); }
  }
  if (editing) {
    const props = { className: "edit-line-input", value: draft, autoFocus: true, "aria-label": label, disabled: busy,
      onChange: (event: { target: { value: string } }) => setDraft(event.target.value),
      onKeyDown: (event: KeyboardEvent) => { if (event.key === "Escape") setEditing(false); if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); void commit(draft); } } };
    return <span className="edit-line is-editing">
      {multiline ? <textarea rows={2} {...props} /> : <input {...props} />}
      <span className="edit-line-actions">
        <button className="btn-primary btn-small" disabled={busy} onClick={() => void commit(draft)}>Save</button>
        <button className="btn-quiet btn-small" disabled={busy} onClick={() => setEditing(false)}>Cancel</button>
        {shown.edited && <button className="btn-link btn-small" disabled={busy} onClick={() => void commit(null)}>Use Agy's</button>}
      </span>
    </span>;
  }
  if (!shown.text) return <button className="edit-line-add" onClick={start}>Add {label.toLowerCase()}</button>;
  return <span className="edit-line">
    <span>{shown.text}</span>
    <button className="edit-line-pencil" onClick={start} aria-label={`Edit ${label.toLowerCase()}`} title={shown.edited ? "Your edit" : "Edit"}>✎</button>
  </span>;
}
