// Settings → Privacy and data → "Open links in": the browser web links open in on this computer (saved at once, not
// with the rest of Settings, because it belongs to the computer, not the profile). Owner: electron/browser-choice.ts.
import { useEffect, useState } from "react";
import { SettingsRow } from "./Templates";
import { toast } from "./app-shared";

export function BrowserSetting() {
  const [state, setState] = useState<{ choice: string; options: Array<{ id: string; name: string }> } | null>(null);
  useEffect(() => { void window.sensei.app.browser().then(setState).catch(() => setState(null)); }, []);
  if (!state) return null;
  async function choose(choice: string) {
    const next = await window.sensei.app.setBrowser(choice);
    setState((current) => current && { ...current, choice: next });
    toast("Saved.");
  }
  return <SettingsRow title="Open links in" htmlFor="settings-open-links-in" note="If it can't start, your default browser is used"
    control={<select id="settings-open-links-in" value={state.choice} onChange={(event) => void choose(event.target.value)}>
      {state.options.map((option) => <option key={option.id} value={option.id}>{option.name}</option>)}
    </select>} />;
}
