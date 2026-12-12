import { chromium } from "playwright";

const baseUrl = process.env.BASE_URL || "http://127.0.0.1:5174";
const browser = await chromium.launch({ headless: true, channel: process.env.PLAYWRIGHT_CHANNEL || "chrome" });
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

// محاكاة سياق غير آمن (HTTP على الشبكة المحلية): Web Crypto غير متاح.
await context.addInitScript(() => {
  Object.defineProperty(Crypto.prototype, "subtle", { configurable: true, get: () => undefined });
  Object.defineProperty(Crypto.prototype, "randomUUID", { configurable: true, get: () => undefined });
});

const page = await context.newPage();
const errors = [];
const consoleErrors = [];
page.on("pageerror", (error) => errors.push(error.message));
page.on("console", (message) => { if (message.type() === "error") consoleErrors.push(message.text()); });

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

await page.goto(baseUrl, { waitUntil: "networkidle" });
await page.locator(".login-card").waitFor({ state: "visible" });

const capabilities = await page.evaluate(() => ({
  subtle: typeof crypto.subtle,
  randomUUID: typeof crypto.randomUUID,
  getRandomValues: typeof crypto.getRandomValues
}));
assert(capabilities.subtle === "undefined", "لم تُحاكَ بيئة Web Crypto غير المتاحة");
assert(capabilities.randomUUID === "undefined", "لم تُحاكَ بيئة randomUUID غير المتاحة");

// الدخول يشتغل برمز مشتق بدون Web Crypto.
await page.locator(".login-field input").nth(0).fill("manager");
await page.locator(".login-field input").nth(1).fill("1234");
await page.getByRole("button", { name: "دخول", exact: true }).click();
await page.locator(".app-body").waitFor({ state: "visible" });

// إنشاء معرفات بديلة يعمل في المنتجات والفواتير.
await page.getByRole("button", { name: "المنتجات", exact: true }).click();
await page.getByRole("button", { name: "منتج جديد", exact: true }).click();
await page.locator(".catalog-form input").nth(0).fill("منتج بلا Web Crypto");
await page.locator(".catalog-form input").nth(1).fill("اختبار");
await page.locator(".catalog-form input").nth(2).fill("3.00");
await page.locator(".catalog-form button[type=submit]").click();
await page.locator(".form-success").waitFor();
assert(await page.locator(".catalog-row").filter({ hasText: "منتج بلا Web Crypto" }).count() === 1, "لم يُضف المنتج بدون randomUUID");

await page.getByRole("button", { name: "البيع", exact: true }).click();
await page.locator(".search-field input").fill("منتج بلا Web Crypto");
await page.waitForTimeout(250);
await page.locator(".product-button").first().click();
await page.locator(".checkout-button").click();
await page.locator(".receipt-modal").waitFor();
assert((await page.locator(".receipt-total strong").innerText()).includes("3.00"), "فشل حفظ الفاتورة بدون randomUUID");
await page.locator(".receipt-actions .secondary-button").click();

// الجلسة تصمد بعد التحديث.
await page.reload({ waitUntil: "networkidle" });
await page.locator(".app-body").waitFor({ state: "visible" });

await browser.close();
assert(errors.length === 0, "أخطاء JavaScript: " + JSON.stringify(errors));
assert(consoleErrors.length === 0, "أخطاء Console: " + JSON.stringify(consoleErrors));

console.log(JSON.stringify({
  simulated: capabilities,
  loginWithoutSubtle: true,
  idsWithoutRandomUUID: true,
  checkoutWithoutRandomUUID: true,
  sessionRestore: true,
  errors,
  consoleErrors
}, null, 2));
