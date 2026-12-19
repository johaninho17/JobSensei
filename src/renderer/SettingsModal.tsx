import { logisticsUpdate, parseNames, readLogistics } from "../shared/profile-fields";
import { pickBaseLetter } from "../shared/base-cover-letter";
import { DEFAULT_LETTER_STYLE_SETUPS, LETTER_STYLES, LETTER_STYLE_LABELS, letterStyleSetupSchema, type LetterStyle, type LetterStyleSetup, type LetterStyleSetups } from "../shared/letter-styles";
import { IdentityForm, LogisticsForm, PrivateNamesField, VoiceFileField, type IdentityValues } from "./ProfileFields";
import { BackupSetting } from "./BackupSetting";
import { BrowserSetting } from "./BrowserSetting";
import { GeminiKeySetting } from "./GeminiKeySetting";
import { PrivacyAndTerms } from "./Privacy";
import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { EMPTY_INTERVIEW_LOGISTICS, type CandidateProfile, type InterviewLogistics, type Settings } from "../shared/schemas";
import { InfoTip } from "./BentoPrimitives";

type SettingsTab = "voice" | "truth" | "interview" | "resume" | "identity" | "privacy";
// Interview prep settings exist only where the edition has interviews (src/shared/edition.ts).
// Settings hold preferences only (#567, ledger U206): career data is on Profile, What Agy sees is on the Agy page.
const SETTINGS_TABS: SettingsTab[] = ["voice", "truth", ...(FEATURES.interviews ? ["interview" as const] : []), "resume", "identity", "privacy"];

type ProfilePreview = { baseResumeHasSummary: boolean | null; storyBankPath: string | null };


