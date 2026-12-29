// Your facts (U229, U236): the one place with everything the app knows about the person, what is missing first. In the
// Recruiter Edition it carries the open candidate's name.
import type { ReactNode } from "react";
import { ABOUT_SECTIONS, type AboutSection } from "./about";
import { BulletBankPanel } from "./BulletBankPanel";
import { ContentNotice } from "./ContentNotice";
import { DataAnalysis } from "./DataAnalysis";
import { FactsToApprove } from "./GetBetter";
import { DocInline } from "./DocInline";
import { ProfileQuestions } from "./ProfileQuestions";
import { SavedAnswers } from "./SavedAnswers";
import { EmptyLine } from "./States";
import { AppPage, SectionNav } from "./Templates";
import { toast } from "./app-shared";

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

export function AboutYou({ name, section, onSection, loading, setup, newFiles, files, numbers, candidate = {}, onSignIn }: {
  /** The page's title: Your facts, or the open candidate's name. */
  name: string;
  section: AboutSection;
  /** Opens a section; it asks about unsaved text first. */
  onSection: (section: AboutSection) => void;
  /** The jobs are still being read, so a list of them would wrongly say there are none. */
  loading: boolean;
  setup: ReactNode;
  newFiles: ReactNode;
  files: ReactNode;
  numbers: ReactNode;
  /** The Recruiter Edition's own sections. */
  candidate?: Partial<Record<AboutSection, ReactNode>>;
  /** Opens Agy's panel to sign in. */
  onSignIn: () => void;
}) {
  const shown = ABOUT_SECTIONS.find((entry) => entry.id === section) ?? ABOUT_SECTIONS[0]!;
  const waits = loading && shown.id === "numbers";
  const body: Partial<Record<AboutSection, ReactNode>> = {
    missing: <Missing setup={setup} newFiles={newFiles} onSignIn={onSignIn} />,
    files,
    stories: <DocInline path="profile/story_bank.md" label="story bank" missing="No stories yet. They are written with your first interview prep." />,
    answers: <div className="about-answers">{FEATURES.applicationQuestions && <SavedAnswers onToast={toast} />}<BulletBankPanel onToast={toast} /></div>,
    numbers,
    ...candidate,
  };
  return <AppPage className="about-page" title={name}>
    <div className="section-page">
      <SectionNav label={`Sections of ${name}`} items={ABOUT_SECTIONS} value={shown.id} onChange={onSection} />
      <div className="section-page-main">
        <h2>{shown.label}</h2>
        {waits ? null : body[shown.id] ?? <EmptyLine>Nothing here yet.</EmptyLine>}
      </div>
    </div>
  </AppPage>;
}
