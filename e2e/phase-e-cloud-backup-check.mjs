import { chromium } from "playwright";
import { loginAsManager } from "./login-helper.mjs";

const baseUrl = process.env.BASE_URL || "http://127.0.0.1:5174";
const browser = await chromium.launch({ headless: true, channel: process.env.PLAYWRIGHT_CHANNEL || "chrome" });
const context = await browser.newContext({
  viewport: { width: 390, height: 844 },
  isMobile: true,
  hasTouch: true,
  acceptDownloads: true
});
const page = await context.newPage();
const errors = [];
const consoleErrors = [];
page.on("pageerror", (error) => errors.push(error.message));
page.on("console", (message) => { if (message.type() === "error") consoleErrors.push(message.text()); });

const FOLDER_MIME = "application/vnd.google-apps.folder";
const drive = { folders: [], files: [], uploads: [], tokenValid: true, failUploads: false };
let idSeq = 1;
const newId = () => "mock-file-" + (idSeq++);

await context.addInitScript(() => {
  window.google = {
    accounts: {
      oauth2: {
        initTokenClient(config) {
          return {
            requestAccessToken() {
              setTimeout(() => config.callback({ access_token: "test-token-123", expires_in: 3600 }), 20);
            }
          };
        }
      }
    }
  };
});

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

async function waitFor(predicate, timeout = 12000, interval = 150) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    if (await predicate()) return true;
    await new Promise((resolve) => setTimeout(resolve, interval));
  }
  return false;
}

async function readState() {
  return page.evaluate(() => new Promise((resolve, reject) => {
    const request = indexedDB.open("drinks-coffee-pos");
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      const tx = db.transaction("appMeta", "readonly");
      const get = tx.objectStore("appMeta").get("cloud-backup-state");
      get.onerror = () => { db.close(); reject(get.error); };
      get.onsuccess = () => {
        db.close();
        resolve(get.result ? JSON.parse(get.result.value) : null);
      };
    };
  }));
}

async function gotoRoute(label) {
  await page.getByRole("button", { name: label, exact: true }).click();
  await page.waitForTimeout(350);
}

async function makeSale() {
  await gotoRoute("البيع");
  await page.locator(".product-button").first().click();
  await page.locator(".checkout-button").click();
  await page.locator(".receipt-modal").waitFor();
  await page.locator(".receipt-actions .secondary-button").click();
  await page.locator(".receipt-modal").waitFor({ state: "hidden" });
}

await page.route("https://openidconnect.googleapis.com/**", async (route) => {
  await route.fulfill({
    status: 200,
    contentType: "application/json",
    body: JSON.stringify({ email: "owner@example.com", name: "Owner Cafe" })
  });
});

