// Screenshots of the built app's pages (ledger U77, U78) for visual QA: light and dark, wide and narrow, with the Agy
// panel open and closed. Runs on a scratch copy of the fictional demo workspace, never on data/.
// Usage: npm run build && node scripts/screenshot-pages.mjs <out-dir> [Today,Jobs,...]  (names as in drive-app.mjs; default Jobs)
// SHOT_WIDTHS=1480,1920 and SHOT_THEMES=light choose the window widths and themes (default 1480,1000 and light,dark).
import { cp, mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createRequire } from "node:module";
import { _electron } from "playwright-core";

const out = resolve(process.argv[2] ?? "screenshots");
const pages = (process.argv[3] ?? "Jobs").split(",").map((name) => name.trim()).filter(Boolean);
const root = process.cwd();
const require = createRequire(import.meta.url);
const scratch = await mkdtemp(join(tmpdir(), "sensei-shot-"));
const workspace = join(scratch, "workspace");
await cp(join(root, "examples", "demo-workspace"), workspace, { recursive: true });
await mkdir(out, { recursive: true });
const app = await _electron.launch({
  executablePath: require("electron"),
  args: [join(root, "dist-electron", "electron", "main.js")],
  env: { ...process.env, SENSEI_WORKSPACE: workspace, SENSEI_USER_DATA: join(scratch, "user-data") },
});
try {
  const page = await app.firstWindow();
  await page.waitForLoadState("domcontentloaded");
  const size = (width, height) => app.evaluate(({ BrowserWindow }, [w, h]) => BrowserWindow.getAllWindows()[0].setSize(w, h), [width, height]);
  // Pages by name; "Job" opens the first job, "Job posting" its posting, "Job resume" its resume.
  const open = async (name) => {
    const target = name.startsWith("Job") ? "Jobs" : name;
    const inRow = page.locator(".page-row button", { hasText: target });
    const section = page.locator(".about-page .section-nav button", { hasText: target });
    // The place that has the page: by its own name, by its row of pages, or by a section of About you.
    for (const place of await page.locator(".place-link").all()) {
      await place.click(); await page.waitForTimeout(300);
      if ((await place.innerText()).trim() === target) break;
      if (await inRow.count()) { await inRow.first().click(); break; }
      if (await section.count()) { await section.first().click(); break; }
    }
    if (name === "Job search") await page.locator(".jobs-tools").getByRole("button", { name }).click();
    await page.waitForTimeout(700);
    if (name === "Job" || name === "Job posting" || name === "Job resume" || name === "Job checks") { await page.locator(".grouped-list .list-open").first().click(); await page.waitForTimeout(500); if (await page.locator(".job-page").count() === 0) await page.getByRole("button", { name: "Open the job" }).first().click(); await page.waitForTimeout(800); }
    // A job tab by name; pages you look up sit in the job's own menu (U229), like drive-app's tab step.
    const pickDoc = async (label) => { const direct = page.getByRole("tab", { name: label, exact: true }); if (await direct.count()) { await direct.first().click(); await page.waitForTimeout(800); return; } await page.getByLabel("More for this job").click(); await page.waitForTimeout(300); await page.locator(".job-top .menu-item").filter({ hasText: new RegExp(`^${label}`) }).first().click(); await page.waitForTimeout(800); };
    if (name === "Job posting") await page.locator(".job-posting-fold > summary").click();
    if (name === "Job checks") { await pickDoc("Checks and fit"); await page.locator(".check-group > summary").first().click().catch(() => undefined); await page.waitForTimeout(300); }
    if (name === "Job resume") await pickDoc("Resume");
  };
  const toggle = page.locator(".agy-toggle");
  const panelOpen = async () => (await toggle.getAttribute("aria-pressed")) === "true";
  const togglePanel = () => toggle.click().then(() => page.waitForTimeout(500));

  for (const theme of (process.env.SHOT_THEMES ?? "light,dark").split(",")) {
    await page.evaluate((value) => { window.localStorage.setItem("sensei-theme-v2", value); }, theme);
    await page.reload();
    await page.waitForLoadState("domcontentloaded");
    for (const name of pages) for (const width of (process.env.SHOT_WIDTHS ?? "1480,1000").split(",").map(Number)) {
      const label = String(width);
      const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, "-");
      await size(width, 940);
      await open(name);
      if (name === "Settings") { await page.screenshot({ path: join(out, `${slug}-${theme}-${label}.png`) }); await page.keyboard.press("Escape"); await page.waitForTimeout(400); continue; }
      if (await panelOpen()) await togglePanel();
      await page.screenshot({ path: join(out, `${slug}-${theme}-${label}.png`), fullPage: false });
      await togglePanel();
      await page.screenshot({ path: join(out, `${slug}-${theme}-${label}-agy.png`), fullPage: false });
      const overflow = await page.evaluate(() => { const pane = document.querySelector(".viewer-panel"); return pane ? pane.scrollWidth > pane.clientWidth + 1 : false; });
      // Name what sticks out, so a side scroll can be fixed at its cause.
      const culprits = overflow ? await page.evaluate(() => {
        const pane = document.querySelector(".viewer-panel");
        const edge = pane.getBoundingClientRect().right;
        return [...pane.querySelectorAll("*")].filter((node) => node.getBoundingClientRect().right > edge + 1 && node.getBoundingClientRect().width > 0)
          .map((node) => `${node.tagName.toLowerCase()}${node.className && typeof node.className === "string" ? `.${node.className.trim().split(/\s+/).join(".")}` : ""}`).slice(0, 4);
      }) : [];
      console.log(`${name} ${theme} ${label}: ${overflow ? "SIDE SCROLL" : "no side scroll"} with the Agy panel open${culprits.length ? ` (${culprits.join(", ")})` : ""}`);
      await togglePanel();
    }
  }
} finally {
  await app.close();
  await rm(scratch, { recursive: true, force: true });
}
console.log(`Screenshots in ${out}`);
