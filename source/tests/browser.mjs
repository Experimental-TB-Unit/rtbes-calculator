// Optional UI acceptance test. Set RTBES_PLAYWRIGHT_MODULE / RTBES_CHROMIUM_MODULE
// only when using a preinstalled test runtime. Otherwise install Playwright and
// its browser, then: node tests/browser.mjs /absolute/path/to/RTBES.html
import { createRequire } from "node:module";
import { mkdir, readFile, copyFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";
const require = createRequire(import.meta.url);
const { chromium } = require(
  process.env.RTBES_PLAYWRIGHT_MODULE || "playwright",
);
const options = { headless: true };
if (process.env.RTBES_CHROMIUM_EXECUTABLE)
  options.executablePath = process.env.RTBES_CHROMIUM_EXECUTABLE;
if (process.env.RTBES_CHROMIUM_MODULE) {
  const c = require(process.env.RTBES_CHROMIUM_MODULE);
  options.executablePath =
    process.env.RTBES_CHROMIUM_EXECUTABLE || (await c.executablePath());
  options.args = c.args.filter(
    (a) =>
      ![
        "--disable-web-security",
        "--allow-running-insecure-content",
        "--disable-site-isolation-trials",
      ].includes(a),
  );
}
const browser = await chromium.launch(options);
const folder = resolve("qa/browser");
await mkdir(folder, { recursive: true });
const source = resolve(process.argv[2] || "dist-offline/RTBES.html");
const spaced = resolve(folder, "Extracted release with spaces");
await mkdir(spaced, { recursive: true });
await copyFile(source, resolve(spaced, "RTBES.html"));
const context = await browser.newContext({
  acceptDownloads: true,
  offline: true,
  viewport: { width: 1440, height: 1000 },
});
const page = await context.newPage();
const errors = [],
  requests = [];
page.on("pageerror", (e) => errors.push(e.message));
page.on("request", (r) => {
  if (/^https?:/.test(r.url())) requests.push(r.url());
});
page.on("dialog", (d) => d.accept());
try {
  await page.goto(pathToFileURL(resolve(spaced, "RTBES.html")).href);
  await page.getByRole("heading", { name: "RTBES Calculator" }).waitFor();
  assert.equal(
    await page.getByRole("button", { name: "+ Add follow-up" }).isDisabled(),
    true,
  );
  assert.match(await page.locator("footer").innerText(), /Incomplete/);
  await page
    .getByRole("button", {
      name: /No other activity findings/,
    })
    .click();
  await page.getByRole("button", { name: /No other chronic findings/ }).click();
  await page.getByText("Cavities", { exact: true }).click();
  await page
    .getByRole("button", { name: "Cavities Right upper lung zone", exact: true })
    .focus();
  await page.keyboard.press("Enter");
  await page
    .getByRole("button", { name: "Cavities Left upper lung zone", exact: true })
    .click();
  await page.getByLabel("Adequate technical quality").check();
  await page.getByLabel("CXR obtained standing").check();
  await page
    .getByLabel("I have completed the professional assessment", {
      exact: false,
    })
    .check();
  await page.getByTestId("activity-score").filter({ hasText: "4" }).waitFor();
  assert.equal((await page.locator("footer").innerText()).includes("Total"), false);
  await page.evaluate(()=>window.scrollTo(0,0));
  await page.screenshot({
    path: resolve(folder, "baseline.png"),
    fullPage: true,
  });
  await page
    .getByRole("button", { name: "Save case on this device", exact: true })
    .click();
  assert.equal(
    await page.getByRole("button", { name: "+ Add follow-up" }).isEnabled(),
    true,
  );
  for (const [interval, activity] of [
    [10, 2],
    [20, 1],
  ]) {
    await page.getByRole("button", { name: "+ Add follow-up" }).click();
    await page.getByLabel("Time since previous CXR", { exact: true }).fill(String(interval));
    await page.getByLabel("Time unit since previous CXR").selectOption("weeks");
    await page
      .getByRole("button", {
        name: "Copy preceding findings as unchanged — then review",
      })
      .click();
    await page
      .getByLabel("Cavities Right upper lung zone status", { exact: true })
      .selectOption("improved");
    await page
      .getByLabel("Cavities Left upper lung zone status", { exact: true })
      .selectOption("improved");
    await page.getByLabel("Adequate technical quality").check();
    await page.getByLabel("CXR obtained standing").check();
    await page
      .getByLabel("I have completed the professional assessment", {
        exact: false,
      })
      .check();
    await page.getByTestId("activity-score").filter({ hasText: String(activity) }).waitFor();
  }
  await page
    .getByRole("button", { name: "Save case on this device", exact: true })
    .click();
  await page.screenshot({
    path: resolve(folder, "follow-up.png"),
    fullPage: true,
  });
  const jsonEvent = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download full JSON backup" }).click();
  const json = await jsonEvent;
  await json.saveAs(resolve(folder, "roundtrip.json"));
  const backup = JSON.parse(
    await readFile(resolve(folder, "roundtrip.json"), "utf8"),
  );
  assert.equal(backup.records.length, 1);
  assert.equal(backup.records[0].visits.length, 3);
  assert.equal(
    backup.records[0].history.at(-1).results[2].score.activityScore,
    1,
  );
  const xlsxEvent = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export current case to Excel", exact: true }).click();
  const xlsx = await xlsxEvent;
  await xlsx.saveAs(resolve(folder, "roundtrip.xlsx"));
  await page
    .getByLabel("Import JSON or Excel")
    .setInputFiles(resolve(folder, "roundtrip.xlsx"));
  await page
    .getByRole("heading", { name: "Import preview — 1 records" })
    .waitFor();
  assert.equal(
    await page.getByLabel("Replace existing saved case").isChecked(),
    false,
  );
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await page
    .getByLabel("Import JSON or Excel")
    .setInputFiles(resolve(folder, "roundtrip.json"));
  await page
    .getByRole("heading", { name: "Import preview — 1 records" })
    .waitFor();
  await page.getByRole("button", { name: "Apply import" }).click();
  await page
    .getByLabel("Import JSON or Excel")
    .setInputFiles({
      name: "invalid.json",
      mimeType: "application/json",
      buffer: Buffer.from("{}"),
    });
  await page
    .getByRole("status")
    .filter({ hasText: "Not an RTBES backup" })
    .waitFor();
  assert.equal(
    await page.getByRole("heading", { name: /Import preview/ }).count(),
    0,
  );
  await page
    .getByRole("button", { name: "Reload cases from this device" })
    .click();
  await page.getByRole("button", { name: "+ Add follow-up" }).click();
  assert.equal(
    await page.getByRole("button", { name: "+ Add follow-up" }).isDisabled(),
    true,
  );
  await page.getByText("Complete the latest CXR and obtain a valid score").waitFor();
  await page
    .getByRole("button", { name: "Initial assessment ✓", exact: true })
    .click();
  await page
    .getByLabel("Cavities Right upper lung zone status", { exact: true })
    .selectOption("absent");
  await page
    .getByRole("button", { name: "Follow-up 1 ·", exact: true })
    .waitFor();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({
    path: resolve(folder, "mobile.png"),
    fullPage: true,
  });
  assert.equal(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
    true,
  );
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page
    .getByRole("button", { name: "Start new case", exact: true })
    .click();
  await page
    .getByRole("button", {
      name: /No other activity findings/,
    })
    .click();
  await page.getByRole("button", { name: /No other chronic findings/ }).click();
  await page.getByLabel("Adequate technical quality").check();
  await page.getByLabel("CXR obtained standing").check();
  await page
    .getByLabel("I have completed the professional assessment", {
      exact: false,
    })
    .check();
  await page.getByTestId("activity-score").filter({ hasText: "0" }).waitFor();
  await page.getByRole("button", { name: "+ Add follow-up" }).click();
  await page.getByLabel("Time since previous CXR", { exact: true }).fill("10");
  await page.getByLabel("Time unit since previous CXR").selectOption("weeks");
  await page
    .getByRole("button", {
      name: /No other activity findings/,
    })
    .click();
  await page.getByRole("button", { name: /No other chronic findings/ }).click();
  await page
    .getByLabel("Miliary TB Both lungs — global status", { exact: true })
    .selectOption("new");
  await page.getByLabel("Adequate technical quality").check();
  await page.getByLabel("CXR obtained standing").check();
  await page
    .getByLabel("I have completed the professional assessment", {
      exact: false,
    })
    .check();
  await page.getByTestId("activity-score").filter({ hasText: "16" }).waitFor();
  assert.deepEqual(errors, []);
  assert.deepEqual(requests, []);
  const moved=resolve(folder,'Moved application');await mkdir(moved,{recursive:true});await copyFile(source,resolve(moved,'RTBES.html'));
  const fresh=await browser.newContext({offline:true,viewport:{width:1440,height:1000}});const restored=await fresh.newPage();restored.on('pageerror',e=>errors.push(e.message));restored.on('request',r=>{if(/^https?:/.test(r.url()))requests.push(r.url());});
  await restored.goto(pathToFileURL(resolve(moved,'RTBES.html')).href);
  await restored.getByLabel('Import JSON or Excel').setInputFiles(resolve(folder,'roundtrip.json'));
  await restored.getByRole('heading',{name:'Import preview — 1 records'}).waitFor();await restored.getByRole('button',{name:'Apply import'}).click();
  await restored.getByRole('button',{name:backup.records[0].id,exact:true}).click();
  await restored.getByRole('button',{name:'Follow-up 2 ✓',exact:true}).click();
  await restored.getByTestId('activity-score').filter({hasText:'1'}).waitFor();
  // Both contexts are closed by browser.close() below.
  assert.deepEqual(errors, []);assert.deepEqual(requests, []);
  console.log(
    JSON.stringify(
      {
        browser: await browser.version(),
        platform: process.platform,
        transport: "file://",
        network: "offline",
        folderWithSpaces: true,
        checks: [
          "blank not zero",
          "keyboard quadrants",
          "baseline4",
          "FU2",
          "FU1",
          "JSON history",
          "Excel import/export",
          "duplicate skipped",
          "invalid import",
          "browser persistence",
          "5 follow-ups",
          "review invalidation",
          "mobile width",
          "new miliary = 16",
          "JSON restoration in fresh profile after moving HTML",
        ],
        pageErrors: errors,
        httpRequests: requests,
      },
      null,
      2,
    ),
  );
} finally {
  await browser.close();
}
