// About you (U229): the one place with everything the app knows about the person. What is missing comes first, then
// their own facts, then their interviews. In the Recruiter Edition it carries the open candidate's name.
import { useState, type ReactNode } from "react";
import type { JobFolderSummary } from "../shared/schemas";
import { ABOUT_SECTIONS, type AboutSection } from "./about";
import { BulletBankPanel } from "./BulletBankPanel";
import { ContentNotice } from "./ContentNotice";
import { DataAnalysis } from "./DataAnalysis";
import { FactsToApprove, GetBetterView } from "./GetBetter";
import { DocInline } from "./DocInline";
import { MockInterviewView } from "./MockInterviewView";
import { PastInterviews } from "./PastInterviews";
import { ProfileQuestions } from "./ProfileQuestions";
import { AddRecording, RecordingsList } from "./Recordings";
import { SavedAnswers } from "./SavedAnswers";
import { EmptyLine } from "./States";
import { AppPage, SectionNav } from "./Templates";
import { toast } from "./app-shared";
import { effectiveStatus, isArchived } from "../shared/tracker";

/** The setup steps and questions that make drafts better, everything that waits for a yes, and the files nobody looked at yet. */
function Missing({ setup, newFiles, onSignIn }: { setup: ReactNode; newFiles: ReactNode; onSignIn: () => void }) {
  return <div className="about-missing">
    {setup}
    {FEATURES.profileQuestions && <ProfileQuestions onToast={toast} />}
    <FactsToApprove />
    {FEATURES.newFilesNotice && newFiles}
    {FEATURES.contentRefresh && <ContentNotice onSignIn={onSignIn} />}
    {FEATURES.dataAnalysis && <DataAnalysis onToast={toast} onSignIn={onSignIn} />}
  </div>;
}

export function AboutYou({ name, section, onSection, loading, jobs, setup, newFiles, files, numbers, candidate = {}, onOpenFile, onOpenInterview, onSignIn }: {
  /** The page's title: About you, or the open candidate's name. */
  name: string;
  section: AboutSection;
  /** Opens a section; it asks about unsaved text first. */
  onSection: (section: AboutSection) => void;
  /** The jobs are still being read, so a list of them would wrongly say there are none. */
  loading: boolean;
  jobs: JobFolderSummary[];
  setup: ReactNode;
  newFiles: ReactNode;
  files: ReactNode;
  numbers: ReactNode;
  /** The Recruiter Edition's own sections. */
  candidate?: Partial<Record<AboutSection, ReactNode>>;
  onOpenFile: (path: string) => void;
  /** Opens Agy's panel to sign in. */
  onSignIn: () => void;
  onOpenInterview: (jobId: string, roundId?: string) => void;
}) {
  const [adding, setAdding] = useState(false);
  const [practice, setPractice] = useState<{ question: null } | null>(null);
  const shown = ABOUT_SECTIONS.find((entry) => entry.id === section) ?? ABOUT_SECTIONS[0]!;
  const has = (id: AboutSection) => ABOUT_SECTIONS.some((entry) => entry.id === id);
  const waits = loading && ["mocks", "past", "numbers"].includes(shown.id);
  const current = jobs.filter((job) => effectiveStatus(job) === "interviewing" && !isArchived(job)).sort((a, b) => Date.parse(b.modifiedAt) - Date.parse(a.modifiedAt));
  const startMock = () => { setPractice({ question: null }); if (shown.id !== "mocks") onSection("mocks"); };
  const body: Partial<Record<AboutSection, ReactNode>> = {
    missing: <Missing setup={setup} newFiles={newFiles} onSignIn={onSignIn} />,
    files,
    stories: <DocInline path="profile/story_bank.md" label="story bank" missing="No stories yet. They are written with your first interview prep." />,
    answers: <div className="about-answers">{FEATURES.applicationQuestions && <SavedAnswers onToast={toast} />}<BulletBankPanel onToast={toast} /></div>,
    better: <GetBetterView />,
    recordings: <RecordingsList jobs={jobs} onOpenFile={onOpenFile} />,
    mocks: <MockInterviewView jobs={current} practice={practice} onPracticeStarted={() => setPractice(null)} onToast={toast} onOpenFile={onOpenFile} />,
    past: <PastInterviews jobs={jobs} onOpen={onOpenInterview} />,
    numbers,
    ...candidate,
  };
  return <AppPage className="about-page" title={name} actions={has("recordings") ? <>
    <button className="btn-quiet" onClick={() => setAdding(true)}>Add a recording</button>
    {has("mocks") && shown.id !== "mocks" && <button className="btn-quiet" onClick={startMock}>Practice out loud</button>}
  </> : undefined}>
    <div className="section-page">
      <SectionNav label={`Sections of ${name}`} items={ABOUT_SECTIONS} value={shown.id} onChange={onSection} />
      <div className="section-page-main">
        <h2>{shown.label}</h2>
        {waits ? null : body[shown.id] ?? <EmptyLine>Nothing here yet.</EmptyLine>}
      </div>
    </div>
    {adding && <AddRecording jobs={jobs} onClose={() => setAdding(false)} />}
  </AppPage>;
}
