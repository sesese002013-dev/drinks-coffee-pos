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

async function navHeight() {
  return page.evaluate(() => +document.querySelector(".main-nav").getBoundingClientRect().height.toFixed(1));
}

async function noOverflow(label) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
  assert(!overflow, "تمرير أفقي في صفحة " + label);
}

await page.goto(baseUrl, { waitUntil: "networkidle" });
await page.waitForTimeout(800);
await loginAsManager(page);

// 1) البيانات التجريبية تُزرع أول مرة.
assert(await page.locator(".product-button").count() === 5, "عدد المشروبات الأولي غير متوقع");
await gotoRoute("المنتجات");
assert(await page.locator(".catalog-row").count() === 5, "عدد المشروبات في صفحة المنتجات غير متوقع");
assert(await navHeight() <= 70, "شريط التنقل تمدد في صفحة المنتجات");
await noOverflow("المنتجات");

await page.getByRole("tab", { name: "بن بالوزن", exact: true }).click();
await page.waitForTimeout(200);
assert(await page.locator(".catalog-row").count() === 4, "عدد أنواع البن غير متوقع");

// 2) إضافة مشروب جديد.
await page.getByRole("tab", { name: "مشروبات", exact: true }).click();
await page.getByRole("button", { name: "منتج جديد", exact: true }).click();
await page.locator(".catalog-form input").nth(0).fill("مشروب اختبار");
await page.locator(".catalog-form input").nth(1).fill("اختبار");
await page.locator(".catalog-form input").nth(2).fill("4.50");
await page.locator(".catalog-form button[type=submit]").click();
await page.locator(".form-success").waitFor();
assert(await page.locator(".catalog-row").filter({ hasText: "مشروب اختبار" }).count() === 1, "لم يُضف المشروب");

await gotoRoute("البيع");
await page.locator(".search-field input").fill("مشروب اختبار");
await page.waitForTimeout(250);
assert(await page.locator(".product-button").count() === 1, "المشروب الجديد لا يظهر في البيع");
await page.locator(".product-button").first().click();
assert((await page.locator(".cart-total strong").innerText()).includes("4.50"), "سعر المشروب الجديد غير صحيح");
// السلة تبقى محفوظة بين الصفحات، لذا نفرّغها قبل خطوات الوصفة.
for (const button of await page.locator(".cart-line .remove-button").all()) {
  await button.click();
}
assert(await page.locator(".cart-line").count() === 0, "لم تُفرّغ السلة قبل اختبار الوصفة");

// 3) ربط وصفة ثم احتسابها في السلة.
await gotoRoute("الوصفات");
await page.getByRole("tab", { name: "مشروب اختبار", exact: true }).click();
await page.waitForTimeout(250);
await page.locator(".recipe-add select").selectOption({ index: 1 });
await page.locator(".recipe-add input").fill("20");
await page.getByRole("button", { name: "إضافة مكون", exact: true }).click();
assert(await page.locator(".recipe-row").count() === 1, "لم يُضف المكون للوصفة");
await page.getByRole("button", { name: "حفظ الوصفة", exact: true }).click();
await page.locator(".form-success").waitFor();

await gotoRoute("البيع");
await page.locator(".search-field input").fill("مشروب اختبار");
await page.locator(".product-button").first().click();
await page.locator(".recipe-preview summary").click();
const components = await page.locator(".recipe-preview li").allInnerTexts();
assert(components.some((line) => line.includes("20 جرام")), "الوصفة لم تُحتسب داخل السلة: " + components.join(" | "));

// 4) تعديل السعر ينعكس في البيع.
await gotoRoute("المنتجات");
const plainCoffeeRow = page.locator(".catalog-row").filter({ hasText: "قهوة سادة" }).first();
await plainCoffeeRow.getByRole("button", { name: "تعديل", exact: true }).click();
await page.locator(".catalog-form input").nth(2).fill("9.25");
await page.locator(".catalog-form button[type=submit]").click();
await page.locator(".form-success").waitFor();
await gotoRoute("البيع");
await page.locator(".search-field input").fill("قهوة سادة");
assert((await page.locator(".product-price").first().innerText()).includes("9.25"), "السعر المعدل لا يظهر في البيع");

