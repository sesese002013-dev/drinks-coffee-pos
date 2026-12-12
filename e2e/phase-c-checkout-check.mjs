import { chromium } from "playwright";
import { loginAsManager } from "./login-helper.mjs";

const baseUrl = process.env.BASE_URL || "http://127.0.0.1:5174";
const browser = await chromium.launch({ headless: true, channel: process.env.PLAYWRIGHT_CHANNEL || "chrome" });
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
const page = await context.newPage();
const errors = [];
const consoleErrors = [];
page.on("pageerror", (error) => errors.push(error.message));
page.on("console", (message) => { if (message.type() === "error") consoleErrors.push(message.text()); });

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

async function gotoRoute(label) {
  await page.getByRole("button", { name: label, exact: true }).click();
  await page.waitForTimeout(350);
}

async function stockOf(name) {
  return page.evaluate((itemName) => {
    const row = Array.from(document.querySelectorAll(".catalog-row"))
      .find((element) => element.querySelector("strong")?.textContent.trim() === itemName);
    return row?.querySelector(".stock-badge")?.textContent.trim() ?? "";
  }, name);
}

await page.goto(baseUrl, { waitUntil: "networkidle" });
await page.waitForTimeout(800);
await loginAsManager(page);

// 1) سلة بيع: مشروب ×2 + بن بالوزن 250 جرام.
const plainCoffee = page.locator(".product-button").filter({ hasText: "قهوة سادة" }).first();
await plainCoffee.click();
await plainCoffee.click();
assert(await page.locator(".cart-line").count() === 1, "لم تُجمع كمية المشروب في سطر واحد");
assert((await page.locator(".cart-total strong").innerText()).includes("10.00"), "إجمالي المشروب غير صحيح");

await page.getByRole("tab", { name: "بن بالوزن" }).click();
await page.waitForTimeout(200);
await page.locator(".product-button").filter({ hasText: "بن إثيوبيا" }).first().click();
await page.locator(".weight-panel input").fill("250");
await page.locator(".weight-panel .primary-button").click();
assert(await page.locator(".cart-line").count() === 2, "لم يُضف البن بالوزن");
assert((await page.locator(".cart-total strong").innerText()).includes("40.00"), "الإجمالي الكلي غير صحيح");

// 2) السلة تصمد عند التنقل بين الصفحات.
await gotoRoute("المخزون");
assert(await stockOf("بن") === "2000 جرام", "رصيد البن قبل البيع غير متوقع");
assert(await stockOf("بن إثيوبيا") === "1200 جرام", "رصيد بن إثيوبيا قبل البيع غير متوقع");
await gotoRoute("البيع");
assert(await page.locator(".cart-line").count() === 2, "فُقدت السلة عند تغيير الصفحة");

// 3) حفظ الفاتورة: ضغط مزدوج لا يخصم مرتين.
await page.locator(".checkout-button").dblclick();
await page.locator(".receipt-modal").waitFor();
const receiptNumber = await page.locator(".receipt-paper .invoice-number strong").innerText();
const receiptTotal = await page.locator(".receipt-total strong").innerText();
assert(receiptNumber === "0001", "رقم الفاتورة غير صحيح: " + receiptNumber);
assert(receiptTotal.includes("40.00"), "إجمالي الإيصال غير صحيح: " + receiptTotal);
assert(await page.locator(".receipt-lines li").count() === 2, "عدد أسطر الإيصال غير صحيح");
assert((await page.locator(".receipt-paper .logo-name").innerText()).includes("كافيه المشروبات والبن"), "اسم المحل لا يظهر في الإيصال");

// 4) الطباعة تعرض الإيصال فقط.
await page.emulateMedia({ media: "print" });
const printState = await page.evaluate(() => ({
  appHidden: getComputedStyle(document.querySelector(".app-shell")).display === "none",
  receiptVisible: getComputedStyle(document.querySelector(".receipt-modal")).display !== "none",
  actionsHidden: getComputedStyle(document.querySelector(".receipt-actions")).display === "none"
}));
assert(printState.appHidden, "الواجهة تظهر في الطباعة");
assert(printState.receiptVisible, "الإيصال لا يظهر في الطباعة");
assert(printState.actionsHidden, "أزرار الإيصال تظهر في الطباعة");
await page.emulateMedia({ media: "screen" });

