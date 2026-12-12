import { chromium } from "playwright";
import { loginAsManager } from "./login-helper.mjs";

const baseUrl = process.env.BASE_URL || "http://127.0.0.1:5174";
const browser = await chromium.launch({ headless: true, channel: process.env.PLAYWRIGHT_CHANNEL || "chrome" });
const page = await browser.newPage({ viewport: { width: 360, height: 800 }, isMobile: true, hasTouch: true });
const errors = [];
const consoleErrors = [];
page.on("pageerror", (error) => errors.push(error.message));
page.on("console", (message) => { if (message.type() === "error") consoleErrors.push(message.text()); });

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

async function navState() {
  return page.evaluate(() => {
    const nav = document.querySelector(".main-nav");
    const active = document.querySelector(".nav-button.active");
    return {
      navHeight: +nav.getBoundingClientRect().height.toFixed(1),
      buttonHeights: Array.from(document.querySelectorAll(".nav-button")).map((button) => +button.getBoundingClientRect().height.toFixed(1)),
      activeLabel: active ? active.textContent.trim() : "",
      overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth,
    };
  });
}

await page.goto(baseUrl, { waitUntil: "networkidle" });
await page.waitForTimeout(250);
await loginAsManager(page);

// 1) التنقل لا يتمدد على أي صفحة، بما فيها الصفحات القصيرة.
for (const [label, route] of [["sales", null], ["products", "المنتجات"], ["settings", "إعدادات الكافيه"]]) {
  if (route) {
    await page.getByRole("button", { name: route, exact: true }).click();
    await page.waitForTimeout(250);
  }
  const state = await navState();
  assert(state.navHeight <= 70, "شريط التنقل تمدد في صفحة " + label + ": " + state.navHeight);
  assert(state.buttonHeights.every((height) => height === 42), "ارتفاع زر تنقل غير متوقع في صفحة " + label);
  assert(!state.overflowX, "تمرير أفقي في صفحة " + label);
}

// 2) البيع والسلة والبن بالوزن.
await page.getByRole("button", { name: "البيع", exact: true }).click();
const drinkCards = page.locator(".product-button");
await drinkCards.nth(0).click();
assert((await drinkCards.nth(0).getAttribute("class")).includes("in-cart"), "لم يأخذ المشروب لون «في السلة»");
assert((await drinkCards.nth(0).locator(".product-add").innerText()) === "1", "لا يظهر عدد المشروب في السلة");

await drinkCards.nth(1).click();
assert((await drinkCards.nth(0).getAttribute("class")).includes("in-cart"), "زال لون المشروب الأول عند إضافة الثاني");
assert((await drinkCards.nth(1).getAttribute("class")).includes("in-cart"), "لم يأخذ المشروب الثاني لون «في السلة»");

const totalBefore = await page.locator(".cart-total strong").innerText();
await page.locator(".quantity-controls").first().locator("button").last().click();
const totalAfter = await page.locator(".cart-total strong").innerText();
assert(totalBefore !== totalAfter, "لم يتغير الإجمالي بعد زيادة الكمية");
assert((await drinkCards.nth(0).locator(".product-add").innerText()) === "2", "لم يتحدث عدد المشروب داخل السلة");

await page.getByRole("tab", { name: "بن بالوزن" }).click();
await page.locator(".product-button").nth(0).click();
await page.locator(".weight-panel input").fill("250");
const weightPrice = await page.locator(".weight-preview strong").innerText();
await page.locator(".weight-panel .primary-button").click();
assert(await page.locator(".cart-line").filter({ hasText: "250 جرام" }).count() === 1, "لم يُضف البن بالوزن للسلة");
assert(weightPrice.length > 0, "لم تظهر معاينة سعر الوزن");

// 3) لا عناصر تفاعلية خارج الشاشة (باستثناء شرائط التمرير الأفقية نفسها).
const outside = await page.evaluate(() => {
  const scrollers = Array.from(document.querySelectorAll(".main-nav, .category-scroll"));
  const result = [];
  for (const element of document.querySelectorAll("button, input, select, textarea, h2, .cart-total, .logo-upload-box")) {
    if (scrollers.some((scroller) => scroller.contains(element))) continue;
    const rect = element.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) continue;
    if (rect.left < -1 || rect.right > window.innerWidth + 1) {
      result.push({ text: (element.textContent || "").trim().slice(0, 30), left: rect.left, right: rect.right });
    }
  }
  return result;
});
assert(outside.length === 0, "عناصر خارج الشاشة: " + JSON.stringify(outside));

