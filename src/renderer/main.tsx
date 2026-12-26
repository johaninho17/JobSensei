import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { setPdfsMarkApplied } from "../shared/tracker";
import { installMenuPlacement } from "./menu-placement";
import { installMenuDismiss } from "./menu-dismiss";
import "@fontsource-variable/atkinson-hyperlegible-next";
import "./tokens.css";
import "./styles.css";
import "./layout.css";
import "./frame.css";
import "./parts.css";
import "./jobs.css";
import "./job.css";
import "./record.css";
import { setWritesForOthers } from "../shared/whose";

// The page title is the window title: name the edition so the user always knows which build this is.
document.title = EDITION.productName;
// Every dropdown opens where there is room, never off the page (#482).
installMenuPlacement();
// Every menu and popover closes on a click outside it and on Escape (#531).
installMenuDismiss();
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