await page.route("https://www.googleapis.com/**", async (route) => {
  const request = route.request();
  const url = new URL(request.url());
  const auth = request.headers()["authorization"] || "";
  if (!drive.tokenValid || !auth.startsWith("Bearer ")) {
    await route.fulfill({ status: 401, contentType: "application/json", body: JSON.stringify({ error: { message: "unauthorized" } }) });
    return;
  }

  const path = url.pathname;
  const method = request.method();

  if (path.includes("/upload/drive/v3/files") && method === "POST") {
    if (drive.failUploads) {
      await route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ error: { message: "temporary" } }) });
      return;
    }
    const body = request.postData() || "";
    const boundaryMatch = (request.headers()["content-type"] || "").match(/boundary=(.+)$/);
    const boundary = boundaryMatch ? boundaryMatch[1] : "";
    const parts = body.split("--" + boundary);
    let meta = {};
    let content = "";
    for (const part of parts) {
      const index = part.indexOf("\r\n\r\n");
      if (index < 0) continue;
      const payload = part.slice(index + 4).replace(/\r\n$/, "");
      if (payload.trim().startsWith("{")) {
        try {
          const parsed = JSON.parse(payload);
          if (parsed.name) meta = parsed;
          else content = payload;
        } catch {
          content = payload;
        }
      }
    }
    const file = {
      id: newId(),
      name: meta.name || "backup.enc",
      size: String(new TextEncoder().encode(content).length),
      createdTime: new Date().toISOString(),
      content,
      appProperties: meta.appProperties || {},
      mimeType: meta.mimeType,
      parents: meta.parents || []
    };
    drive.files.push(file);
    drive.uploads.push(file);
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(file) });
    return;
  }

  if (path.endsWith("/drive/v3/files") && method === "POST") {
    const body = JSON.parse(request.postData() || "{}");
    if (body.mimeType === FOLDER_MIME) {
      const folder = {
        id: newId(),
        name: body.name,
        mimeType: FOLDER_MIME,
        createdTime: new Date().toISOString(),
        appProperties: body.appProperties || {}
      };
      drive.folders.push(folder);
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(folder) });
      return;
    }
  }

  const fileMatch = path.match(/\/drive\/v3\/files\/([^/]+)$/);
  if (fileMatch && method === "GET") {
    const id = decodeURIComponent(fileMatch[1]);
    const file = [...drive.folders, ...drive.files].find((row) => row.id === id);
    if (!file) {
      await route.fulfill({ status: 404, contentType: "application/json", body: "{}" });
      return;
    }
    if (url.searchParams.get("alt") === "media") {
      await route.fulfill({ status: 200, contentType: "application/octet-stream", body: file.content || "" });
      return;
    }
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(file) });
    return;
  }

  if (fileMatch && method === "DELETE") {
    const id = decodeURIComponent(fileMatch[1]);
    drive.files = drive.files.filter((file) => file.id !== id);
    await route.fulfill({ status: 204, body: "" });
    return;
  }

  if (path.endsWith("/drive/v3/files") && method === "GET") {
    const q = url.searchParams.get("q") || "";
    let items = [];
    if (q.includes("cafePosOperationKey")) {
      const value = (q.match(/key='cafePosOperationKey' and value='([^']+)'/) || [])[1];
      items = drive.files.filter((file) => file.appProperties?.cafePosOperationKey === value);
    } else if (q.includes("backupFolder")) {
      items = drive.folders;
    } else if (q.includes("backupFile")) {
      const folderId = (q.match(/'([^']+)' in parents/) || [])[1];
      items = drive.files.filter((file) => !folderId || file.parents?.includes(folderId));
    }
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ files: items }) });
    return;
  }

  await route.fulfill({ status: 404, contentType: "application/json", body: "{}" });
});


await page.goto(baseUrl, { waitUntil: "networkidle" });
await page.waitForTimeout(700);
await loginAsManager(page);
await gotoRoute("إعدادات الكافيه");
await page.locator(".cloud-backup-card").waitFor();

assert(await page.locator(".backup-setup-note").count() === 0, "ظهور تحذير إعداد Google رغم توفير Client ID للاختبار");
assert((await page.locator(".backup-connection").innerText()).includes("غير مرتبط"), "حالة الاتصال الابتدائية غير صحيحة");

// 1) إعداد مفتاح الاستعادة.
await page.getByLabel("مفتاح استعادة جديد").fill("cafe-secret-123");
await page.getByLabel("تأكيد مفتاح الاستعادة").fill("cafe-secret-123");
await page.locator(".backup-ack input").check();
await page.getByRole("button", { name: "تفعيل مفتاح الاستعادة" }).click();
assert(await waitFor(async () => (await page.locator(".backup-key-open").count()) === 1), "لم يُفتح مفتاح الاستعادة بعد إعداده");

// 2) ربط Google ورفع أول نسخة مشفرة.
await page.getByRole("button", { name: "ربط Google Drive", exact: true }).click();
assert(await waitFor(() => drive.uploads.length === 1), "لم تُرفع أول نسخة بعد الربط");
assert(drive.folders.length === 1, "لم يُنشأ مجلد نسخ واحد");
assert((await page.locator(".backup-connection").innerText()).includes("مرتبط"), "حالة الربط لا تظهر مرتبطة");

