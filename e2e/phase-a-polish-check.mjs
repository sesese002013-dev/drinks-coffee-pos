import { chromium } from "playwright";
import { loginAsManager } from "./login-helper.mjs";

const baseUrl = process.env.BASE_URL || "http://127.0.0.1:5174";
const browser = await chromium.launch({ headless: true, channel: process.env.PLAYWRIGHT_CHANNEL || "chrome" });
const page = await browser.newPage({ viewport: { width: 320, height: 640 }, isMobile: true, hasTouch: true });
const errors = [];
page.on("pageerror", (error) => errors.push(error.message));
function assert(condition, message) {
  if (!condition) throw new Error(message);
}

await page.goto(baseUrl, { waitUntil: "networkidle" });
await loginAsManager(page);

async function layoutReport(label) {
  return page.evaluate((label) => {
    const viewportWidth = window.innerWidth;
    const viewportHeight = window.innerHeight;
    const horizontalOverflow = document.documentElement.scrollWidth > document.documentElement.clientWidth;
    const interactiveOutside = [];
    const controls = Array.from(document.querySelectorAll(".app-header button, .product-button, .cart-panel button, .cart-panel input, .cart-panel select, .primary-button, .settings-form button, .settings-form input, .settings-form textarea"));
    for (const element of controls) {
      const rect = element.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) continue;
      if (rect.left < -1 || rect.right > viewportWidth + 1) {
        interactiveOutside.push({ label: element.textContent?.slice(0, 50) || element.getAttribute("aria-label") || element.id, left: rect.left, right: rect.right, width: rect.width });
      }
    }
    const header = document.querySelector(".app-header")?.getBoundingClientRect();
    const nav = document.querySelector(".main-nav")?.getBoundingClientRect();
    const overlapHeaderNav = Boolean(header && nav &&
      header.left < nav.right && header.right > nav.left &&
      header.top < nav.bottom && header.bottom > nav.top);
    return { label, viewportWidth, viewportHeight, scrollWidth: document.documentElement.scrollWidth, clientWidth: document.documentElement.clientWidth, horizontalOverflow, interactiveOutside, overlapHeaderNav };
  }, label);
}

const salesLayout = await layoutReport("sales-320");
const initialShopName = await page.locator(".app-header .logo-name").innerText();
const noLogoImage = (await page.locator(".app-header img.shop-logo-image").count()) === 0;
const noBrokenImage = (await page.locator("img[src=''], img[src='undefined'], img[src='null']").count()) === 0;

await page.getByRole("button", { name: "إعدادات الكافيه", exact: true }).click();
const settingsLayoutBefore = await layoutReport("settings-320-before");
await page.locator("#shop-name").fill("قهوة الاختبار التجريبية");
await page.locator("#shop-logo").setInputFiles("public/icons/icon-192.png");
await page.locator("#shop-phone").fill("0500000000");
await page.locator("#shop-address").fill("عنوان تجريبي — الشارع الرئيسي");
await page.locator("#invoice-footer").fill("شروط تجريبية لأسفل الفاتورة");
await page.locator("#receipt-message").fill("رسالة تجريبية للإيصال — شكرًا");
await page.locator("#save-store-settings").click();
await page.getByText("تم حفظ إعدادات الكافيه.", { exact: true }).waitFor();

const headerShopName = await page.locator(".app-header .logo-name").innerText();
const headerLogoCount = await page.locator(".app-header img.shop-logo-image").count();
const invoiceContainsShopName = (await page.locator(".invoice-brand").innerText()).includes("قهوة الاختبار التجريبية");
const invoiceText = await page.locator(".invoice-preview-card").innerText();
const invoiceContainsPhone = invoiceText.includes("0500000000");
const invoiceContainsAddress = invoiceText.includes("عنوان تجريبي — الشارع الرئيسي");
const invoiceContainsFooter = invoiceText.includes("شروط تجريبية لأسفل الفاتورة");
const invoiceContainsReceiptMessage = invoiceText.includes("رسالة تجريبية للإيصال — شكرًا");
const documentTitle = await page.title();
const settingsLayoutAfter = await layoutReport("settings-320-saved");

await page.reload({ waitUntil: "networkidle" });
const persistedShopName = await page.locator(".app-header .logo-name").innerText();
const persistedLogo = await page.locator(".app-header img.shop-logo-image").count();
const persistedCurrency = await page.locator("#shop-currency").count(); // navigate below after checking header persistence
await page.getByRole("button", { name: "إعدادات الكافيه", exact: true }).click();
const persistedCurrencyValue = await page.locator("#shop-currency").inputValue();
assert(persistedCurrencyValue === "USD" || persistedCurrencyValue === "EGP", "العملة لم تُحفظ بعد الحفظ");
await page.getByRole("button", { name: "إزالة الشعار", exact: true }).click();
await page.locator("#save-store-settings").click();
await page.getByText("تم حفظ إعدادات الكافيه.", { exact: true }).waitFor();
const logoRemovedImageCount = await page.locator(".app-header img.shop-logo-image").count();
const fallbackNameStillVisible = (await page.locator(".app-header .logo-name").innerText()).length > 0;
const noBrokenImageAfterRemove = (await page.locator("img[src=''], img[src='undefined'], img[src='null']").count()) === 0;
const finalLayout = await layoutReport("settings-320-logo-removed");

await page.getByRole("button", { name: "البيع", exact: true }).click();
await page.locator(".product-grid").evaluate((grid) => {
  for (let i = 1; i <= 35; i += 1) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "product-button test-extra";
    button.textContent = "تجريبي " + i;
    button.style.minHeight = "132px";
    grid.appendChild(button);
  }
});
await page.locator(".test-extra").last().scrollIntoViewIfNeeded();
const lastProductVisible = await page.locator(".test-extra").last().evaluate((element) => {
  const rect = element.getBoundingClientRect();
  return rect.top >= 0 && rect.bottom <= window.innerHeight && rect.left >= 0 && rect.right <= window.innerWidth;
});
const finalScrollLayout = await layoutReport("sales-320-long-list");

const result = {
  salesLayout,
  settingsLayoutBefore,
  settingsLayoutAfter,
  finalLayout,
  finalScrollLayout,
  initialShopName,
  noLogoImage,
  noBrokenImage,
  headerShopName,
  headerLogoCount,
  invoiceContainsShopName,
  invoiceContainsPhone,
  invoiceContainsAddress,
  invoiceContainsFooter,
  invoiceContainsReceiptMessage,
  documentTitle,
  persistedShopName,
  persistedLogo,
  persistedCurrencyValue,
  logoRemovedImageCount,
  fallbackNameStillVisible,
  noBrokenImageAfterRemove,
  lastProductVisible,
  errors
};
await browser.close();
console.log(JSON.stringify(result, null, 2));
