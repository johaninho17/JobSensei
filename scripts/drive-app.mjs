// Drive the built app with steps to prove a change works (#524; adapted from pstack's create-verification-skill, MIT).
// Runs on a scratch copy of the fictional demo workspace, never on data/ or the user's real folders. With
// JOBSENSEI_EDITION=recruiter the scratch folder is a recruiter root whose one candidate is the demo workspace (#546).
// Prints what each step read, then any console errors; exits 1 when a step fails, the page logged an error, or the app
// opened a folder outside the scratch dir.
// Usage: npm run build && npm run drive -- [--out <dir>] [--empty] "<step>" "<step>" ...
// The real Agy never starts (#603): the app gets a scratch HOME whose .local/bin/agy is a stub that waits and logs its
// calls. A HOME you set outside your own folder is kept: its .local/bin/agy is your fake, or leave it out to see a computer
// without Agy.
// --empty starts on an empty workspace, as on a first launch (#576).
// A step that takes over 60 s (a wait: its own time more) fails the run and closes the app; DRIVE_STEP_MS changes the limit.
// A start that fails on the known copy fault (#655) is tried again, up to 3 times, and says so.
// Steps:
//   width <px>[x<px>]       window width, and height (1000 without one), e.g. "width 1280x800"
//   zoom <percent>          text and everything else larger, e.g. "zoom 125"; "zoom 100" goes back
//   page <name>             a page by its name in the frame (src/renderer/places.ts): Jobs, Job Search, Interviews, Profile, Get better, Mock interview, Numbers, Settings, Agy, Help, Pipeline, Postings, Reports
//   add-posting <file>      Add a job (or the Recruiter Edition's Jobs page) → Paste the file's text → Read posting; prints the read fields and warnings
//   queue                   after add-posting: press Save and draft with Agy (title and company must be filled)
//   open-job <n|text>       open the nth job (1-based) or the first whose row contains the text
//   tab <name>              a job tab or document: Overview, Interview, Files, Posting, Resume, Cover letter, Evaluation
//   click <name>            click the button, link, or tab with this accessible name
//   fill <label> <file>    type a file's text into the field with this accessible name (e.g. a pasted transcript)
//   read [selector]         print the visible text of the page (or of the selector), up to 3,000 characters
//   summary <label>         open a <details> menu by its summary label or text, e.g. "summary PDFs"
//   fill <label> -> <text>  replace the text of a field, found by its label
//   key <key>               press a key, e.g. "key Escape"
//   wait <ms>               wait, e.g. for a PDF to be made ("wait 4000")
//   select <label> -> <option>  choose an option of a list, by its words (e.g. a job's Application status)
//   click-at <x> <y>        click a point in the window (an empty spot, to close menus)
//   open-menus              list the menus and popovers that are open
//   remove <path>           delete a file of the scratch workspace, e.g. the base resume (then rescan or reopen the page)
//   drop <file>             drop a file on the page's drop area, as from Finder
//   pick <file>             the next file pickers answer with this file; run it before the click that opens one
//   window <n>              work in the nth open window, e.g. 2 after "Open in window"; "window 1" goes back
//   put <path> <file>       copy a fictional fixture file (or folder) into the scratch workspace at <path>
//   clear-jobs              remove every job from the scratch workspace
//   drag <card text> -> <status>  drag a board card with the mouse to a column (or Rejected, Withdrawn), e.g. "drag Nurse -> Applied"
//   lift <card text>        start dragging a board card and hold it, to look at the drop targets; "release" lets go
//   double-click-row <n> <percent>  double-click the nth list row this far across its width; fails when the job doesn't open
//   brass                   list what is brass on screen; fails when more than one thing is
//   focused                 print the element that has the focus
//   theme <light|dark>      the app's theme (reloads the window)
//   agy <open|closed>       the Agy panel
//   shot <name>             screenshot to <out>/<name>.png
import { chmod, cp, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir, userInfo } from "node:os";
import { spawnSync } from "node:child_process";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { createRequire } from "node:module";
import { _electron } from "playwright-core";

