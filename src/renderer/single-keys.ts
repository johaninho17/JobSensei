// Keys without ⌘, Ctrl or Alt (g then a letter, [ and ], 1 to 6, ?, and / J K L R in a round) act only for people who
// did not turn them off: a letter pressed by someone who thinks they are typing can then do nothing. This file owns the
// choice; every handler of such a key asks `singleKeysOn` first.
import { flag, loadSaved, storeSaved } from "./ui-state";

const KEY = "sensei-single-keys";
const codec = flag("on", "off");

export const singleKeysOn = (): boolean => loadSaved(KEY, codec, true);
export const setSingleKeys = (on: boolean): void => storeSaved(KEY, codec, on);