export function SettingsModal({
  open,
  onClose,
  profile,
  settings,
  onProfileUpdated,
  onSettingsUpdated,
  onOpenFile,
}: {
  open: boolean;
  onClose: () => void;
  profile: CandidateProfile | null;
  settings: Settings;
  onProfileUpdated: (updated: CandidateProfile) => void;
  onSettingsUpdated: (updated: Settings) => void;
  /** Opens a workspace file in the app's viewer and editor (the base letter, #469). */
  onOpenFile?: (path: string) => void;
}) {
  // The Recruiter Edition keeps only candidate details, tailoring, what Agy sees, and privacy (recruiter plan R8).
  const [activeTab, setActiveTab] = useState<SettingsTab>(FEATURES.candidates ? "identity" : "voice");
  const [includeSummary, setIncludeSummary] = useState(false);

  // Cover letter length and style: each candidate's own (defaults 200–280, Career story).
  const [letterFocus, setLetterFocus] = useState<LetterStyle>("career-story");
  // Edited style rules (#423): only styles that differ from their defaults are saved.
  const [styleSetups, setStyleSetups] = useState<LetterStyleSetups>({});
  const [letterMin, setLetterMin] = useState(200);
  const [letterMax, setLetterMax] = useState(280);
  // The base cover letter (#383): a file in cover-letters/, "none", or "" for a file named like a base letter.
  const [baseLetter, setBaseLetter] = useState("");
  const [letterFiles, setLetterFiles] = useState<string[]>([]);
  // The base letter Agy writes when there is none (#469); only the candidate edits it after that.
  const baseLetterFile = baseLetter && baseLetter !== "none" ? (letterFiles.includes(baseLetter) ? baseLetter : null) : pickBaseLetter("", letterFiles);
  const [writingBase, setWritingBase] = useState(false);
  const [baseLetterError, setBaseLetterError] = useState<string | null>(null);
  async function writeBase() {
    setWritingBase(true); setBaseLetterError(null);
    const result = await window.sensei.baseLetter.write().catch((error: unknown) => ({ path: null, error: String(error) }));
    setWritingBase(false);
    if (result.error) { setBaseLetterError(result.error); return; }
    if (result.path) { setLetterFiles((files) => [...new Set([...files, result.path!])].sort()); setBaseLetter(result.path); }
  }
  const [confidentialNamesText, setConfidentialNamesText] = useState("");
  const [boundariesText, setBoundariesText] = useState("");
  const [practiceEvidence, setPracticeEvidence] = useState(true);
  const [identity, setIdentity] = useState<IdentityValues>({ fullName: "", artifactPrefix: "", email: "", phone: "", location: "" });
  const [voiceFile, setVoiceFile] = useState<string | null>(null);
  const voiceLoaded = useRef<string | null>(null);
  const voicePath = profile?.sources.applicationVoicePath ?? "context/application_voice_profile.md";
  const [preview, setPreview] = useState<ProfilePreview | null>(null);
  const [logistics, setLogistics] = useState<InterviewLogistics>(EMPTY_INTERVIEW_LOGISTICS);

  const [saving, setSaving] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState(false);

  const dialogRef = useRef<HTMLDivElement>(null);
  // Focus moves into the dialog on open and returns to the opener on close.
  useEffect(() => {
    if (!open) return;
    const opener = document.activeElement as HTMLElement | null;
    dialogRef.current?.focus();
    return () => opener?.focus?.();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    if (profile?.preferences) {
      setIncludeSummary(profile.preferences.resume.includeSummary ?? false);

          setLetterFocus(profile.preferences.coverLetter?.focus ?? "career-story");
      setStyleSetups(profile.preferences.coverLetter?.styleSetups ?? {});
      setLetterMin(profile.preferences.coverLetter?.length?.min ?? 200);
      setLetterMax(profile.preferences.coverLetter?.length?.max ?? 280);
      setBaseLetter(profile.preferences.coverLetter?.baseLetter ?? "");
      void window.sensei.profile.letterFiles().then(setLetterFiles).catch(() => setLetterFiles([]));
      setConfidentialNamesText((profile.truth?.confidentialNames ?? []).join(", "));
      setBoundariesText((profile.truth?.boundaries ?? []).join("\n"));
      setPracticeEvidence(profile.truth?.practiceInterviewsAsEvidence !== false);
      if (!FEATURES.candidates) void window.sensei.files.preview(profile.sources.applicationVoicePath ?? "context/application_voice_profile.md").then((preview) => { voiceLoaded.current = preview.content ?? ""; setVoiceFile(preview.content ?? ""); }).catch(() => setVoiceFile(null));
      setIdentity({ fullName: profile.identity.fullName, artifactPrefix: profile.identity.artifactPrefix, email: profile.identity.email ?? "", phone: profile.identity.phone ?? "", location: profile.identity.location ?? "" });
      setLogistics(readLogistics(profile));
    }
    void window.sensei.profile.preview().then(setPreview).catch(() => setPreview(null));
    setSaveSuccess(false);
  }, [open, profile]);

  if (!open) return null;

  function onTabKeyDown(event: ReactKeyboardEvent<HTMLElement>) {
    if (!["ArrowDown", "ArrowUp", "ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    const index = SETTINGS_TABS.indexOf(activeTab);
    const next = event.key === "Home" ? 0 : event.key === "End" ? SETTINGS_TABS.length - 1
      : (index + (event.key === "ArrowDown" || event.key === "ArrowRight" ? 1 : SETTINGS_TABS.length - 1)) % SETTINGS_TABS.length;
    setActiveTab(SETTINGS_TABS[next]!);
    document.getElementById(`settings-tab-${SETTINGS_TABS[next]}`)?.focus();
  }

  const handleSavePreferences = async () => {
    if (!profile) return;
    setSaving(true);
    try {
      const updated = await window.sensei.profile.updatePreferences({
        ...profile.preferences,
        resume: {
          ...profile.preferences.resume,
          includeSummary,
        },
        coverLetter: {
          ...profile.preferences.coverLetter,
          focus: letterFocus,
          styleSetups: savedStyleSetups(styleSetups),
          length: { min: Math.min(letterMin, letterMax - 20), max: Math.max(letterMax, letterMin + 20) },
          baseLetter: baseLetter || null,
        },
      });
      if (voiceFile !== null && voiceFile.trim() && voiceFile !== voiceLoaded.current) { await window.sensei.profile.saveVoice(voiceFile); voiceLoaded.current = voiceFile; }
      const withDetails = await window.sensei.profile.updateDetails({
        confidentialNames: parseNames(confidentialNamesText),
        boundaries: boundariesText.split("\n").map((line) => line.trim()).filter(Boolean),
        practiceInterviewsAsEvidence: practiceEvidence,
        identity,
        interviewLogistics: logisticsUpdate(logistics),
      });
      onProfileUpdated(withDetails ?? updated);
      setPreview(await window.sensei.profile.preview().catch(() => null));
      setSaveSuccess(true);
      setTimeout(() => setSaveSuccess(false), 2500);
    } finally {
      setSaving(false);
    }
  };


  return (
    <div className="settings-overlay" onClick={onClose}>
      <div className="settings-modal" ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby="settings-title" tabIndex={-1} onClick={(e) => e.stopPropagation()} onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); onClose(); } }}>
        <div className="settings-header">
          <div>
            <h2 id="settings-title">Settings</h2>
          </div>
          <button className="settings-close-btn" onClick={onClose} aria-label="Close settings">✕</button>
        </div>

        <nav className="settings-nav" role="tablist" aria-label="Settings sections" aria-orientation="vertical" onKeyDown={onTabKeyDown}>
          {!FEATURES.candidates && (          <button
            role="tab"
            id="settings-tab-voice"
            aria-controls="settings-panel"
            tabIndex={activeTab === "voice" ? 0 : -1}
            aria-selected={activeTab === "voice"}
            className={activeTab === "voice" ? "is-active" : ""}
            onClick={() => setActiveTab("voice")}
          >
            Writing
          </button>
          )}
          {!FEATURES.candidates && (          <button
            type="button"
            role="tab"
            id="settings-tab-truth"
            aria-controls="settings-panel"
            tabIndex={activeTab === "truth" ? 0 : -1}
            aria-selected={activeTab === "truth"}
            className={activeTab === "truth" ? "is-active" : ""}
            onClick={() => setActiveTab("truth")}
          >
            Truth and privacy
          </button>
          )}
          {FEATURES.interviews && <button
            type="button"
            role="tab"
            id="settings-tab-interview"
            aria-controls="settings-panel"
            tabIndex={activeTab === "interview" ? 0 : -1}
            aria-selected={activeTab === "interview"}
            className={activeTab === "interview" ? "is-active" : ""}
            onClick={() => setActiveTab("interview")}
          >
            Interview prep
          </button>}
          <button
            role="tab"
            id="settings-tab-resume"
            aria-controls="settings-panel"
            tabIndex={activeTab === "resume" ? 0 : -1}
            aria-selected={activeTab === "resume"}
            className={activeTab === "resume" ? "is-active" : ""}
            onClick={() => setActiveTab("resume")}
          >
            Resume tailoring
          </button>
          <button
            role="tab"
            id="settings-tab-identity"
            aria-controls="settings-panel"
            tabIndex={activeTab === "identity" ? 0 : -1}
            aria-selected={activeTab === "identity"}
            className={activeTab === "identity" ? "is-active" : ""}
            onClick={() => setActiveTab("identity")}
          >
            {FEATURES.candidates ? "Candidate details" : "Identity and sources"}
          </button>
          <button
            type="button"
            role="tab"
            id="settings-tab-privacy"
            aria-controls="settings-panel"
            tabIndex={activeTab === "privacy" ? 0 : -1}
            aria-selected={activeTab === "privacy"}
            className={activeTab === "privacy" ? "is-active" : ""}
            onClick={() => setActiveTab("privacy")}
          >
            Privacy and data
          </button>
        </nav>

        <div className="settings-body" role="tabpanel" id="settings-panel" aria-labelledby={`settings-tab-${activeTab}`}>
          {!FEATURES.candidates && activeTab === "voice" && (
            <div className="settings-section">
              {voiceFile !== null && <div className="settings-group">
                <h3 className="settings-group-title" id="settings-writing-voice">Your writing voice</h3>
                <VoiceFileField path={voicePath} value={voiceFile} onChange={setVoiceFile} />
              </div>}

              <div className="settings-group">
                <h3 className="settings-group-title" id="settings-cover-letter-shape">Cover letter <InfoTip label="About cover letter"><p>
                  The style decides what carries your letters; the rules below are what Agy writes by, and you can change them. With a base letter, each letter keeps its format and voice and is tailored to the job. The longest letter allowed is your maximum plus 50 words.
                </p></InfoTip></h3>
                
                <div className="segmented" role="group" aria-labelledby="settings-cover-letter-shape">
                  {LETTER_STYLES.map((style) => <button key={style} type="button" aria-pressed={letterFocus === style} onClick={() => setLetterFocus(style)}>{LETTER_STYLE_LABELS[style]}</button>)}
                </div>
                <LetterStyleRules style={letterFocus} setups={styleSetups} onChange={setStyleSetups} />
                <div className="settings-inline-fields">
                  <label>Shortest (words)<input type="number" min={80} max={800} step={10} value={letterMin} onChange={(e) => setLetterMin(Number(e.target.value) || 200)} /></label>
                  <label>Longest (words)<input type="number" min={100} max={900} step={10} value={letterMax} onChange={(e) => setLetterMax(Number(e.target.value) || 280)} /></label>
                </div>
                <label className="settings-inline-fields">Base cover letter
                  <select value={baseLetter} onChange={(e) => setBaseLetter(e.target.value)}>
                    <option value="">A file named like a base cover letter</option>
                    <option value="none">None</option>
                    {letterFiles.map((path) => <option key={path} value={path}>{path.split("/").pop()}</option>)}
                  </select>
                </label>
                {baseLetter !== "none" && (baseLetterFile
                  ? onOpenFile && <button type="button" className="btn-link" onClick={() => onOpenFile(baseLetterFile)}>Edit base letter</button>
                  : <button type="button" className="btn-link" disabled={writingBase} onClick={() => void writeBase()}>{writingBase ? "Writing your base letter…" : "Write my base letter"}</button>)}
                {baseLetterError && <p className="inline-error">{baseLetterError}</p>}
              </div>

            </div>
          )}

          {!FEATURES.candidates && activeTab === "truth" && (
            <div className="settings-section">
              <div className="settings-group">
                <h3 className="settings-group-title" id="settings-private-names">Private names</h3>
                <PrivateNamesField value={confidentialNamesText} onChange={setConfidentialNamesText} />
              </div>
              <div className="settings-group">
                <h3 className="settings-group-title" id="settings-claims-i-never-make">Claims I never make <InfoTip label="About claims i never make"><p>
                  One per line. Agy treats these as hard limits on every application.
                </p></InfoTip></h3>
                
                <textarea aria-labelledby="settings-claims-i-never-make"
                  className="settings-textarea"
                  rows={4}
                  placeholder="e.g., Never claim a professional license or certification I don't hold."
                  value={boundariesText}
                  onChange={(e) => setBoundariesText(e.target.value)}
                />
              </div>
              {FEATURES.interviews && <div className="settings-group">
                <h3 className="settings-group-title" id="settings-practice-evidence">Practice interviews <InfoTip label="About practice interviews"><p>
                  Stories you told in practice (mock) interviews can back drafts once you confirm them into your interview stories. Turn this off to keep practice interviews for interview voice and practice only. A mock interviewer's feedback never counts.
                </p></InfoTip></h3>
                
                <label className="search-check"><input type="checkbox" checked={practiceEvidence} onChange={(e) => setPracticeEvidence(e.target.checked)} />Practice interviews count as career evidence</label>
              </div>}
            </div>
          )}

          {FEATURES.interviews && activeTab === "interview" && (
            <div className="settings-section">
              <div className="settings-group">
                <h3 className="settings-group-title" id="settings-interview-logistics">Interview logistics</h3>
                <LogisticsForm values={logistics} onChange={setLogistics} />
              </div>
              {FEATURES.mockInterview && <GeminiKeySetting />}
              <div className="settings-group">
                <h3 className="settings-group-title" id="settings-story-bank">Story bank <InfoTip label="About story bank"><p>
                  Your true stories, picked from for every interview round and written answer. It grows on its own from your interview recordings and mocks; you can also edit the file directly.
                </p></InfoTip></h3>
                
                {preview?.storyBankPath ? (
                  <button type="button" className="btn-quiet btn-small" onClick={() => void window.sensei.files.reveal(preview.storyBankPath!)}>
                    Open story bank
                  </button>
                ) : <p className="empty-small">No story bank yet. It is created on your first interview prep.</p>}
              </div>
            </div>
          )}

          {activeTab === "privacy" && <div className="settings-section"><BrowserSetting />{!FEATURES.candidates && <BackupSetting />}<PrivacyAndTerms /></div>}
          {activeTab === "resume" && (
            <div className="settings-section">
              <div className="settings-group">
                <h3 className="settings-group-title" id="settings-professional-summary">Professional summary <InfoTip label="About professional summary"><p>
                  Only applies if your base resume already has a summary section. When on, Agy tailors that summary for each job; when off, it stays exactly as written.
                  {preview?.baseResumeHasSummary === false && <> <strong>Your base resume has no summary section, so this setting has no effect.</strong></>}
                </p></InfoTip></h3>
                
                <label className="settings-toggle-row">
                  <input aria-labelledby="settings-professional-summary"
                    type="checkbox"
                    checked={includeSummary}
                    onChange={(e) => setIncludeSummary(e.target.checked)}
                  />
                  <span>
                    <strong>Include Professional Summary</strong>
                    <small>Default is OFF. Agy never adds a summary your base resume doesn't have.</small>
                  </span>
                </label>
              </div>

              <p className="settings-group-desc">Length and bullets follow your base resume: each job keeps its number of bullets, and the resume keeps its number of pages.</p>
            </div>
          )}

          {activeTab === "identity" && (
            <div className="settings-section">
              <div className="settings-group">
                <h3 className="settings-group-title" id="settings-candidate-identity">Candidate identity <InfoTip label="About candidate identity"><p>{FEATURES.candidates ? "From the candidate's folder on this computer." : "Used on every resume, cover letter, and file name. Saved in your workspace on this computer."}</p></InfoTip></h3>
                
                <IdentityForm values={identity} onChange={setIdentity} />
                <div className="identity-summary-card">
                  <div><span>Base Resume:</span> <strong>{settings.baseResumePath ?? "None selected"}</strong></div>
                </div>
                <div className="identity-actions">
                  <button type="button" className="btn-quiet btn-small" onClick={() => void window.sensei.settings.chooseResume("base").then(onSettingsUpdated)}>
                    Change Base Resume File
                  </button>
                  <button type="button" className="btn-quiet btn-small" onClick={() => void window.sensei.settings.chooseResume("secondary").then(onSettingsUpdated)}>
                    Add Secondary Resume File
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>

        <div className="settings-footer">
          {saveSuccess && <span className="settings-success-indicator">✓ Preferences saved</span>}
          <button
            type="button"
            className="settings-save-btn"
            disabled={saving}
            onClick={() => void handleSavePreferences()}
          >
            {saving ? "Saving…" : "Save settings"}
          </button>
        </div>
      </div>
    </div>
  );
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
    <label>Opening<textarea className="settings-textarea" rows={3} value={setup.opening} onChange={(event) => set({ opening: event.target.value })} /></label>
    <label>Body (one paragraph per line, up to three)<textarea className="settings-textarea" rows={5} value={body} onChange={(event) => set({ body: event.target.value.split("\n").slice(0, 3) })} onBlur={() => set({ body: setup.body.map((line) => line.trim()).filter(Boolean).slice(0, 3) })} /></label>
    <label>Close<textarea className="settings-textarea" rows={2} value={setup.close} onChange={(event) => set({ close: event.target.value })} /></label>
    {edited ? <button type="button" className="btn-quiet btn-small" onClick={() => { const next = { ...setups }; delete next[style]; onChange(next); }}>Reset to default</button> : null}
  </div>;
}