const args = process.argv.slice(2);
let out = resolve("drive-output");
if (args[0] === "--out") { out = resolve(args[1]); args.splice(0, 2); }
const empty = args[0] === "--empty";
if (empty) args.shift();
if (!args.length) { console.error("Give steps, e.g. npm run drive -- \"page Jobs\" \"open-job 1\" \"tab Posting\" \"read\""); process.exit(2); }

const root = process.cwd();
const require = createRequire(import.meta.url);
const scratch = await realpath(await mkdtemp(join(tmpdir(), "sensei-drive-")));
const workspace = join(scratch, "workspace");
const userData = join(scratch, "user-data");
// DRIVE_WORKSPACE copies another workspace instead, so a page is seen with full data. The original is only read; keep the pictures private.
const demo = process.env.DRIVE_WORKSPACE ? resolve(process.env.DRIVE_WORKSPACE) : join(root, "examples", "demo-workspace");
const { EDITION_MARKER, parseEdition } = require(join(root, "dist-electron", "src", "shared", "edition.js"));
const edition = parseEdition(process.env.JOBSENSEI_EDITION);
if (edition === "recruiter") await seedRecruiterRoot(workspace);
else if (empty) await mkdir(workspace, { recursive: true });
else await cp(demo, workspace, { recursive: true });
if (process.env.DRIVE_WORKSPACE) await noSchedule(join(workspace, ".sensei", "job-search", "settings.json"));
const env = { ...process.env, SENSEI_WORKSPACE: workspace, SENSEI_USER_DATA: userData };
// A HOME outside the user's own folder is the caller's scratch HOME; otherwise the run makes one with a stub Agy.
const real = await realpath(userInfo().homedir);
const given = process.env.HOME ? await realpath(process.env.HOME).catch(() => null) : null;
const ownHome = !given || given === real || given.startsWith(`${real}/`);
const home = ownHome ? join(scratch, "home") : given;
const agyLog = join(scratch, "agy-calls.log");
const stub = join(home, ".local", "bin", "agy");
if (ownHome) {
  await mkdir(dirname(stub), { recursive: true });
  // It waits only in a terminal, so the app's quick questions to Agy still get an (empty) answer.
  await writeFile(stub, `#!/bin/sh\necho "$*" >> "${agyLog}"\nif [ -t 0 ]; then echo "Stub Agy (npm run drive)."; exec sleep 3600; fi\n`);
  await chmod(stub, 0o755);
}
env.HOME = env.USERPROFILE = home;
if (empty) env.PATH = [dirname(stub), "/usr/bin", "/bin", "/usr/sbin", "/sbin"].join(":");

/** Stops the run unless the Agy the app would start is the scratch HOME's own (or, with a caller's HOME, there is none). */
async function onlyStubAgy(found) {
  const path = found ? await realpath(found) : null;
  if (path ? path === stub : !ownHome) return;
  console.error(`STOPPED: the app would start ${path ?? "an Agy found nowhere"}, not the stub at ${stub}.`);
  process.exitCode = 1;
  throw new Error("Not the stub Agy.");
}
const terminalModule = join(root, "dist-electron", "electron", "terminal.js");
const before = { HOME: process.env.HOME, PATH: process.env.PATH };
Object.assign(process.env, { HOME: env.HOME, PATH: env.PATH });
const expected = require(terminalModule).resolveAgyExecutable();
Object.assign(process.env, before);
// Checked before the app opens, so another Agy never starts.
await onlyStubAgy(expected);
await mkdir(out, { recursive: true });
const app = await _electron.launch({
  executablePath: require("electron"),
  args: ["-r", join(root, "scripts", "quiet-window.cjs"), join(root, "dist-electron", "electron", "main.js")],
  env,
});
// The main process says why it refused a folder; keep its output to report that when the run stops.
const mainLog = [];
app.process().stdout?.on("data", (chunk) => mainLog.push(String(chunk)));
app.process().stderr?.on("data", (chunk) => mainLog.push(String(chunk)));

// Asked again inside the app, which also looks in its own resources folder.
await onlyStubAgy(await app.evaluate((_electron, path) => process.mainModule.require(path).resolveAgyExecutable(), terminalModule)).catch(async (error) => { await app.close(); throw error; });