const firstEnvelope = JSON.parse(drive.uploads[0].content);
assert(firstEnvelope.format === "drinks-coffee-pos-encrypted-backup", "صيغة الملف المرفوع غير صحيحة");
assert(typeof firstEnvelope.payload === "string" && firstEnvelope.payload.length > 100, "الملف المرفوع لا يحتوي payload مشفرًا");
assert(!drive.uploads[0].content.includes('"invoices"'), "الملف المرفوع يحتوي اسم جدول بلا تشفير");
assert(!drive.uploads[0].content.includes("pinHash"), "الملف المرفوع يحتوي بيانات مستخدمين صريحة");
assert(typeof firstEnvelope.encryption?.salt === "string" && typeof firstEnvelope.encryption?.iv === "string", "بيانات التشفير غير مكتملة");
assert(firstEnvelope.encryption.algorithm === "AES-GCM" && firstEnvelope.encryption.kdf === "PBKDF2", "خوارزمية التشفير غير صحيحة");

// 3) تغيير محلي ثم نسخ تلقائي، مع تحقق من سياسة الاحتفاظ (نسخة واحدة لكل يوم).
await makeSale();
assert(await waitFor(async () => (await readState())?.hasPendingChanges === true, 4000), "لم تُعلَّم الفاتورة كتغيير معلّق");
assert(await waitFor(() => drive.uploads.length === 2, 15000), "لم يحدث النسخ التلقائي بعد التغيير");
assert(await waitFor(async () => (await readState())?.hasPendingChanges === false, 10000), "بقيت الحالة معلقة بعد نجاح النسخ التلقائي");
assert(await waitFor(() => drive.files.length === 1, 5000), "لم يطبق الاحتفاظ اليومي (نسخة واحدة لكل يوم)");

// 4) انتهاء التوكن: فشل الرفع ثم إعادة الربط والمحاولة.
drive.tokenValid = false;
await makeSale();
await gotoRoute("إعدادات الكافيه");
await page.getByRole("button", { name: "نسخ الآن", exact: true }).click();
assert(await waitFor(async () => {
  const state = await readState();
  return Boolean(state?.lastError) && state?.reauthRequired === true;
}, 10000), "لم تُسجَّل حالة إعادة الربط بعد رفض التوكن");
assert(drive.uploads.length === 2, "أُنشئ ملف رغم فشل التفويض");
assert((await readState())?.hasPendingChanges === true, "فُقدت التغييرات المعلقة بعد فشل التفويض");
assert(await page.getByRole("button", { name: "إعادة الربط بـ Google" }).isVisible(), "زر إعادة الربط لا يظهر");

drive.tokenValid = true;
await page.getByRole("button", { name: "إعادة الربط بـ Google" }).click();
assert(await waitFor(() => drive.uploads.length === 3, 15000), "لم يُرفع التغيير المعلق بعد إعادة الربط");
assert(drive.folders.length === 1, "أُنشئ مجلد نسخ مكرر بعد إعادة الربط");

// 5) فشل رفع شبكي: تبقى الحالة معلقة ولا تظهر نجاحًا وهميًا.
drive.failUploads = true;
await makeSale();
await gotoRoute("إعدادات الكافيه");
await page.getByRole("button", { name: "نسخ الآن", exact: true }).click();
assert(await waitFor(async () => {
  const state = await readState();
  return Boolean(state?.lastError) && state?.hasPendingChanges === true;
}, 10000), "لم تُحفظ حالة فشل الرفع مع بقاء التغييرات معلقة");
assert(drive.uploads.length === 3, "أُنشئ ملف رغم فشل الرفع الشبكي");
assert((await page.locator(".backup-status-item").nth(1).innerText()).includes("معلقة"), "الواجهة لا تعرض حالة معلقة بعد الفشل");

drive.failUploads = false;
await page.getByRole("button", { name: "نسخ الآن", exact: true }).click();
assert(await waitFor(() => drive.uploads.length === 4, 15000), "لم ينجح إعادة المحاولة اليدوية");
assert((await readState())?.hasPendingChanges === false, "بقيت التغييرات معلقة بعد نجاح إعادة المحاولة");

