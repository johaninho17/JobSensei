// Settings, a page of its own (#561): a section list at the left, one section at a time, each setting one SettingsRow.
// Settings hold preferences only (#567, ledger U206): career data is in Profile, What Agy sees is on the Agy page.
// The regular app only; the Recruiter Edition has its own small dialog (RecruiterSettings.tsx).
import { useEffect, useRef, useState } from "react";
import { keptOnResumeNote, logisticsUpdate, parseNames, readLogistics } from "../shared/profile-fields";
import { pickBaseLetter } from "../shared/base-cover-letter";
import { DEFAULT_LETTER_STYLE_SETUPS, LETTER_STYLES, LETTER_STYLE_LABELS, letterStyleSetupSchema, type LetterStyle, type LetterStyleSetup, type LetterStyleSetups } from "../shared/letter-styles";
import { AUTO_ARCHIVE_DAYS, EMPTY_INTERVIEW_LOGISTICS, type AutoArchiveDays, type CandidateProfile, type ContactKind, type Settings } from "../shared/schemas";
import { messageOf, toast } from "./app-shared";
import { BackupSetting } from "./BackupSetting";
import { BrowserSetting } from "./BrowserSetting";
import { GeminiKeySetting } from "./GeminiKeySetting";
import { PrivacyAndTerms } from "./Privacy";
import { IdentityForm, LogisticsForm, PrivateNamesField, VoiceFileField } from "./ProfileFields";
import { useUnsavedEdits } from "./unsaved";
import { AppPage, Panel, SectionNav, SettingsRow } from "./Templates";
import { readSaved, writeSaved } from "./ui-state";
import { identityProblems, letterLengthProblem, type Words } from "./settings-check";
import { Problem } from "./States";
import { theirWords } from "../shared/whose";

type Section = "voice" | "truth" | "interview" | "resume" | "identity" | "privacy";
const SECTIONS: Array<{ id: Section; label: string }> = [
  { id: "voice", label: "Writing" },
  { id: "truth", label: "Truth and privacy" },
  ...(FEATURES.interviews ? [{ id: "interview" as const, label: "Interview prep" }] : []),
  { id: "resume", label: "Resume tailoring" },
  { id: "identity", label: "Identity and sources" },
  { id: "privacy", label: "Privacy and data" },
];
const remembered = (): Section => {
  try { return SECTIONS.find((section) => section.id === readSaved("sensei-settings-section"))?.id ?? "voice"; } catch { return "voice"; }
};

/** Everything the Save button saves, read from the profile in one place, so "changed" is one comparison. */
const draftOf = (profile: CandidateProfile | null) => ({
  includeSummary: profile?.preferences.resume.includeSummary ?? false,
  letterStyle: (profile?.preferences.coverLetter?.focus ?? "career-story") as LetterStyle,
  styleSetups: (profile?.preferences.coverLetter?.styleSetups ?? {}) as LetterStyleSetups,
  letterMin: (profile?.preferences.coverLetter?.length?.min ?? 200) as Words,
  letterMax: (profile?.preferences.coverLetter?.length?.max ?? 280) as Words,
  /** A file in cover-letters/, "none", or "" for a file named like a base letter (#383). */
  baseLetter: profile?.preferences.coverLetter?.baseLetter ?? "",
  privateNames: (profile?.truth?.confidentialNames ?? []).join(", "),
  boundaries: (profile?.truth?.boundaries ?? []).join("\n"),
  practiceEvidence: profile?.truth?.practiceInterviewsAsEvidence !== false,
  identity: { fullName: profile?.identity.fullName ?? "", artifactPrefix: profile?.identity.artifactPrefix ?? "", email: profile?.identity.email ?? "", phone: profile?.identity.phone ?? "", location: profile?.identity.location ?? "" },
  logistics: profile ? readLogistics(profile) : EMPTY_INTERVIEW_LOGISTICS,
  /** The writing voice file's text; null until it is read, or when there is none. */
  voice: null as string | null,
});
type Draft = ReturnType<typeof draftOf>;
/** Newer saved values reach every field the user hasn't changed; what they typed stays. */
export function keepEdits<T extends object>(draft: T, saved: T, next: T): T {
  const edited = (Object.keys(draft) as Array<keyof T>).filter((key) => JSON.stringify(draft[key]) !== JSON.stringify(saved[key]));
  return { ...next, ...Object.fromEntries(edited.map((key) => [key, draft[key]])) };
}