/** A copy of a real workspace keeps its search schedule off, so a run never searches or leaves a schedule behind. */
async function noSchedule(path) {
  const settings = await readFile(path, "utf8").then(JSON.parse, () => null);
  if (settings?.schedule) await writeFile(path, JSON.stringify({ ...settings, schedule: { ...settings.schedule, enabled: false } }, null, 2));
}

async function within(what, ms, work) {
  let timer;
  const late = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`"${what}" did not finish within ${ms} ms.`)), ms); });
  try { return await Promise.race([work, late]); } finally { clearTimeout(timer); }
}

/** A recruiter root in scratch: the roster names one fictional candidate, whose folder is the demo workspace. */
async function seedRecruiterRoot(folder) {
  const { CANDIDATES_DIR, RECRUITER_SETTINGS_PATH, ROSTER_PATH, candidateIdFor, recruiterSettingsSchema, rosterSchema } = require(join(root, "dist-electron", "src", "shared", "candidates.js"));
  const id = candidateIdFor("Alex Morgan", "demo");
  const now = new Date().toISOString();
  await cp(demo, join(folder, CANDIDATES_DIR, id), { recursive: true });
  const write = async (path, value) => { await mkdir(dirname(join(folder, path)), { recursive: true }); await writeFile(join(folder, path), JSON.stringify(value, null, 2)); };
  await write(EDITION_MARKER, { edition: "recruiter", createdAt: now });
  await write(ROSTER_PATH, rosterSchema.parse({ schemaVersion: 1, candidates: [{ id, displayName: "Alex Morgan", status: "active", createdAt: now }], updatedAt: now }));
  await write(RECRUITER_SETTINGS_PATH, recruiterSettingsSchema.parse({ schemaVersion: 1, recruiterName: "Sam Rivera", agency: "Northwind Talent", activeCandidateId: id, updatedAt: now }));
}

/** The folder the app saved as its workspace; it must sit inside scratch, since anything else is the user's real data. */
async function openedFolder() {
  const saved = await readFile(join(userData, "settings.json"), "utf8").then((raw) => JSON.parse(raw).workspacePath, () => null);
  const rel = typeof saved === "string" ? relative(scratch, resolve(saved)) : "..";
  return { saved, inside: rel !== "" && !rel.startsWith("..") && !isAbsolute(rel), rel };
}