await page.locator(".receipt-actions .secondary-button").click();
assert(await page.locator(".cart-line").count() === 0, "لم تُفرغ السلة بعد الحفظ");

// 5) خصم المخزون مرة واحدة فقط.
await gotoRoute("المخزون");
assert(await stockOf("بن") === "1964 جرام", "خصم البن غير صحيح");
assert(await stockOf("كوب ورقي") === "238 قطعة", "خصم الأكواب غير صحيح");
assert(await stockOf("بن إثيوبيا") === "950 جرام", "خصم بن إثيوبيا غير صحيح");

// 6) الفواتير وقائمة العرض وإعادة الطباعة.
await gotoRoute("الفواتير");
assert(await page.locator(".catalog-row").count() === 1, "عدد الفواتير غير صحيح بعد الضغط المزدوج");
const invoiceRowText = await page.locator(".catalog-row").first().innerText();
assert(invoiceRowText.includes("فاتورة 0001"), "رقم الفاتورة لا يظهر في القائمة");
assert(invoiceRowText.includes("40.00"), "إجمالي الفاتورة لا يظهر في القائمة");
await page.locator(".catalog-row").first().getByRole("button", { name: "عرض وطباعة" }).click();
await page.locator(".receipt-modal").waitFor();
assert(await page.locator(".receipt-lines li").count() === 2, "إعادة عرض الفاتورة لا تعرض الأصناف");
await page.locator(".receipt-actions .secondary-button").click();

// 7) المخزون غير الكافي يمنع الحفظ ولا يخصم شيئًا.
await gotoRoute("البيع");
await page.getByRole("tab", { name: "بن بالوزن" }).click();
await page.locator(".product-button").filter({ hasText: "بن إثيوبيا" }).first().click();
await page.locator(".weight-panel input").fill("5000");
await page.locator(".weight-panel .primary-button").click();
await page.locator(".checkout-button").click();
await page.locator(".cart-panel .form-error").waitFor();
const stockError = await page.locator(".cart-panel .form-error").innerText();
assert(stockError.includes("المخزون لا يكفي"), "رسالة نقص المخزون غير صحيحة: " + stockError);
assert(await page.locator(".cart-line").count() === 1, "فُقدت السلة بعد فشل الحفظ");

await gotoRoute("الفواتير");
assert(await page.locator(".catalog-row").count() === 1, "أُنشئت فاتورة رغم نقص المخزون");
await gotoRoute("المخزون");
assert(await stockOf("بن إثيوبيا") === "950 جرام", "تغيّر المخزون بعد فاتورة فاشلة");

// 8) عرض 320px للإيصال.
await page.setViewportSize({ width: 320, height: 640 });
await gotoRoute("الفواتير");
assert(!(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)), "تمرير أفقي في قائمة الفواتير 320px");
await page.locator(".catalog-row").first().getByRole("button", { name: "عرض وطباعة" }).click();
await page.locator(".receipt-modal").waitFor();
const overflow320 = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
assert(!overflow320, "تمرير أفقي في الإيصال 320px");
await page.locator(".receipt-actions .secondary-button").click();

await browser.close();
assert(errors.length === 0, "أخطاء JavaScript: " + JSON.stringify(errors));
assert(consoleErrors.length === 0, "أخطاء Console: " + JSON.stringify(consoleErrors));

console.log(JSON.stringify({
  invoiceNumber: receiptNumber,
  total: receiptTotal,
  stockAfter: { coffee: "1964 جرام", cup: "238 قطعة", ethiopia: "950 جرام" },
  doubleSubmitSafe: true,
  insufficientStockBlocked: stockError,
  printLayout: printState,
  smallViewport: "320px بدون تداخل",
  errors,
  consoleErrors
}, null, 2));