export function SettingsView({ archiveDays, onArchiveDays, profile, settings, onProfileUpdated, onSettingsUpdated, onOpenFile }: {
  archiveDays: AutoArchiveDays;
  /** Saved at once, not with the page's Save. */
  onArchiveDays: (days: AutoArchiveDays) => Promise<void>;
  profile: CandidateProfile | null;
  settings: Settings;
  onProfileUpdated: (updated: CandidateProfile) => void;
  onSettingsUpdated: (updated: Settings) => void;
  /** Unsaved changes: leaving the page asks first, as the file editor does. */
  /** Opens a workspace file in the app's viewer and editor (the base letter, #469). */
  onOpenFile: (path: string) => void;
}) {
  const [section, setSection] = useState<Section>(remembered);
  const [saved, setSaved] = useState<Draft>(() => draftOf(profile));
  const [draft, setDraft] = useState<Draft>(saved);
  const set = (patch: Partial<Draft>) => setDraft((current) => ({ ...current, ...patch }));
  const dirty = JSON.stringify(draft) !== JSON.stringify(saved);
  const [letterFiles, setLetterFiles] = useState<string[]>([]);
  const [preview, setPreview] = useState<{ baseResumeHasSummary: boolean | null; storyBankPath: string | null } | null>(null);
  /** Saved details that new resumes don't get, noted beside their field until edited or the page is left (#705). */
  const [kept, setKept] = useState<ContactKind[]>([]);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const voicePath = profile?.sources.applicationVoicePath ?? "context/application_voice_profile.md";

  /** A section opens at its top, however far down the last one was read. */
  function openSection(next: Section) {
    setSection(next);
    writeSaved("sensei-settings-section", next);
    document.querySelector(".viewer-panel")?.scrollTo({ top: 0 });
  }
  const savedNow = useRef(saved);
  /** The workspace is read again whenever a file changes, so a new read must not wipe an edit. */
  function receive(next: Draft) {
    const before = savedNow.current;
    savedNow.current = next;
    setSaved(next);
    setDraft((current) => keepEdits(current, before, next));
  }

  useUnsavedEdits(dirty, () => setDraft(savedNow.current));
  useEffect(() => {
    let current = true;
    receive({ ...draftOf(profile), voice: savedNow.current.voice });
    void window.sensei.files.preview(voicePath).then((file) => file.content ?? "", () => null).then((voice) => {
      if (!current) return;
      receive({ ...savedNow.current, voice });
    });
    void window.sensei.profile.letterFiles().then(setLetterFiles).catch(() => setLetterFiles([]));
    void window.sensei.profile.preview().then(setPreview).catch(() => setPreview(null));
    return () => { current = false; };
  }, [profile]);

  // The base letter Agy writes when there is none (#469); only the candidate edits it after that.
  const baseLetterFile = draft.baseLetter && draft.baseLetter !== "none" ? (letterFiles.includes(draft.baseLetter) ? draft.baseLetter : null) : pickBaseLetter("", letterFiles);
  const [writingBase, setWritingBase] = useState(false);
  const [baseLetterError, setBaseLetterError] = useState<string | null>(null);
  async function writeBase() {
    setWritingBase(true); setBaseLetterError(null);
    const result = await window.sensei.baseLetter.write().catch((error: unknown) => ({ path: null, error: String(error) }));
    setWritingBase(false);
    if (result.error) { setBaseLetterError(result.error); return; }
    if (result.path) { setLetterFiles((files) => [...new Set([...files, result.path!])].sort()); set({ baseLetter: result.path }); }
  }

  // Said once the person tries to save, not while they are still typing.
  const [refused, setRefused] = useState(false);
  const lengthProblem = letterLengthProblem(draft);
  const detailProblems = identityProblems(draft.identity, saved.identity);
  async function save() {
    if (!profile) return;
    setRefused(true);
    // The page with the field opens, so the reason is in sight.
    const wrong = lengthProblem ? "voice" : Object.keys(detailProblems).length ? "identity" : null;
    if (wrong) {
      if (wrong !== section) openSection(wrong);
      requestAnimationFrame(() => document.querySelector(".settings-page .field-problem")?.scrollIntoView({ block: "center" }));
      return;
    }
    setSaving(true); setProblem(null);
    try {
      const updated = await window.sensei.profile.updatePreferences({
        ...profile.preferences,
        resume: { ...profile.preferences.resume, includeSummary: draft.includeSummary },
        coverLetter: {
          ...profile.preferences.coverLetter,
          focus: draft.letterStyle,
          styleSetups: savedStyleSetups(draft.styleSetups),
          length: { min: Number(draft.letterMin), max: Number(draft.letterMax) },
          baseLetter: draft.baseLetter || null,
        },
      });
      if (draft.voice?.trim() && draft.voice !== saved.voice) await window.sensei.profile.saveVoice(draft.voice);
      const withDetails = await window.sensei.profile.updateDetails({
        confidentialNames: parseNames(draft.privateNames),
        boundaries: draft.boundaries.split("\n").map((line) => line.trim()).filter(Boolean),
        practiceInterviewsAsEvidence: draft.practiceEvidence,
        identity: draft.identity,
        interviewLogistics: logisticsUpdate(draft.logistics),
      });
      setRefused(false);
      savedNow.current = draft;
      setSaved(draft);
      onProfileUpdated(withDetails ?? updated);
      const unmatched = withDetails?.keptOnResume ?? [];
      setKept((kinds) => [...new Set([...kinds, ...unmatched])]);
      toast(["Settings saved.", section === "identity" ? "" : keptOnResumeNote(unmatched, draft.identity)].filter(Boolean).join(" "));
    } catch (caught) {
      setProblem(messageOf(caught, "The settings couldn't be saved."));
    } finally {
      setSaving(false);
    }
  }

  const choose = (kind: "base" | "secondary") => void window.sensei.settings.chooseResume(kind).then(onSettingsUpdated);
  return <AppPage title="Settings" titleId="settings-title" className="settings-page"
    status={dirty ? "Unsaved changes" : null}
    actions={<button className="btn-primary" disabled={!dirty || saving || !profile} onClick={() => void save()}>{saving ? "Saving…" : "Save"}</button>}>
    <div className="section-page">
      <SectionNav label="Settings sections" items={SECTIONS} value={section} onChange={openSection} />
      <div className="section-page-main">
        <h2>{SECTIONS.find((item) => item.id === section)!.label}</h2>
        {problem && <Problem>{problem}</Problem>}

        {section === "voice" && <Panel>
          {draft.voice !== null && <SettingsRow wide title="Your writing voice" control={<VoiceFileField path={voicePath} value={draft.voice} onChange={(voice) => set({ voice })} />} />}
          <SettingsRow title="Letter style" note="What carries your letters" tip="With a base letter, each letter keeps its format and voice and is tailored to the job."
            control={<div className="segmented" role="group" aria-label="Letter style">{LETTER_STYLES.map((style) => <button key={style} type="button" aria-pressed={draft.letterStyle === style} onClick={() => set({ letterStyle: style })}>{LETTER_STYLE_LABELS[style]}</button>)}</div>} />
          <SettingsRow wide title="Rules for this style" note="Agy writes by these; change any of them" control={<LetterStyleRules style={draft.letterStyle} setups={draft.styleSetups} onChange={(styleSetups) => set({ styleSetups })} />} />
          <SettingsRow title="Letter length" note={refused && lengthProblem ? <span className="field-problem" role="alert">{lengthProblem}</span> : "In words"} tip="The longest letter allowed is your maximum plus 50 words."
            control={<><label>Shortest <input type="number" min={80} max={800} step={10} value={draft.letterMin} onChange={(event) => set({ letterMin: event.target.value === "" ? "" : Number(event.target.value) })} /></label>
              <label>Longest <input type="number" min={100} max={900} step={10} value={draft.letterMax} onChange={(event) => set({ letterMax: event.target.value === "" ? "" : Number(event.target.value) })} /></label></>} />
          <SettingsRow title="Base cover letter" htmlFor="settings-base-letter" note={baseLetterError ? <span className="inline-error">{baseLetterError}</span> : null}
            control={<>
              {draft.baseLetter !== "none" && (baseLetterFile
                ? <button type="button" className="btn-link" onClick={() => onOpenFile(baseLetterFile)}>Edit</button>
                : <button type="button" className="btn-link" disabled={writingBase} onClick={() => void writeBase()}>{writingBase ? "Writing your base letter…" : "Write my base letter"}</button>)}
              <select id="settings-base-letter" value={draft.baseLetter} onChange={(event) => set({ baseLetter: event.target.value })}>
                <option value="">A file named like a base cover letter</option>
                <option value="none">None</option>
                {letterFiles.map((path) => <option key={path} value={path}>{path.split("/").pop()}</option>)}
              </select>
            </>} />
        </Panel>}

        {section === "truth" && <Panel>
          <SettingsRow wide title="Private names" control={<PrivateNamesField value={draft.privateNames} onChange={(privateNames) => set({ privateNames })} />} />
          <SettingsRow wide title="Claims I never make" htmlFor="settings-boundaries" note="One per line. Hard limits on every application."
            control={<textarea id="settings-boundaries" rows={4} placeholder="e.g., Never claim a professional license or certification I don't hold." value={draft.boundaries} onChange={(event) => set({ boundaries: event.target.value })} />} />
          {FEATURES.interviews && <SettingsRow title="Practice interviews count as career evidence" htmlFor="settings-practice" note="Once you confirm a story you told in one"
            tip="Turn this off to keep practice interviews for interview voice and practice only. A mock interviewer's feedback never counts."
            control={<input id="settings-practice" type="checkbox" checked={draft.practiceEvidence} onChange={(event) => set({ practiceEvidence: event.target.checked })} />} />}
        </Panel>}

        {FEATURES.interviews && section === "interview" && <Panel>
          <SettingsRow wide title="Interview logistics" control={<LogisticsForm values={draft.logistics} onChange={(logistics) => set({ logistics })} />} />
          {FEATURES.mockInterview && <GeminiKeySetting />}
          <SettingsRow title="Story bank" note={preview?.storyBankPath ? "Your true stories, used in interview prep and written answers" : "Created on your first interview prep"}
            tip="It grows on its own from your interview recordings and mocks; you can also edit the file."
            control={preview?.storyBankPath ? <button type="button" className="btn-quiet" onClick={() => onOpenFile(preview.storyBankPath!)}>Open</button> : null} />
        </Panel>}

        {section === "resume" && <>
          <Panel><SettingsRow title="Tailor the professional summary" htmlFor="settings-summary"
            note={theirWords(preview?.baseResumeHasSummary === false ? "Your base resume has no summary, so this has no effect" : "Off keeps your base resume's summary exactly as written")}
            control={<input id="settings-summary" type="checkbox" checked={draft.includeSummary} onChange={(event) => set({ includeSummary: event.target.checked })} />} /></Panel>
          <p className="muted">{theirWords("Length and bullets follow your base resume: each job keeps its number of bullets, and the resume keeps its number of pages.")}</p>
        </>}

        {section === "identity" && <Panel>
          <SettingsRow wide title="Your details" note="A phone, email or location you change here goes on every new resume and letter" control={<IdentityForm problems={refused ? detailProblems : {}} values={draft.identity} kept={kept} onChange={(identity) => { setKept((kinds) => kinds.filter((kind) => identity[kind] === draft.identity[kind])); set({ identity }); }} />} />
          <SettingsRow title="Base resume" note={settings.baseResumePath ?? "None selected"} control={<button type="button" className="btn-quiet" onClick={() => choose("base")}>{settings.baseResumePath ? "Change" : "Choose"}</button>} />
          <SettingsRow title="Other resumes" note="More evidence for Agy to draw on" control={<button type="button" className="btn-quiet" onClick={() => choose("secondary")}>Add</button>} />
        </Panel>}

        {section === "privacy" && <><Panel><BrowserSetting /><BackupSetting />{FEATURES.overview && <SettingsRow title="Archive applications with no reply" htmlFor="settings-archive" note="They still count as applied"
          control={<select id="settings-archive" value={archiveDays ?? "never"} onChange={(event) => { setProblem(null); void onArchiveDays(event.target.value === "never" ? null : Number(event.target.value) as AutoArchiveDays).catch((caught) => setProblem(messageOf(caught, "Couldn't save that choice."))); }}>
            <option value="never">Never</option>{AUTO_ARCHIVE_DAYS.map((days) => <option key={days} value={days}>After {days} days</option>)}
          </select>} />}</Panel><PrivacyAndTerms /></>}
      </div>
    </div>
  </AppPage>;
}