class FolderEscape extends Error {}
/** The first copy of Agy's files sometimes fails under Playwright's debugger on a busy computer, never in the app itself (#655). */
const START_FAULT = /startup initialization error: Error: (?:ENOTSUP|EISDIR)/;
const STARTS = 3;
const start = Number(process.env.DRIVE_START || 1);
let stepRan = false;
const errors = [];
let failed = false;
try {
  let page = await app.firstWindow();
  await page.waitForLoadState("domcontentloaded");
  // The app saves its workspace before it opens the window, so this is the folder it opened (#546).
  const opened = await openedFolder();
  if (!opened.inside) {
    const why = mainLog.join("").split("\n").filter((line) => /folder|startup/i.test(line)).slice(0, 3).join(" | ");
    throw new FolderEscape(`the app opened ${opened.saved ?? "no folder"}, not the scratch copy ${workspace}.${why ? ` Main process: ${why}` : ""}`);
  }
  console.log(`Folder: ${opened.rel} in scratch (${edition} edition)`);
  page.on("console", (message) => { if (message.type() === "error") errors.push(message.text()); });
  page.on("pageerror", (error) => errors.push(String(error)));
  const settle = (ms = 500) => page.waitForTimeout(ms);
  const width = (px, height = 1000) => app.evaluate(({ BrowserWindow }, size) => BrowserWindow.getAllWindows()[0].setSize(...size), [px, height]);
  await width(1480);
  /** Opens a page by its name: its place in the top bar, then the page in the row under it (none when a place has one page). */
  const PLACE_OF = { "Jobs": 0, "All jobs": 0, "Job Search": 0, "Interviews": 0, "Profile": 1, "Get better": 1, "Mock interview": 1, "Numbers": 1, "Settings": 2, "Agy": 2, "Help": 2, "Pipeline": -1, "Postings": -1, "Reports": -1 };
  const openPage = async (name) => {
    if (!(name in PLACE_OF)) throw new Error(`no page "${name}"; pages: ${Object.keys(PLACE_OF).join(", ")}`);
    if (edition === "recruiter" && name === "Help") { await page.getByRole("button", { name: "Quick settings" }).click(); await page.getByRole("menuitem", { name: "Help" }).click(); await settle(800); return; }
    await page.locator(".place-link").nth(PLACE_OF[name] + (edition === "recruiter" ? 1 : 0)).click(); await settle(800);
    const inRow = page.locator(".page-row button", { hasText: name === "Jobs" ? "All jobs" : name });
    if (await inRow.count()) { await inRow.first().click(); await settle(800); }
  };

  // Mouse steps for the board (#586): real mouse moves, so the browser starts its own drag.
  const lift = async (text) => {
    const box = await page.locator(".job-card", { hasText: text }).first().locator("h3").boundingBox();
    if (!box) throw new Error(`no card with "${text}"`);
    await page.mouse.move(box.x + 12, box.y + 8);
    await page.mouse.down();
    await page.mouse.move(box.x + 24, box.y + 20, { steps: 4 });
    await settle(200);
  };
  const steps = {
    width: async (size) => { await width(...size.split("x").map(Number)); await settle(300); },
    zoom: async (percent) => { await app.evaluate(({ BrowserWindow }, factor) => BrowserWindow.getAllWindows()[0].webContents.setZoomFactor(factor), Number(percent) / 100); await settle(400); },
    page: openPage,
    "add-posting": async (file) => {
      const text = await readFile(resolve(file), "utf8");
      const firstJob = page.locator(".first-setup").getByRole("button", { name: "Add a job" });
      if (await firstJob.count()) await firstJob.click();
      else await page.getByRole("button", { name: "Add a job", exact: true }).click();
      await settle(300);
      await page.getByRole("tab", { name: "Paste" }).click();
      await page.locator("#add-job-input").fill(text);
      await page.getByRole("button", { name: "Read posting" }).click(); await settle(1500);
      const fields = await page.locator(".add-job-field").evaluateAll((els) => els.map((el) => `${el.querySelector("span")?.textContent?.trim() ?? "?"}: ${(el.querySelector("input")?.value ?? "") || "(empty)"}`));
      console.log(`  fields: ${fields.join(" | ")}`);
      console.log(`  warnings: ${JSON.stringify(await page.locator(".add-job-warnings li").allTextContents())}`);
    },
    queue: async () => { await page.getByRole("button", { name: /Save (and draft with Agy|\d+ jobs and draft with Agy)/ }).click(); await settle(800); },
    "open-job": async (which) => {
      await openPage("Jobs");
      const rows = page.locator(".job-row, .job-card");
      const target = /^\d+$/.test(which) ? rows.nth(Number(which) - 1) : rows.filter({ hasText: which }).first();
      await target.dblclick({ position: { x: 24, y: 12 } }); await settle(800);
    },
    tab: async (name) => {
      const direct = page.getByRole("tab", { name, exact: true });
      if (await direct.count()) { await direct.first().click(); await settle(); return; }
      // A tab with a count or a badge beside its name ("Interview 1", "Files 11", "Resume +3").
      const counted = page.getByRole("tab", { name: new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?!\\w)`) });
      if (await counted.count()) { await counted.first().click(); await settle(); return; }
      // Pages you look up sit in the job page's More menu (#550, U199).
      await page.locator("#job-tab-more").click(); await settle(300);
      await page.locator(".tab-more-item").filter({ has: page.locator("strong", { hasText: new RegExp(`^${name}`) }) }).first().click(); await settle(800);
    },
    // A button, link, tab, or a row of an open menu (view switch groups use menuitemradio, #551).
    click: async (label) => { const exact = label.startsWith("="); const name = exact ? new RegExp(`^${label.slice(1).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`) : label; await page.getByRole("button", { name }).or(page.getByRole("link", { name })).or(page.getByRole("tab", { name })).or(page.getByRole("menuitem", { name })).or(page.getByRole("menuitemradio", { name })).or(page.getByRole("checkbox", { name })).first().click(); await settle(); },
    read: async (selector) => { const text = await page.locator(selector || "main, .app-main, body").first().innerText(); console.log(text.replace(/\n{3,}/g, "\n\n").slice(0, 3000).replace(/^/gm, "  | ")); },
    // Menus (#531): open a <details> menu by its summary's label or text, press a key, click a point, list what is open.
    summary: async (name) => { await page.locator(`summary[aria-label^="${name}"], summary:has-text("${name}")`).first().click(); await settle(300); },
    wait: async (ms) => { await settle(Number(ms) || 1000); },
    select: async (arg) => {
      const [label, option] = arg.split(" -> ");
      await page.getByLabel(label).first().selectOption({ label: option }); await settle(500);
    },
    fill: async (arg) => {
      // "<label> -> <text>", or "<label> <file>" for a text of several lines.
      const words = arg.split(" ");
      const [label, text] = arg.includes(" -> ") ? arg.split(" -> ") : [words.slice(0, -1).join(" "), await readFile(resolve(words.at(-1)), "utf8")];
      await page.getByLabel(label).first().fill(text ?? ""); await settle(300);
    },
    key: async (key) => { await page.keyboard.press(key); await settle(300); },
    "click-at": async (xy) => { const [x, y] = xy.split(/\s+/).map(Number); await page.mouse.click(x, y); await settle(300); },
    "open-menus": async () => {
      const open = await page.evaluate(() => [
        ...[...document.querySelectorAll("details[open]")].filter((d) => [...d.children].some((c) => c.matches(".menu, .info-tip-body"))).map((d) => d.querySelector("summary")?.getAttribute("aria-label") || d.querySelector("summary")?.textContent?.trim() || "details"),
        ...[...document.querySelectorAll('[aria-haspopup="menu"][aria-expanded="true"]')].map((b) => b.getAttribute("aria-label") || b.textContent?.trim() || "menu"),
      ]);
      console.log(`  open menus: ${open.length ? open.join(" | ") : "none"}`);
    },
    // Fixtures (#553): copy a fictional file into the scratch workspace, e.g. `put jobs/<id>/interviews/company_research.json <file>`.
    window: async (n) => {
      const next = app.windows()[Number(n) - 1];
      if (!next) throw new Error(`only ${app.windows().length} window(s) open`);
      page = next;
      await page.waitForLoadState("domcontentloaded");
      await settle(300);
    },
    put: async (paths) => {
      const [dest, source] = paths.split(/\s+/);
      const target = resolve(workspace, dest);
      if (!target.startsWith(`${workspace}/`)) throw new Error("put writes only inside the scratch workspace");
      await mkdir(dirname(target), { recursive: true });
      await cp(resolve(source), target, { recursive: true });
      console.log(`  put ${dest}`);
    },
    remove: async (path) => {
      const target = resolve(workspace, path);
      if (!target.startsWith(`${workspace}/`)) throw new Error("remove deletes only inside the scratch workspace");
      await rm(target);
      console.log(`  removed ${path}`);
    },
    drop: async (file) => {
      const box = await page.locator(".drop-area").first().boundingBox();
      if (!box) throw new Error("no drop area on this page");
      const session = await page.context().newCDPSession(page);
      const data = { items: [], files: [resolve(file)], dragOperationsMask: 1 };
      for (const type of ["dragEnter", "dragOver", "drop"]) await session.send("Input.dispatchDragEvent", { type, x: box.x + box.width / 2, y: box.y + box.height / 2, data });
      await settle(1500);
    },
    pick: async (file) => { await app.evaluate(({ dialog }, path) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] }); }, resolve(file)); },
    "clear-jobs": async () => { await rm(join(workspace, "jobs"), { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); await mkdir(join(workspace, "jobs")); await settle(1500); },
    lift,
    release: async () => { await page.mouse.up(); await settle(300); },
    drag: async (what) => {
      const [text, status] = what.split(/\s*->\s*/);
      await lift(text);
      const box = await page.locator(`[data-group="${status.toLowerCase()}"]`).boundingBox();
      if (!box) { await page.mouse.up(); throw new Error(`no ${status} to drop on`); }
      const y = Math.min(Math.max(box.y + 20, 0) + 10, box.y + box.height - 5);
      await page.mouse.move(box.x + box.width / 2, y, { steps: 8 }); await settle(200);
      await page.mouse.up(); await settle(700);
    },
    "double-click-row": async (what) => {
      const [n, percent, down = 50] = what.split(/\s+/).map(Number);
      const row = page.locator(".job-row").nth(n - 1);
      const role = (await row.locator(".job-row-role").innerText()).trim();
      const box = await row.boundingBox();
      const at = [box.x + (box.width * percent) / 100, box.y + (box.height * down) / 100];
      // A hand leaves time between the presses, in which the preview opens and the rows may move.
      await page.mouse.click(...at); await settle(150);
      await page.mouse.move(...at); await page.mouse.down({ clickCount: 2 }); await page.mouse.up({ clickCount: 2 }); await settle(800);
      const opened = await page.locator(".job-page").count() > 0;
      console.log(`  ${opened ? "opened the job" : "the job did not open"}`);
      if (!opened) throw new Error("the double-click did not open the job");
      const title = (await page.locator(".job-page h1").first().innerText()).trim();
      if (!title.includes(role)) throw new Error(`the double-click was on "${role}" but opened "${title}"`);
    },
    // The shell's parts and anything that makes the page scroll sideways (#585).
    widths: async () => {
      console.log(`  ${await page.evaluate(() => {
        const px = (selector) => { const el = document.querySelector(selector); const box = el?.getBoundingClientRect(); return el && box.width && getComputedStyle(el).visibility !== "hidden" ? Math.round(box.width) : 0; };
        const view = document.querySelector(".viewer-panel");
        const head = document.querySelector(".terminal-header");
        const tabs = [...document.querySelectorAll(".workspace-tabs > *")].map((el) => Math.round(el.getBoundingClientRect().top));
        return `window ${window.innerWidth} | page ${px(".viewer-panel")} | Agy ${px(".terminal-panel")} | sideways ${view ? view.scrollWidth - view.clientWidth : 0} | Agy ${document.querySelector(".is-agy-drawer") ? "below the page" : "beside the page"} | Agy header ${head ? Math.round(head.getBoundingClientRect().height) : 0} high, over by ${head ? head.scrollWidth - head.clientWidth : 0} | tab rows ${new Set(tabs).size}`;
      })}`);
    },
    // Brass means "do this next" and shows once (U229): what on screen has it as a colour of its own.
    brass: async () => {
      const found = await page.evaluate(() => {
        const probe = document.body.appendChild(document.createElement("i")); probe.style.color = "var(--brass)"; const brass = getComputedStyle(probe).color; probe.remove();
        const has = (el) => { const style = getComputedStyle(el); return el.getClientRects().length > 0 && (style.color === brass || style.backgroundColor === brass || ["Top", "Right", "Bottom", "Left"].some((side) => style[`border${side}Color`] === brass && style[`border${side}Width`] !== "0px")); };
        return [...document.querySelectorAll(".shell *")].filter((el) => has(el) && !(el.parentElement && has(el.parentElement)) && !el.closest(".terminal-host")).map((el) => el.className || el.tagName);
      });
      console.log(`  brass: ${found.length ? found.join(" | ") : "none"}`);
      if (found.length > 1) throw new Error("brass shows more than once");
    },
    // How long the window is busy: typing in a labelled box, letter by letter, or one press of a button.
    "time-typing": async (arg) => {
      const [label, text] = arg.split(" -> ");
      await page.getByLabel(label).first().focus();
      const times = [];
      for (const letter of text) {
        await page.evaluate(() => { window.driveTimed = new Promise((done) => document.addEventListener("keydown", () => { const from = performance.now(); requestAnimationFrame(() => requestAnimationFrame(() => done(performance.now() - from))); }, { once: true, capture: true })); });
        await page.keyboard.press(letter);
        times.push(Math.round(await page.evaluate(() => window.driveTimed)));
      }
      console.log(`  ms per letter: ${times.join(", ")}`);
    },
    "time-click": async (label) => {
      const button = page.getByRole("button", { name: label }).first();
      const ms = await button.evaluate((el) => new Promise((done) => { const from = performance.now(); el.click(); requestAnimationFrame(() => requestAnimationFrame(() => done(performance.now() - from))); }));
      console.log(`  ${Math.round(ms)} ms`); await settle(300);
    },
    focused: async () => { console.log(`  focus: ${await page.evaluate(() => { const el = document.activeElement; return el ? `${el.tagName.toLowerCase()} "${el.getAttribute("aria-label") ?? el.textContent?.trim().slice(0, 80) ?? ""}"` : "none"; })}`); },
    // Text drawn wider than its card (#586).
    spills: async () => {
      const wide = await page.locator(".job-card").evaluateAll((cards) => cards.flatMap((card) => {
        const edge = card.getBoundingClientRect().right;
        return [...card.querySelectorAll("h3 span, p, .job-card-fact-text")].filter((el) => { const range = document.createRange(); range.selectNodeContents(el); return range.getBoundingClientRect().right > edge; }).map((el) => el.textContent.trim().slice(0, 60));
      }));
      console.log(`  text past its card: ${wide.length ? wide.join(" | ") : "none"}`);
    },
    // Select mode's "Mark as" buttons share their names with the header's views, so they get their own step.
    "mark-as": async (status) => { await page.locator(".select-bar-actions").getByRole("button", { name: status, exact: true }).click(); await settle(700); },
    theme: async (name) => { await page.evaluate((value) => window.localStorage.setItem("sensei-theme-v2", value), name); await page.reload(); await settle(1500); },
    agy: async (state) => { const toggle = page.locator(".agy-toggle"); if ((await toggle.getAttribute("aria-pressed") === "true") !== (state === "open")) { await toggle.click(); await settle(600); } },
    shot: async (name) => { const path = join(out, `${name || "shot"}.png`); 
      // A zoomed page comes out cropped from Playwright, so Electron takes that picture itself.
      const zoomed = await app.evaluate(async ({ BrowserWindow }) => { const contents = BrowserWindow.getAllWindows()[0].webContents; return contents.getZoomFactor() === 1 ? null : (await contents.capturePage()).toPNG().toString("base64"); });
      if (zoomed) await writeFile(path, Buffer.from(zoomed, "base64")); else await page.screenshot({ path });
      console.log(`  saved ${path}`);
    },
  };

  for (const step of args) {
    stepRan = true;
    const [verb, ...rest] = step.trim().split(/\s+/);
    const run = steps[verb];
    console.log(`> ${step}`);
    if (!run) { console.log(`  unknown step "${verb}"; steps: ${Object.keys(steps).join(", ")}`); failed = true; break; }
    try { await within(step, Number(process.env.DRIVE_STEP_MS || 60_000) + (verb === "wait" ? Number(rest[0]) || 0 : 0), run(rest.join(" "))); } catch (error) { console.log(`  FAILED: ${String(error?.message ?? error).split("\n")[0]}`); failed = true; break; }
  }
} catch (error) {
  if (!(error instanceof FolderEscape)) throw error;
  console.log(`STOPPED: ${error.message}`);
  failed = true;
} finally {
  // A dialog or a stuck window can keep the app from closing, so it is ended after 10 s.
  // Unsaved edits ask before closing; the answer here is to close, with no question on the user's screen.
  await app.evaluate(({ dialog }) => { dialog.showMessageBoxSync = (_window, options) => { console.log(`Asked: ${options.message}`); return 1; }; }).catch(() => undefined);
  await within("closing the app", 10_000, app.close()).catch((error) => { console.log(error.message); failed = true; app.process().kill("SIGKILL"); });
  if (ownHome) console.log(`Stub Agy calls: ${(await readFile(agyLog, "utf8").catch(() => "")).split("\n").filter(Boolean).length}`);
  await rm(scratch, { recursive: true, force: true }).catch(() => undefined);
}
// Only before the first step, so no step ever runs twice.
if (failed && !stepRan && start < STARTS && START_FAULT.test(mainLog.join(""))) {
  console.log(`The app didn't start (#655). Starting it again, ${start + 1} of ${STARTS}.`);
  process.exit(spawnSync(process.execPath, process.argv.slice(1), { stdio: "inherit", env: { ...process.env, DRIVE_START: String(start + 1) } }).status ?? 1);
}
console.log(errors.length ? `Console errors (${errors.length}):\n${errors.map((error) => `  ${error}`).join("\n")}` : "No console errors.");
process.exit(failed || errors.length ? 1 : 0);
