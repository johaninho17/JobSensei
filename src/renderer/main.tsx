import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { setPdfsMarkApplied } from "../shared/tracker";
import { installMenuPlacement } from "./menu-placement";
import { installMenuDismiss } from "./menu-dismiss";
import { installDialogFocus } from "./dialog-focus";
import { installKeepFocus } from "./keep-focus";
import "@fontsource-variable/atkinson-hyperlegible-next";
import "./tokens.css";
import "./styles.css";
import "./layout.css";
import { setClock } from "../shared/dates";
import { setWritesForOthers } from "../shared/whose";

// Until a page is open (App names it), the window has the edition's name.
document.title = EDITION.productName;
// Times read as this computer shows them, 12 or 24 hours (#798).
setClock(window.sensei.app.clock);
// Every dropdown opens where there is room, never off the page (#482).
installMenuPlacement();
// Every menu and popover closes on a click outside it and on Escape (#531).
installMenuDismiss();
// Every window over the page keeps Tab inside and gives the focus back when it closes (#797).
installDialogFocus();
// A control that is drawn anew or off for a moment gets the focus back (#797). After the dialogs, which go first.
installKeepFocus();
// Drafts count as applied only where the edition says so (a recruiter marks jobs applied).
setWritesForOthers(FEATURES.candidates);
setPdfsMarkApplied(FEATURES.pdfsMarkApplied);
// Development only: a test script can run a mock with a recorded answer (#255).
if (FEATURES.mockInterview) void import("./mock/dev-spike").then((module) => module.registerMockDevHook()).catch(() => undefined);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