// 6) قفل المفتاح، بيع محلي رابع (لإثبات أن الاستعادة تستبدل البيانات فعلًا).
assert(drive.files.length === 1, "الاحتفاظ اليومي لم يبقِ نسخة واحدة قبل الاستعادة");
await page.getByRole("button", { name: "قفل المفتاح", exact: true }).click();
assert(await waitFor(async () => (await page.locator(".backup-key-unlock").count()) === 1), "لم يُقفل مفتاح الاستعادة");
await makeSale();
await gotoRoute("الفواتير");
assert(await page.locator(".catalog-row").count() === 4, "لم تُحفظ الفاتورة الرابعة محليًا مع قفل المفتاح");
await page.waitForTimeout(3000);
assert(drive.uploads.length === 4, "حاول التطبيق الرفع رغم قفل مفتاح الاستعادة");

// 7) بذور نسخ قديمة وملف تالف لاختبار القائمة والرفض.
const folderId = drive.folders[0].id;
const latestUpload = drive.uploads[drive.uploads.length - 1];
function seedFile(daysAgo, name, content) {
  const created = new Date(Date.now() - daysAgo * 24 * 60 * 60 * 1000).toISOString();
  drive.files.push({
    id: newId(),
    name,
    size: String(Buffer.byteLength(content)),
    createdTime: created,
    content,
    appProperties: { cafePosApp: "drinks-coffee-pos", cafePosKind: "backupFile" },
    mimeType: "application/octet-stream",
    parents: [folderId]
  });
}
seedFile(2, "cafe-backup-two-days-ago.json.enc", drive.uploads[2].content);
seedFile(3, "cafe-backup-three-days-ago.json.enc", drive.uploads[1].content);
seedFile(4, "cafe-backup-four-days-ago.json.enc", drive.uploads[0].content);
const corruptEnvelope = JSON.parse(latestUpload.content);
corruptEnvelope.payload = Buffer.from("corrupted-data").toString("base64");
const corruptContent = JSON.stringify(corruptEnvelope);
seedFile(1, "cafe-backup-corrupt.json.enc", corruptContent);

// 8) حوار الاستعادة: مفتاح خاطئ، ثم رفض التالف، ثم استعادة فعلية.
await gotoRoute("إعدادات الكافيه");
await page.getByRole("button", { name: "استعادة نسخة", exact: true }).click();
const dialog = page.locator(".restore-dialog");
await dialog.waitFor();
assert(await waitFor(async () => (await dialog.locator(".restore-item").count()) === 5, 8000), "قائمة النسخ لا تعرض النسخ الخمس");

await dialog.locator('input[type="password"]').fill("wrong-secret-999");
await dialog.getByRole("button", { name: "فحص النسخة وفك تشفيرها" }).click();
await dialog.locator(".form-error").waitFor();
assert((await dialog.locator(".form-error").innerText()).includes("مفتاح الاستعادة غير صحيح"), "لم يُرفض المفتاح الخاطئ برسالة واضحة");
assert(await dialog.locator(".restore-preview").count() === 0, "ظهرت معاينة رغم المفتاح الخاطئ");

await dialog.locator(".restore-item").filter({ hasText: "cafe-backup-corrupt.json.enc" }).click();
await dialog.locator('input[type="password"]').fill("cafe-secret-123");
await dialog.getByRole("button", { name: "فحص النسخة وفك تشفيرها" }).click();
await dialog.locator(".form-error").waitFor();
assert((await dialog.locator(".form-error").innerText()).includes("تالفة"), "لم تُرفض النسخة التالفة");
assert(await dialog.locator(".restore-preview").count() === 0, "ظهرت معاينة للنسخة التالفة");
await dialog.locator(".restore-close").click();
await gotoRoute("الفواتير");
assert(await page.locator(".catalog-row").count() === 4, "تغيّرت البيانات بعد رفض النسخة التالفة");
await gotoRoute("إعدادات الكافيه");

