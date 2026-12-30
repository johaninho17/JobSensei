// Files to send without an application in the app: Profile → Overview (#835) and Profile → Tailor (#836).
import { useEffect, useState } from "react";
import type { BaseFile, CandidateProfile } from "../shared/schemas";
import { messageOf, openSettingsAt, toast } from "./app-shared";
import { ReadyChip } from "./Documents";
import { DocInline } from "./JobWorkspace";
import { Loading } from "./States";
import { Panel, PanelGrid, PropertyList } from "./Templates";

const NAME = { resume: "resume", "cover-letter": "cover letter" } as const;
const fileName = (path: string) => path.split("/").pop() ?? path;

/** The base resume, the base cover letter and the details forms ask for, to send without an application in the app. */
export function ProfileOverview({ profile, resumePath, onReplaceResume, onOpen }: { profile: CandidateProfile | null; resumePath: string | null; onReplaceResume: () => void; onOpen: (path: string) => void }) {
  const [files, setFiles] = useState<BaseFile[] | null>(null);
  const [shown, setShown] = useState<BaseFile["kind"]>("resume");
  const [writing, setWriting] = useState(false);
  const load = () => void window.sensei.baseFiles.list().then(setFiles, (caught: unknown) => { setFiles([]); toast(messageOf(caught, "Couldn't read your base files.")); });
  // Also after the resume is swapped, a letter is saved, or a setting changes which letter is the base.
  useEffect(() => {
    load();
    window.addEventListener("sensei-docs-changed", load);
    return () => window.removeEventListener("sensei-docs-changed", load);
  }, [resumePath, profile]);

  async function chooseLetter() {
    try { if (await window.sensei.baseLetter.choose()) { load(); setShown("cover-letter"); toast("Your base cover letter is saved."); } }
    catch (caught) { toast(messageOf(caught, "Couldn't add the letter.")); }
  }
  async function writeLetter() {
    setWriting(true);
    const result = await window.sensei.baseLetter.write().catch((caught: unknown) => ({ path: null, error: messageOf(caught, "Couldn't write the letter.") }));
    setWriting(false);
    if (result.error) toast(result.error); else { load(); setShown("cover-letter"); }
  }

  if (!files) return <Loading>Reading your files…</Loading>;
  const current = files.find((file) => file.kind === shown);
  const identity = profile?.identity;
  const details = [
    { label: "Name", value: identity?.fullName }, { label: "Email", value: identity?.email }, { label: "Phone", value: identity?.phone }, { label: "Location", value: identity?.location },
    ...(identity?.links ?? []).map((link) => ({ label: /linkedin/i.test(link) ? "LinkedIn" : /github/i.test(link) ? "GitHub" : "Link", value: link })),
  ];
  return <>
    <PanelGrid>
      {files.map((file) => <Panel key={file.kind} title={file.kind === "resume" ? "Base resume" : "Base cover letter"} className="ready-panel"
        action={file.source ? <button className="btn-quiet" onClick={() => file.kind === "resume" ? onReplaceResume() : void chooseLetter()}>Replace</button> : undefined}>
        {file.source
          ? <><p className="muted">{fileName(file.source)}</p><div className="ready-actions"><ReadyChip {...file} source={file.source} onOpen={onOpen} onMade={load} />{shown !== file.kind && <button className="btn-quiet" onClick={() => setShown(file.kind)}>Read it below</button>}</div></>
          : <><p className="muted">None yet.</p><div className="ready-actions"><button className="btn-primary" onClick={() => file.kind === "resume" ? onReplaceResume() : void chooseLetter()}>Choose a file</button>
            {file.kind === "cover-letter" && <button className="btn-quiet" disabled={writing} onClick={() => void writeLetter()}>{writing ? "Agy is writing it…" : "Have Agy write one"}</button>}</div></>}
      </Panel>)}
    </PanelGrid>
    <Panel title="Your details" className="ready-details" action={<button className="btn-quiet" onClick={() => openSettingsAt("identity")}>Edit</button>}>
      <PropertyList rows={details.map(({ label, value }, index) => ({ key: `${label}-${index}`, label, value: value ? <span className="ready-detail">{value}<button className="btn-link" aria-label={`Copy ${label.toLowerCase()}`} onClick={() => void navigator.clipboard.writeText(value).then(() => toast(`${label} copied.`), () => toast("Couldn't copy it."))}>Copy</button></span> : null }))} />
    </Panel>
    {current?.source && <section className="ready-reader" aria-label={`Your base ${NAME[current.kind]}`}><DocInline path={current.source} label={`base ${NAME[current.kind]}`} /></section>}
  </>;
}
