// Saved answers, in Your facts (#162): written application answers the person copied or edited, reused on later jobs.
import { useEffect, useState } from "react";
import type { AnswerBank } from "../shared/answer-bank";
import { GroupedList } from "./GroupedList";
import { EmptyLine } from "./States";

export function SavedAnswers({ onToast }: { onToast: (message: string) => void }) {
  const [bank, setBank] = useState<AnswerBank | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  useEffect(() => { void window.sensei.answerBank.list().then(setBank).catch(() => setBank(null)); }, []);
  if (!bank) return null;
  if (!bank.answers.length) return <EmptyLine>No saved answers. One is kept when you copy or edit an answer on a job.</EmptyLine>;
  async function remove(id: string) {
    setBank(await window.sensei.answerBank.remove(id));
    onToast("Saved answer removed.");
  }
  return <GroupedList label="Saved answers" storeKey="saved-answers" openId={openId} onOpenRow={setOpenId} groups={[{ id: "answers", title: "Saved answers", first: 12, rows: bank.answers.map((saved) => ({
    id: saved.id,
    title: saved.question,
    place: saved.company,
    detail: <div className="saved-answer"><p>{saved.answer}</p><button className="btn-link" onClick={() => void remove(saved.id)}>Remove</button></div>,
  })) }]} />;
}
