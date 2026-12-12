import { chromium } from "playwright";
import { writeFile, unlink } from "node:fs/promises";
import { loginAsManager } from "./login-helper.mjs";

const baseUrl = process.env.BASE_URL || "http://127.0.0.1:5174";
const passphrase = "cafe-secret-123";
const backupPath = "e2e/tmp-local-backup.json.enc";
const corruptPath = "e2e/tmp-local-corrupt.json.enc";
const incompatiblePath = "e2e/tmp-local-incompatible.json.enc";
const browser = await chromium.launch({ headless: true, channel: process.env.PLAYWRIGHT_CHANNEL || "chrome" });
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, acceptDownloads: true });
const page = await context.newPage();
const errors = [];
const consoleErrors = [];
page.on("pageerror", (error) => errors.push(error.message));
page.on("console", (message) => { if (message.type() === "error") consoleErrors.push(message.text()); });

function assert(condition, message) { if (!condition) throw new Error(message); }
async function gotoRoute(label) { await page.getByRole("button", { name: label, exact: true }).click(); await page.waitForTimeout(350); }
async function makeSale() {
  await gotoRoute("البيع");
  await page.locator(".product-button").first().click();
  await page.locator(".checkout-button").click();
  await page.locator(".receipt-modal").waitFor();
  await page.locator(".receipt-actions .secondary-button").click();
  await page.locator(".receipt-modal").waitFor({ state: "hidden" });
}
async function invoiceCount() {
  return page.evaluate(() => new Promise((resolve, reject) => {
    const req = indexedDB.open("drinks-coffee-pos");
    req.onerror = () => reject(req.error);
    req.onsuccess = () => {
      const db = req.result;
      const all = db.transaction("invoices", "readonly").objectStore("invoices").getAll();
      all.onerror = () => { db.close(); reject(all.error); };
      all.onsuccess = () => { const count = all.result.length; db.close(); resolve(count); };
    };
  }));
}
async function openRestore() {
  await gotoRoute("إعدادات الكافيه");
  await page.locator(".local-file-backup-card").waitFor();
  await page.getByRole("button", { name: "استعادة نسخة", exact: true }).click();
  const dialog = page.locator(".restore-dialog");
  await dialog.waitFor();
  return dialog;
}

await page.goto(baseUrl, { waitUntil: "networkidle" });
await page.waitForTimeout(700);
await loginAsManager(page);
await makeSale();
assert((await invoiceCount()) === 1, "initial sale not saved");

// A single evaluate avoids Vite's first-time module optimization navigating the page.
const generated = await page.evaluate(async (key) => {
  const { createSnapshot } = await import("/src/features/backup/snapshot.ts");
  const { encryptSnapshot } = await import("/src/features/backup/crypto.ts");
  const snapshot = await createSnapshot();
  const encryptedText = (await encryptSnapshot(snapshot, key)).text;
  const incompatibleText = (await encryptSnapshot({ ...snapshot, schemaVersion: snapshot.schemaVersion + 1 }, key)).text;
  return { encryptedText, incompatibleText };
}, passphrase);
await writeFile(backupPath, generated.encryptedText, "utf8");
await writeFile(corruptPath, "definitely not a valid backup", "utf8");
await writeFile(incompatiblePath, generated.incompatibleText, "utf8");

await makeSale();
assert((await invoiceCount()) === 2, "second sale not saved");

// Encrypted file: no key field until the first check proves a key is needed.
let dialog = await openRestore();
assert((await dialog.locator('input[type="password"]').count()) === 0, "key requested before inspecting encrypted file");
await dialog.locator('input[type="file"]').setInputFiles(backupPath);
assert((await dialog.locator('input[type="password"]').count()) === 0, "key requested before check");
await dialog.getByRole("button", { name: "فحص الملف" }).click();
await dialog.locator('input[type="password"]').waitFor();
assert((await dialog.locator(".form-error").innerText()).includes("مشفر"), "encrypted hint missing");
await dialog.locator('input[type="password"]').fill("wrong-secret-999");
await dialog.getByRole("button", { name: "فحص الملف وفك التشفير" }).click();
await dialog.locator(".form-error").waitFor();
assert((await dialog.locator(".form-error").innerText()).includes("مفتاح الاستعادة غير صحيح"), "wrong key not rejected");
await dialog.locator(".restore-close").click();
assert((await invoiceCount()) === 2, "data changed after wrong key");

// Corrupt file is rejected without a key.
dialog = await openRestore();
await dialog.locator('input[type="file"]').setInputFiles(corruptPath);
await dialog.getByRole("button", { name: "فحص الملف" }).click();
await dialog.locator(".form-error").waitFor();
const corruptMessage = await dialog.locator(".form-error").innerText();
assert(corruptMessage.includes("تالف") || corruptMessage.includes("صالح"), "corrupt file not rejected");
assert((await dialog.locator(".restore-preview").count()) === 0, "corrupt file preview shown");
await dialog.locator(".restore-close").click();
assert((await invoiceCount()) === 2, "data changed after corrupt file");

// Incompatible encrypted snapshot is rejected after decryption.
dialog = await openRestore();
await dialog.locator('input[type="file"]').setInputFiles(incompatiblePath);
await dialog.getByRole("button", { name: "فحص الملف" }).click();
await dialog.locator('input[type="password"]').waitFor();
await dialog.locator('input[type="password"]').fill(passphrase);
await dialog.getByRole("button", { name: "فحص الملف وفك التشفير" }).click();
await dialog.locator(".form-error").waitFor();
assert((await dialog.locator(".form-error").innerText()).includes("أحدث"), "incompatible snapshot not rejected");
assert((await dialog.locator(".restore-preview").count()) === 0, "incompatible preview shown");
await dialog.locator(".restore-close").click();
assert((await invoiceCount()) === 2, "data changed after incompatible file");

// Correct key restores the single-invoice snapshot with a safety copy.
dialog = await openRestore();
await dialog.locator('input[type="file"]').setInputFiles(backupPath);
await dialog.getByRole("button", { name: "فحص الملف" }).click();
await dialog.locator('input[type="password"]').waitFor();
await dialog.locator('input[type="password"]').fill(passphrase);
await dialog.getByRole("button", { name: "فحص الملف وفك التشفير" }).click();
await dialog.locator(".restore-preview").waitFor();
const previewText = await dialog.locator(".restore-preview").innerText();
assert(previewText.includes("مشفرة"), "encrypted type not shown");
assert(previewText.includes("1"), "invoice count missing from preview");
const safetyPromise = page.waitForEvent("download", { timeout: 10000 }).catch(() => null);
await dialog.getByRole("button", { name: "استعادة واستبدال البيانات" }).click();
const safety = await safetyPromise;
assert(Boolean(safety), "no safety copy downloaded");
await page.locator(".login-card").waitFor({ timeout: 20000 });
await loginAsManager(page);
assert((await invoiceCount()) === 1, "encrypted restore did not replace data");

await browser.close();
await unlink(backupPath).catch(() => undefined);
await unlink(corruptPath).catch(() => undefined);
await unlink(incompatiblePath).catch(() => undefined);
assert(errors.length === 0, "page errors: " + JSON.stringify(errors));
assert(consoleErrors.length === 0, "console errors: " + JSON.stringify(consoleErrors));
console.log(JSON.stringify({
  encryptedRestoreStillWorks: true,
  keyRequestedOnlyAfterEncryptedCheck: true,
  wrongKeyRejected: true,
  corruptRejected: true,
  incompatibleRejected: true,
  dataUnchangedOnFailure: true,
  correctKeyRestore: true,
  safetyCopy: Boolean(safety)
}, null, 2));
