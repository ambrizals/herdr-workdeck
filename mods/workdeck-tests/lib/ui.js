// For Playwright tests of a project (ui cases): reads what run.mjs gives (the TEST_* variables), records the checks of the case,
// and keeps evidence (a screenshot, the page address, failed API requests, console errors) when the case fails.
// Copied to tests/lib/ui.js of a project by `node tests.mjs init`. Use it like this in tests/ui/<feature>.spec.js:
//   import { test } from "@playwright/test";
//   import { setupCase, DATA, UI, expectEqual, expectVisible, saveSignIn } from "../lib/ui.js";
//   setupCase(test);
//   test("LOG-001 signs in on the page", async ({ page }) => { ... });
import fs from "node:fs";
import path from "node:path";

export const DATA = JSON.parse(process.env.TEST_DATA || "{}");
export const UI = process.env.TEST_UI || "";
export const API = process.env.TEST_API || "";
const EVIDENCE = process.env.TEST_EVIDENCE_DIR || "";
const STORAGE_IN = process.env.TEST_STORAGE_STATE || undefined;
const STORAGE_OUT = process.env.TEST_STORAGE_STATE_OUT || "";

let checks = [];
let log = { consoleErrors: [], failedRequests: [] };

const isApi = (url) => Boolean(API) && url.startsWith(API.replace(/\/$/, "") + "/");

/** Records one check and throws when it differs; the record is kept even when the case then fails. */
export function expectEqual(name, expected, actual) {
  const ok = JSON.stringify(expected) === JSON.stringify(actual);
  checks.push({ name, expected, actual, ok });
  if (!ok) throw new Error(`${name}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
}

/** Records that a locator is visible within the timeout (default 5 s); otherwise the check fails with its name. */
export async function expectVisible(locator, name, timeout = 5000) {
  try {
    await locator.first().waitFor({ state: "visible", timeout });
  } catch {
    checks.push({ name, expected: "visible", actual: "not visible", ok: false });
    throw new Error(`${name}: expected visible, got not visible`);
  }
  checks.push({ name, expected: "visible", actual: "visible", ok: true });
}

/** Saves the signed-in state of the page's browser to TEST_STORAGE_STATE_OUT (only when run.mjs asked for it). */
export async function saveSignIn(context) {
  if (!STORAGE_OUT) return;
  await context.storageState({ path: STORAGE_OUT });
}

/** Adds the hooks every ui case needs: a storage state (saved or fresh), the recording of page errors, and the evidence. */
export function setupCase(test) {
  test.use({ storageState: STORAGE_IN });
  test.beforeEach(async ({ page }) => {
    checks = [];
    log = { consoleErrors: [], failedRequests: [] };
    page.on("console", (m) => { if (m.type() === "error") log.consoleErrors.push(m.text()); });
    page.on("pageerror", (e) => log.consoleErrors.push(String(e.message)));
    page.on("requestfailed", (r) => { if (isApi(r.url())) log.failedRequests.push({ method: r.method(), url: r.url(), error: r.failure()?.errorText ?? "failed" }); });
    page.on("response", (r) => { if (isApi(r.url()) && r.status() >= 400) log.failedRequests.push({ method: r.request().method(), url: r.url(), status: r.status() }); });
  });
  test.afterEach(async ({ page }, testInfo) => {
    if (!EVIDENCE) return;
    fs.mkdirSync(EVIDENCE, { recursive: true });
    const failed = testInfo.status !== testInfo.expectedStatus;
    fs.writeFileSync(path.join(EVIDENCE, "checks.json"), JSON.stringify(checks));
    if (!failed) return;
    await page.screenshot({ path: path.join(EVIDENCE, "screenshot.png"), fullPage: true, timeout: 5000 }).catch(() => {});
    fs.writeFileSync(path.join(EVIDENCE, "evidence.json"), JSON.stringify({
      page: page.url(), failed_requests: log.failedRequests, console_errors: log.consoleErrors,
    }));
  });
}