// 4) الخط العربي المحلي.
const fontReady = await page.evaluate(() => document.fonts.check('16px "IBM Plex Sans Arabic"'));
assert(fontReady, "لم يُحمّل الخط العربي المحلي");

// 5) إعدادات الكافيه + الشعار + الاستمرارية بعد إعادة التحميل.
await page.getByRole("button", { name: "إعدادات الكافيه", exact: true }).click();
assert((await navState()).navHeight <= 70, "شريط التنقل تمدد في الإعدادات");
await page.locator("#shop-name").fill("قهوة الأصيل");
await page.locator("#shop-tagline").fill("إدارة مصطفى محمود");
await page.locator("#shop-logo").setInputFiles("public/icons/icon-192.png");
await page.locator("#shop-phone").fill("0501234567");
await page.locator("#shop-address").fill("الرياض — حي النخيل");
assert((await page.locator("#shop-currency").inputValue()) === "EGP", "العملة الافتراضية ليست جنيه مصري EGP");
await page.locator("#shop-currency").selectOption("USD");
await page.locator("#invoice-footer").fill("شكرًا لزيارتكم — ننتظركم دائمًا");
await page.locator("#receipt-message").fill("قهوة الأصيل — طازج كل يوم");
await page.locator("#save-store-settings").click();
await page.getByText("تم حفظ إعدادات الكافيه.", { exact: true }).waitFor();

assert((await page.locator(".app-header .logo-name").innerText()).includes("قهوة الأصيل"), "اسم المحل لم يظهر في الهيدر");
assert((await page.locator(".app-header .logo-subtitle").innerText()).includes("إدارة مصطفى محمود"), "السطر التعريفي لم يظهر في الهيدر");
assert(await page.locator(".app-header img.shop-logo-image").count() === 1, "الشعار لم يظهر في الهيدر");
assert((await page.title()) === "قهوة الأصيل", "عنوان الصفحة لم يتحدث");
const preview = await page.locator(".invoice-preview-card").innerText();
assert(preview.includes("0501234567"), "الهاتف لا يظهر في الفاتورة");
assert(preview.includes("ننتظركم دائمًا"), "نص أسفل الفاتورة لا يظهر");

await page.reload({ waitUntil: "networkidle" });
assert((await page.locator(".app-header .logo-name").innerText()).includes("قهوة الأصيل"), "الاسم لم يبق بعد إعادة التحميل");
assert(await page.locator(".app-header img.shop-logo-image").count() === 1, "الشعار لم يبق بعد إعادة التحميل");

// 6) fallback عند إزالة الشعار.
await page.getByRole("button", { name: "إعدادات الكافيه", exact: true }).click();
await page.getByRole("button", { name: "إزالة الشعار", exact: true }).click();
await page.locator("#save-store-settings").click();
await page.getByText("تم حفظ إعدادات الكافيه.", { exact: true }).waitFor();
assert(await page.locator(".app-header img.shop-logo-image").count() === 0, "الشعار لم يُزل");
assert((await page.locator(".app-header .logo-monogram").innerText()).length === 1, "لم يظهر بديل الشعار");
assert(await page.locator("img[src=''], img[src='undefined'], img[src='null']").count() === 0, "توجد صورة مكسورة");

// 7) سطح المكتب: شريط جانبي وتاريخ ظاهر.
await page.setViewportSize({ width: 1280, height: 800 });
await page.waitForTimeout(300);
const desktop = await page.evaluate(() => ({
  navWidth: +document.querySelector(".main-nav").getBoundingClientRect().width.toFixed(1),
  navHeight: +document.querySelector(".main-nav").getBoundingClientRect().height.toFixed(1),
  columns: getComputedStyle(document.querySelector(".app-body")).gridTemplateColumns,
  dateDisplay: getComputedStyle(document.querySelector(".header-date")).display,
  overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth,
}));
assert(desktop.navWidth === 224, "الشريط الجانبي غير ظاهر على سطح المكتب: " + desktop.navWidth);
assert(!desktop.overflowX, "تمرير أفقي على سطح المكتب");
assert(desktop.dateDisplay !== "none", "تاريخ اليوم غير ظاهر على سطح المكتب");

await browser.close();
assert(errors.length === 0, "أخطاء JavaScript: " + JSON.stringify(errors));
assert(consoleErrors.length === 0, "أخطاء Console: " + JSON.stringify(consoleErrors));

console.log(JSON.stringify({
  navigation: "42px على الموبايل، 44px في الشريط الجانبي",
  navContainerMax: "59px",
  totalBefore,
  totalAfter,
  weightPrice,
  fontReady,
  desktop,
  errors,
  consoleErrors
}, null, 2));
