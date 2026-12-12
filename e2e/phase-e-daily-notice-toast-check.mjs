import { chromium } from "playwright";
import { loginAsManager } from "./login-helper.mjs";
const baseUrl = process.env.BASE_URL || "http://127.0.0.1:5174";
function assert(condition, message) { if (!condition) throw new Error(message); }
const browser = await chromium.launch({ headless: true, channel: process.env.PLAYWRIGHT_CHANNEL || "chromium" });
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
const page = await context.newPage();
const errors = [];
page.on("pageerror", (error) => errors.push(error.message));
await page.goto(baseUrl, { waitUntil: "networkidle" });
await page.waitForTimeout(400);
await loginAsManager(page);
const notice = page.locator(".daily-backup-notice");
async function dismissIfVisible() {
  if (await notice.count()) {
    await page.locator(".daily-backup-notice-close").click();
    await notice.waitFor({ state: "hidden", timeout: 3000 });
  }
  await page.waitForTimeout(400);
}
async function makeSale() {
  await page.getByRole("button", { name: "البيع", exact: true }).click();
  await page.waitForTimeout(250);
  await page.locator(".product-button").first().click();
  await page.locator(".checkout-button").click();
  await page.locator(".receipt-modal").waitFor();
  await page.locator(".receipt-actions .secondary-button").click();
  await page.locator(".receipt-modal").waitFor({ state: "hidden" });
}
await dismissIfVisible();

// 1) ظهور تلقائي بعد حركة جديدة + اختفاء تلقائي بعد 4.5 ثانية تقريبًا.
await makeSale();
await notice.waitFor({ timeout: 5000 });
const shownAt = Date.now();
assert(await page.locator(".daily-backup-notice-close").count() === 1, "close button missing");
assert(await notice.getAttribute("role") === "status", "toast role is not status");
await notice.waitFor({ state: "hidden", timeout: 8000 });
const autoElapsed = Date.now() - shownAt;
assert(autoElapsed >= 4000 && autoElapsed <= 6500, "auto-dismiss timing out of range: " + autoElapsed);

// 2) لا يعود للظهور لنفس البيانات حتى مع حدث تغيير يدوي.
await page.evaluate(() => window.dispatchEvent(new CustomEvent("cafe-backup-local-change")));
await page.waitForTimeout(900);
assert(await notice.count() === 0, "toast reappeared for already dismissed data");

// 3) حركة جديدة فعلية تعيد الإظهار.
await makeSale();
await notice.waitFor({ timeout: 5000 });

// 4) زر الإغلاق اليدوي يخفي بسرعة ولا يعود لنفس الحركة.
await page.locator(".daily-backup-notice-close").click();
await notice.waitFor({ state: "hidden", timeout: 2500 });
await page.evaluate(() => window.dispatchEvent(new CustomEvent("cafe-backup-local-change")));
await page.waitForTimeout(900);
assert(await notice.count() === 0, "toast reappeared after manual close");

// 5) حركة ثالثة تعيد الإظهار، والتنبيه لا يحجب أزرار البيع/القائمة.
await makeSale();
await notice.waitFor({ timeout: 5000 });
const geometry = await page.evaluate(() => {
  const toast = document.querySelector(".daily-backup-notice");
  const checkout = document.querySelector(".checkout-button");
  const menu = document.querySelector(".app-sidebar-toggle");
  const rect = (node) => node?.getBoundingClientRect() ?? null;
  const overlaps = (a, b) => Boolean(a && b && !(a.right <= b.left || a.left >= b.right || a.bottom <= b.top || a.top >= b.bottom));
  const toastRect = rect(toast);
  return {
    overlapsCheckout: overlaps(toastRect, rect(checkout)),
    overlapsMenu: overlaps(toastRect, rect(menu)),
    toastPointerEvents: getComputedStyle(toast).pointerEvents,
    closePointerEvents: getComputedStyle(document.querySelector(".daily-backup-notice-close")).pointerEvents,
    top: Math.round(toastRect.top),
    bottom: Math.round(toastRect.bottom)
  };
});
assert(geometry.overlapsCheckout === false, "toast overlaps checkout button");
assert(geometry.overlapsMenu === false, "toast overlaps menu button");
assert(geometry.toastPointerEvents === "none", "toast intercepts pointer events");
assert(geometry.closePointerEvents === "auto", "close button not clickable");
const checkoutClickable = await page.evaluate(() => {
  const checkout = document.querySelector(".checkout-button");
  const rect = checkout.getBoundingClientRect();
  const target = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
  return Boolean(target && (target === checkout || checkout.contains(target)));
});
assert(checkoutClickable, "checkout button blocked");
assert(errors.length === 0, "page errors: " + JSON.stringify(errors));
await browser.close();
console.log(JSON.stringify({ autoDismissSeconds: Math.round(autoElapsed / 100) / 10, closeButton: true, noRepeatForSameData: true, reappearsOnNewEntry: true, manualClose: true, noMobileBlocking: true, pointerEvents: geometry.toastPointerEvents, noPageErrors: true }, null, 2));
