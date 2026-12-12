import { chromium } from "playwright";
import { loginAsManager } from "./login-helper.mjs";
const baseUrl = process.env.BASE_URL || "http://127.0.0.1:5174";
function assert(condition, message) { if (!condition) throw new Error(message); }
const LOGO = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
const browser = await chromium.launch({ headless: true, channel: process.env.PLAYWRIGHT_CHANNEL || "chromium" });
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
const page = await context.newPage();
const errors = [];
page.on("pageerror", (error) => errors.push(error.message));
await page.goto(baseUrl, { waitUntil: "networkidle" });
await page.waitForTimeout(400);

// 1) شاشة الدخول نظيفة: حقول فارغة وplaceholders عامة بلا بيانات تجريبية.
const username = page.locator(".login-field input").nth(0);
const pin = page.locator(".login-field input").nth(1);
assert(await username.inputValue() === "", "username prefilled");
assert(await pin.inputValue() === "", "password prefilled");
assert(await username.getAttribute("placeholder") === "اسم المستخدم", "username placeholder missing");
assert(await pin.getAttribute("placeholder") === "كلمة المرور", "password placeholder missing");
assert((await page.locator(".login-card").innerText()).includes("حسابات تجريبية") === false, "demo accounts still shown");
assert((await page.locator(".login-card").innerText()).includes("1234") === false, "demo credentials still shown");
await loginAsManager(page);
const bodyText = await page.locator("body").innerText();
assert(bodyText.includes("المرحلة") === false, "stage label visible in UI");
assert(bodyText.includes("واجهة 2") === false, "version stage label visible");
assert(bodyText.includes("حسابات تجريبية") === false, "demo accounts still visible");

// 2) حفظ لوجو + اسم نشاط ثم إعادة التحميل: الأيقونات والمانيفست تتحدث تلقائيًا.
await page.evaluate(async (logo) => {
  const repo = await import("/src/features/settings/storeSettingsRepo.ts");
  const base = await import("/src/features/settings/storeSettings.ts");
  await repo.saveStoreSettings({ ...base.DEFAULT_STORE_SETTINGS, shopName: "كافيه النخبة", logoDataUrl: logo });
}, LOGO);
await page.reload({ waitUntil: "networkidle" });
await page.waitForFunction(() => (document.querySelector('link[rel="icon"]')?.getAttribute("href") || "").startsWith("data:image/png"), undefined, { timeout: 8000 });
const branding = await page.evaluate(async () => {
  const icon = document.querySelector('link[rel="icon"]');
  const apple = document.querySelector('link[rel="apple-touch-icon"]');
  const manifestLink = document.querySelector('link[rel="manifest"]');
  const manifest = await (await fetch(manifestLink.href)).json();
  const dims = await new Promise((resolve) => {
    const image = new Image();
    image.onload = () => resolve({ width: image.naturalWidth, height: image.naturalHeight });
    image.onerror = () => resolve({ width: 0, height: 0 });
    image.src = icon.href;
  });
  return {
    title: document.title,
    icon: icon.getAttribute("href"),
    iconType: icon.getAttribute("type"),
    apple: apple.getAttribute("href"),
    manifestHref: manifestLink.getAttribute("href"),
    manifest,
    dims
  };
});
assert(branding.title === "كافيه النخبة", "document title not synced: " + branding.title);
assert(branding.icon.startsWith("data:image/png"), "favicon not generated from logo");
assert(branding.iconType === "image/png", "favicon type not png");
assert(branding.apple === branding.icon, "apple icon not synced");
assert(branding.dims.width === 192 && branding.dims.height === 192, "favicon is not 192x192: " + JSON.stringify(branding.dims));
assert(branding.manifestHref.startsWith("blob:"), "manifest not dynamic");
assert(branding.manifest.name === "كافيه النخبة", "manifest name wrong: " + branding.manifest.name);
const sizes = branding.manifest.icons.map((item) => item.sizes).join(",");
assert(sizes.includes("192x192") && sizes.includes("512x512"), "manifest icon sizes missing: " + sizes);
assert(branding.manifest.icons.every((item) => item.src.startsWith("data:image/png")), "manifest icons not logo-based");
const large = branding.manifest.icons.find((item) => item.sizes === "512x512");
const largeDims = await page.evaluate(async (src) => new Promise((resolve) => {
  const image = new Image();
  image.onload = () => resolve({ width: image.naturalWidth, height: image.naturalHeight });
  image.onerror = () => resolve({ width: 0, height: 0 });
  image.src = src;
}), large.src);
assert(largeDims.width === 512 && largeDims.height === 512, "manifest 512 icon wrong size: " + JSON.stringify(largeDims));

// 3) حذف اللوجو: رجوع تلقائي للأيقونة الافتراضية والمانيفست الأصلي.
await page.evaluate(async () => {
  const repo = await import("/src/features/settings/storeSettingsRepo.ts");
  const base = await import("/src/features/settings/storeSettings.ts");
  await repo.saveStoreSettings({ ...base.DEFAULT_STORE_SETTINGS, shopName: "كافيه النخبة", logoDataUrl: "" });
});
await page.reload({ waitUntil: "networkidle" });
await page.waitForFunction(() => !(document.querySelector('link[rel="icon"]')?.getAttribute("href") || "").startsWith("data:"), undefined, { timeout: 8000 });
const reset = await page.evaluate(() => ({
  icon: document.querySelector('link[rel="icon"]').getAttribute("href"),
  apple: document.querySelector('link[rel="apple-touch-icon"]').getAttribute("href"),
  manifest: document.querySelector('link[rel="manifest"]').getAttribute("href"),
  iconType: document.querySelector('link[rel="icon"]').getAttribute("type")
}));
assert(reset.icon.endsWith("/icons/icon.svg"), "default favicon not restored: " + reset.icon);
assert(reset.apple.endsWith("/icons/icon-192.png"), "default apple icon not restored: " + reset.apple);
assert(!reset.manifest.startsWith("blob:"), "default manifest not restored: " + reset.manifest);
assert(reset.iconType === null, "favicon type not cleared on reset");
assert(errors.length === 0, "page errors: " + JSON.stringify(errors));
await browser.close();
console.log(JSON.stringify({ loginClean: true, adminLoginWorks: true, stageTextGone: true, faviconFromLogo192: true, appleIconFromLogo: true, manifestNameAndIcons: true, manifest512: true, resetToDefault: true, noPageErrors: true }, null, 2));