/** Saves only the styles whose rules differ from their defaults, so a later change to a default reaches the user. */
function savedStyleSetups(setups: LetterStyleSetups): LetterStyleSetups {
  return Object.fromEntries(LETTER_STYLES.flatMap((style) => {
    const parsed = letterStyleSetupSchema.safeParse(setups[style]);
    return parsed.success && JSON.stringify(parsed.data) !== JSON.stringify(DEFAULT_LETTER_STYLE_SETUPS[style]) ? [[style, parsed.data]] : [];
  }));
}

/** The active style's rules, editable: opening, one line per body paragraph, close; Reset returns to the default. */
function LetterStyleRules({ style, setups, onChange }: { style: LetterStyle; setups: LetterStyleSetups; onChange: (next: LetterStyleSetups) => void }) {
  const setup = setups[style] ?? DEFAULT_LETTER_STYLE_SETUPS[style];
  const edited = JSON.stringify(setup) !== JSON.stringify(DEFAULT_LETTER_STYLE_SETUPS[style]);
  const set = (next: Partial<LetterStyleSetup>) => onChange({ ...setups, [style]: { ...setup, ...next } });
  const body = setup.body.join("\n");
  return <div className="settings-style-rules">
    <label>Opening<textarea rows={3} value={setup.opening} onChange={(event) => set({ opening: event.target.value })} /></label>
    <label>Body (one paragraph per line, up to three)<textarea rows={5} value={body} onChange={(event) => set({ body: event.target.value.split("\n").slice(0, 3) })} onBlur={() => { const tidy = setup.body.map((line) => line.trim()).filter(Boolean).slice(0, 3); if (tidy.join("\n") !== body) set({ body: tidy }); }} /></label>
    <label>Close<textarea rows={2} value={setup.close} onChange={(event) => set({ close: event.target.value })} /></label>
    {edited ? <button type="button" className="btn-quiet btn-small" onClick={() => { const next = { ...setups }; delete next[style]; onChange(next); }}>Reset to default</button> : null}
  </div>;
}
