// Keys without ⌘, Ctrl or Alt (g then a letter, [ and ], 1 to 6, ?, and / J K L R in a round) act only for people who
// turned them on: a letter pressed by someone who thinks they are typing must never do anything (U229). This file owns
// the choice; every handler of such a key asks `singleKeysOn` first (tests/redesign-rules.test.ts).
import { flag, loadSaved, storeSaved } from "./ui-state";

const KEY = "sensei-single-keys";
const codec = flag("on", "off");

export const singleKeysOn = (): boolean => loadSaved(KEY, codec, false);
export const setSingleKeys = (on: boolean): void => storeSaved(KEY, codec, on);
