// Drive the built app with steps to prove a change works (#524; adapted from pstack's create-verification-skill, MIT).
// Runs on a scratch copy of the fictional demo workspace, never on data/. Prints what each step read, then any console
// errors; exits 1 when a step fails or the page logged an error.
// Usage: npm run build && npm run drive -- [--out <dir>] "<step>" "<step>" ...
// Steps:
//   width <px>              window width (height 1000)
//   page <name>             a sidebar page: Overview, Jobs, Job Search, Interviews, Profile, Agy, Docs
//   add-posting <file>      Jobs → Add job → Paste the file's text → Read posting; prints the read fields and warnings
//   queue                   after add-posting: press Add to queue (title and company must be filled)
//   open-job <n|text>       open the nth job (1-based) or the first whose row contains the text
//   tab <name>              a job tab or document: Overview, Interview, Files, Posting, Resume, Cover letter, Evaluation
//   click <name>            click the button or link with this accessible name
//   read [selector]         print the visible text of the page (or of the selector), up to 3,000 characters
//   summary <label>         open a <details> menu by its summary label or text, e.g. "summary PDFs"
//   key <key>               press a key, e.g. "key Escape"
//   wait <ms>               wait, e.g. for a PDF to be made ("wait 4000")
//   click-at <x> <y>        click a point in the window (an empty spot, to close menus)
//   open-menus              list the menus and popovers that are open
//   put <path> <file>       copy a fictional fixture file into the scratch workspace at <path>
//   shot <name>             screenshot to <out>/<name>.png
import { cp, mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { createRequire } from "node:module";
import { _electron } from "playwright-core";

const args = process.argv.slice(2);
let out = resolve("drive-output");
if (args[0] === "--out") { out = resolve(args[1]); args.splice(0, 2); }
if (!args.length) { console.error("Give steps, e.g. npm run drive -- \"page Jobs\" \"open-job 1\" \"tab Posting\" \"read\""); process.exit(2); }

const root = process.cwd();
const require = createRequire(import.meta.url);
const scratch = await mkdtemp(join(tmpdir(), "sensei-drive-"));
const workspace = join(scratch, "workspace");
await cp(join(root, "examples", "demo-workspace"), workspace, { recursive: true });
await mkdir(out, { recursive: true });
const app = await _electron.launch({
  executablePath: require("electron"),
  args: [join(root, "dist-electron", "electron", "main.js")],
  env: { ...process.env, SENSEI_WORKSPACE: workspace, SENSEI_USER_DATA: join(scratch, "user-data") },
});

const errors = [];
let failed = false;
try {
  const page = await app.firstWindow();
  await page.waitForLoadState("domcontentloaded");
  page.on("console", (message) => { if (message.type() === "error") errors.push(message.text()); });
  page.on("pageerror", (error) => errors.push(String(error)));
  const settle = (ms = 500) => page.waitForTimeout(ms);
  const width = (px) => app.evaluate(({ BrowserWindow }, w) => BrowserWindow.getAllWindows()[0].setSize(w, 1000), px);
  await width(1480);
  const sidebar = async (name) => { await page.locator(".app-sidebar button", { hasText: name }).first().click(); await settle(800); };

  const steps = {
    width: async (px) => { await width(Number(px)); await settle(300); },
    page: sidebar,
    "add-posting": async (file) => {
      const text = await readFile(resolve(file), "utf8");
      await sidebar("Jobs");
      await page.getByRole("button", { name: "Add job", exact: true }).click(); await settle(300);
      await page.getByRole("tab", { name: "Paste" }).click();
      await page.locator("#add-job-input").fill(text);
      await page.getByRole("button", { name: "Read posting" }).click(); await settle(1500);
      const fields = await page.locator(".add-job-field").evaluateAll((els) => els.map((el) => `${el.querySelector("span")?.textContent?.trim() ?? "?"}: ${(el.querySelector("input")?.value ?? "") || "(empty)"}`));
      console.log(`  fields: ${fields.join(" | ")}`);
      console.log(`  warnings: ${JSON.stringify(await page.locator(".add-job-warnings li").allTextContents())}`);
    },
    queue: async () => { await page.getByRole("button", { name: /Add (to queue|\d+ jobs to the queue)/ }).click(); await settle(800); },
    "open-job": async (which) => {
      await sidebar("Jobs");
      const rows = page.locator(".jobs-table tbody tr, .job-card");
      const target = /^\d+$/.test(which) ? rows.nth(Number(which) - 1) : rows.filter({ hasText: which }).first();
      await target.click(); await settle(800);
    },
    tab: async (name) => {
      const direct = page.getByRole("tab", { name, exact: true });
      if (await direct.count()) { await direct.first().click(); await settle(); return; }
      // A tab with a count beside its name ("Interview 1", "Files 11").
      const counted = page.getByRole("tab", { name: new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*\\d+$`) });
      if (await counted.count()) { await counted.first().click(); await settle(); return; }
      await page.locator("#job-tab-application").click(); await settle(300);
      await page.getByRole("menuitem", { name, exact: true }).first().click(); await settle(800);
    },
    click: async (name) => { await page.getByRole("button", { name }).or(page.getByRole("link", { name })).first().click(); await settle(); },
    read: async (selector) => { const text = await page.locator(selector || "main, .app-main, body").first().innerText(); console.log(text.replace(/\n{3,}/g, "\n\n").slice(0, 3000).replace(/^/gm, "  | ")); },
    // Menus (#531): open a <details> menu by its summary's label or text, press a key, click a point, list what is open.
    summary: async (name) => { await page.locator(`summary[aria-label^="${name}"], summary:has-text("${name}")`).first().click(); await settle(300); },
    wait: async (ms) => { await settle(Number(ms) || 1000); },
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
    put: async (paths) => {
      const [dest, source] = paths.split(/\s+/);
      const target = resolve(workspace, dest);
      if (!target.startsWith(`${workspace}/`)) throw new Error("put writes only inside the scratch workspace");
      await mkdir(dirname(target), { recursive: true });
      await cp(resolve(source), target);
      console.log(`  put ${dest}`);
    },
    shot: async (name) => { const path = join(out, `${name || "shot"}.png`); await page.screenshot({ path }); console.log(`  saved ${path}`); },
  };

  for (const step of args) {
    const [verb, ...rest] = step.trim().split(/\s+/);
    const run = steps[verb];
    console.log(`> ${step}`);
    if (!run) { console.log(`  unknown step "${verb}"; steps: ${Object.keys(steps).join(", ")}`); failed = true; break; }
    try { await run(rest.join(" ")); } catch (error) { console.log(`  FAILED: ${String(error?.message ?? error).split("\n")[0]}`); failed = true; break; }
  }
} finally {
  await app.close();
  await rm(scratch, { recursive: true, force: true }).catch(() => undefined);
}
console.log(errors.length ? `Console errors (${errors.length}):\n${errors.map((error) => `  ${error}`).join("\n")}` : "No console errors.");
process.exit(failed || errors.length ? 1 : 0);