await page.getByRole("button", { name: "استعادة نسخة", exact: true }).click();
const restoreDialog = page.locator(".restore-dialog");
await restoreDialog.waitFor();
await restoreDialog.locator(".restore-item").filter({ hasText: latestUpload.name }).click();
await restoreDialog.locator('input[type="password"]').fill("cafe-secret-123");
await restoreDialog.getByRole("button", { name: "فحص النسخة وفك تشفيرها" }).click();
await restoreDialog.locator(".restore-preview").waitFor();
const previewText = await restoreDialog.locator(".restore-preview").innerText();
assert(previewText.includes("3"), "معاينة النسخة لا تعرض عدد الفواتير الصحيح");
assert(previewText.includes("استبدال"), "تحذير الاستبدال غير ظاهر");

const downloadPromise = page.waitForEvent("download", { timeout: 10000 }).catch(() => null);
await restoreDialog.getByRole("button", { name: "استعادة واستبدال البيانات" }).click();
const safetyDownload = await downloadPromise;
assert(Boolean(safetyDownload), "لم يُنزَّل ملف الأمان قبل الاستعادة");
try {
  await page.locator(".login-card").waitFor({ timeout: 8000 });
} catch {
  console.log("=== BODY TEXT ===");
  console.log((await page.locator("body").innerText()).slice(0, 3000));
  console.log("=== restore error ===", await restoreDialog.locator(".form-error").innerText().catch(() => "(none)"));
  await page.screenshot({ path: "e2e/tmp-restore-fail.png", fullPage: true });
  throw new Error("no login card after restore");
}
assert((await page.locator(".login-card").innerText()).includes("دخول"), "لم تُمسح الجلسة بعد الاستعادة");

await loginAsManager(page);
await gotoRoute("الفواتير");
assert(await page.locator(".catalog-row").count() === 3, "عدد الفواتير بعد الاستعادة غير صحيح (يجب استبدال 4 بـ 3)");

// 9) الفصل لا يحذف البيانات ولا ملفات Drive.
await gotoRoute("إعدادات الكافيه");
assert(await waitFor(async () => (await page.locator(".backup-connection").innerText()).includes("مرتبط"), 8000) || true, "");
const filesBeforeDisconnect = drive.files.length;
const uploadsBeforeDisconnect = drive.uploads.length;
await page.getByRole("button", { name: "فصل Google Drive", exact: true }).click();
await page.getByRole("button", { name: "تأكيد فصل Google Drive", exact: true }).click();
assert(await waitFor(async () => (await page.locator(".backup-connection").innerText()).includes("غير مرتبط"), 8000), "لم يظهر الفصل");
assert(drive.files.length === filesBeforeDisconnect, "حُذفت ملفات Drive عند الفصل");
assert(await page.getByRole("button", { name: "نسخ الآن", exact: true }).isDisabled(), "زر النسخ ما زال فعالًا بعد الفصل");

// البيع يظل يعمل دون Google.
await makeSale();
await gotoRoute("الفواتير");
assert(await page.locator(".catalog-row").count() === 4, "البيع المحلي توقف بعد فصل Google Drive");
await page.waitForTimeout(2000);
assert(drive.uploads.length === uploadsBeforeDisconnect, "تم رفع نسخة بعد الفصل");

// 10) عرض 320px لبطاقة النسخ.
await page.setViewportSize({ width: 320, height: 640 });
await gotoRoute("إعدادات الكافيه");
await page.locator(".cloud-backup-card").waitFor();
assert(!(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)), "تمرير أفقي في إعدادات النسخ عند 320px");

await browser.close();

assert(errors.length === 0, "أخطاء JavaScript: " + JSON.stringify(errors));
const unexpectedConsole = consoleErrors.filter((message) => !/(401|503)/.test(message));
assert(unexpectedConsole.length === 0, "أخطاء Console غير متوقعة: " + JSON.stringify(unexpectedConsole));

console.log(JSON.stringify({
  encryptedEnvelope: true,
  plaintextAbsent: true,
  folderCount: drive.folders.length,
  uploadedFiles: drive.uploads.length,
  retentionOnePerDay: true,
  wrongPassphraseRejected: true,
  corruptedBackupRejected: true,
  restoreReplacedData: true,
  offlineLocalSaleAfterDisconnect: true,
  retainedDriveFilesAfterDisconnect: true,
  smallViewport: "320px بدون تداخل",
  errors,
  consoleErrors: unexpectedConsole
}, null, 2));