// 5) المخزون: منع حذف خامة مستخدمة، إضافة خامة تحت الحد الأدنى.
await gotoRoute("المخزون");
assert(await page.locator(".catalog-row").count() === 8, "عدد خامات المخزون غير متوقع");
const usedItem = page.locator(".catalog-row").filter({ hasText: "بن" }).first();
await usedItem.getByRole("button", { name: "حذف", exact: true }).click();
const usedDeleteDialog=page.locator(".admin-delete-dialog");await usedDeleteDialog.waitFor();await usedDeleteDialog.getByRole("button", { name: "تأكيد الحذف", exact: true }).click();
await page.waitForTimeout(250);
const blockedError = await page.locator(".form-error").innerText();
assert(blockedError.includes("لا يمكن حذف خامة مستخدمة"), "لم يُمنع حذف خامة مستخدمة");
await usedDeleteDialog.getByRole("button", { name: "إلغاء", exact: true }).click();
await usedDeleteDialog.waitFor({ state: "hidden" });

await page.getByRole("button", { name: "خامة جديدة", exact: true }).click();
await page.locator(".catalog-form input").nth(0).fill("أكواب اختبار");
await page.locator(".catalog-form select").selectOption("piece");
await page.locator(".catalog-form input[type=number]").nth(0).fill("10");
await page.locator(".catalog-form input[type=number]").nth(1).fill("20");
await page.locator(".catalog-form button[type=submit]").click();
await page.locator(".form-success").waitFor();
const newItemRow = page.locator(".catalog-row").filter({ hasText: "أكواب اختبار" }).first();
assert(await newItemRow.locator(".stock-badge.low").count() === 1, "لم يظهر تنبيه الحد الأدنى");
await newItemRow.getByRole("button", { name: "حذف", exact: true }).click();
const newItemDeleteDialog=page.locator(".admin-delete-dialog");await newItemDeleteDialog.waitFor();await newItemDeleteDialog.getByRole("button", { name: "تأكيد الحذف", exact: true }).click();
await page.waitForTimeout(250);
assert(await page.locator(".catalog-row").filter({ hasText: "أكواب اختبار" }).count() === 0, "لم تُحذف الخامة غير المستخدمة");

// 6) تعديل وصفة ثم تراجع.
await gotoRoute("الوصفات");
await page.getByRole("tab", { name: "شاي", exact: true }).click();
await page.waitForTimeout(250);
const rowsBefore = await page.locator(".recipe-row").count();
await page.locator(".recipe-row").first().getByRole("button", { name: "حذف", exact: true }).click();
assert(await page.locator(".recipe-row").count() === rowsBefore - 1, "حذف المكون لم يعمل");
await page.getByRole("button", { name: "تراجع", exact: true }).click();
assert(await page.locator(".recipe-row").count() === rowsBefore, "التراجع لم يستعد المكونات");

// 7) عرض صغير 320px دون تداخل.
await page.setViewportSize({ width: 320, height: 640 });
for (const label of ["المنتجات", "الوصفات", "المخزون"]) {
  await gotoRoute(label);
  assert(await navHeight() <= 70, "شريط التنقل تمدد في " + label + " عند 320px");
  await noOverflow(label + " 320px");
  const outside = await page.evaluate(() => {
    const scrollers = Array.from(document.querySelectorAll(".main-nav, .recipe-drink-picker, .category-scroll"));
    return Array.from(document.querySelectorAll(".catalog-page button, .catalog-page input, .catalog-page select, .catalog-row, .recipe-row"))
      .filter((element) => {
        if (scrollers.some((scroller) => scroller.contains(element))) return false;
        const rect = element.getBoundingClientRect();
        if (rect.width === 0 && rect.height === 0) return false;
        return rect.left < -1 || rect.right > window.innerWidth + 1;
      })
      .map((element) => (element.textContent || "").trim().slice(0, 24));
  });
  assert(outside.length === 0, "عناصر خارج الشاشة في " + label + ": " + JSON.stringify(outside));
}

await browser.close();
assert(errors.length === 0, "أخطاء JavaScript: " + JSON.stringify(errors));
assert(consoleErrors.length === 0, "أخطاء Console: " + JSON.stringify(consoleErrors));

console.log(JSON.stringify({
  catalog: "منتجات + وصفات + مخزون",
  addedDrinkPrice: "4.50",
  recipeComponent: components[0],
  editedPrice: "9.25",
  blockedDelete: blockedError,
  lowStockAlert: true,
  smallViewport: "320px بدون تداخل",
  errors,
  consoleErrors
}, null, 2));
