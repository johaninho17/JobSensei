// What Agy sees (W13), on the Agy page (#567; was a Settings tab): exactly what the saved settings, voice file, and
// career story give Agy on the next application. Read when the tab opens, so it always shows the saved state.
import { useEffect, useState } from "react";
import { agyInputLine, type AgyInputs } from "../shared/agy-inputs";
import { theirWords } from "../shared/whose";
import { EmptyLine } from "./States";

type Preview = { styleRules: string[]; instructions: string[]; interviewLogistics: string[]; inputs: AgyInputs };

export function WhatAgySees() {
  const [preview, setPreview] = useState<Preview | null | undefined>(undefined);
  useEffect(() => { void window.sensei.profile.preview().then(setPreview).catch(() => setPreview(null)); }, []);
  if (preview === undefined) return null;
  if (!preview) return <p className="empty-line"><span>Preview unavailable.</span></p>;
  return <section className="panel what-agy-sees" aria-labelledby="what-agy-sees-title">
    <h2 id="what-agy-sees-title">What Agy sees</h2>
    <h3>Your sources</h3>
    <ul className="settings-preview-list">{preview.inputs.sources.map((source) => <li key={source.key} className={source.status === "empty" ? "empty-small" : undefined}>{agyInputLine(source)}</li>)}</ul>
    <h3>Voice and story</h3>
    {preview.styleRules.length
      ? <ul className="settings-preview-list">{preview.styleRules.map((rule) => <li key={rule}>{rule}</li>)}</ul>
      : <EmptyLine>{theirWords("Nothing yet. Add your writing voice and career story in Your facts.")}</EmptyLine>}
    <h3>Rules for every application</h3>
    <ul className="settings-preview-list">{preview.instructions.map((rule) => <li key={rule}>{rule}</li>)}</ul>
    {preview.interviewLogistics.length > 0 && <>
      <h3>Interview logistics</h3>
      <ul className="settings-preview-list">{preview.interviewLogistics.map((line) => <li key={line}>{line}</li>)}</ul>
    </>}
  </section>;
}
