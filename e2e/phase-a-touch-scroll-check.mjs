import { chromium } from "playwright";
import { loginAsManager } from "./login-helper.mjs";

const baseUrl = process.env.BASE_URL || "http://127.0.0.1:5173";
const browser = await chromium.launch({ headless: true, channel: process.env.PLAYWRIGHT_CHANNEL || "chrome" });
const page = await browser.newPage({
  viewport: { width: 390, height: 844 },
  isMobile: true,
  hasTouch: true
});
const errors = [];
page.on("pageerror", (error) => errors.push(error.message));
await page.goto(baseUrl, { waitUntil: "networkidle" });
await loginAsManager(page);

async function touchSwipe(fromY, toY, x = 195, steps = 16) {
  const client = await page.context().newCDPSession(page);
  await client.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y: fromY }] });
  for (let i = 1; i <= steps; i += 1) {
    const y = fromY + ((toY - fromY) * i) / steps;
    await client.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y }] });
    await page.waitForTimeout(12);
  }
  await client.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await page.waitForTimeout(120);
  await client.detach();
}

const initialCart = await page.locator(".cart-panel").innerText();
const productGrid = page.locator(".product-grid");
await productGrid.evaluate((grid) => {
  for (let i = 1; i <= 35; i += 1) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "product-button test-extra";
    button.textContent = "تجريبي: صنف إضافي " + i;
    button.style.minHeight = "132px";
    grid.appendChild(button);
  }
});

const scrollBefore = await page.evaluate(() => window.scrollY);
await touchSwipe(720, 180);
const scrollAfter = await page.evaluate(() => window.scrollY);
const cartAfterScrolling = await page.locator(".cart-panel").innerText();
const scrollDidNotAddProducts = initialCart === cartAfterScrolling;

const lastProduct = page.locator(".test-extra").last();
await lastProduct.scrollIntoViewIfNeeded();
const lastProductVisible = await lastProduct.evaluate((element) => {
  const rect = element.getBoundingClientRect();
  const centerX = rect.left + rect.width / 2;
  const centerY = rect.top + rect.height / 2;
  const topElement = document.elementFromPoint(centerX, centerY);
  return rect.top >= 0 && rect.bottom <= window.innerHeight && (topElement === element || element.contains(topElement));
});

if ((await page.locator(".cart-list").count()) === 0) {
  await page.locator(".product-button").first().click();
}
await page.locator(".cart-list").evaluate((list) => { list.innerHTML = ""; });
for (let i = 1; i <= 40; i += 1) {
  await page.locator(".cart-list").evaluate((list, index) => {
    const line = document.createElement("li");
    line.className = "cart-line test-cart-extra";
    line.textContent = "تجريبي: بند فاتورة إضافي " + index;
    line.style.minHeight = "90px";
    list.appendChild(line);
  }, i);
}
const lastCartLine = page.locator(".test-cart-extra").last();
await lastCartLine.scrollIntoViewIfNeeded();
const lastCartLineVisible = await lastCartLine.evaluate((element) => {
  const rect = element.getBoundingClientRect();
  const centerX = rect.left + rect.width / 2;
  const centerY = rect.top + rect.height / 2;
  const topElement = document.elementFromPoint(centerX, centerY);
  return rect.top >= 0 && rect.bottom <= window.innerHeight && (topElement === element || element.contains(topElement));
});

const layout = await page.evaluate(() => {
  const read = (selector) => {
    const element = document.querySelector(selector);
    if (!element) return null;
    const style = getComputedStyle(element);
    return {
      position: style.position,
      overflowY: style.overflowY,
      maxHeight: style.maxHeight,
      touchAction: style.touchAction
    };
  };
  return {
    dir: document.documentElement.dir,
    viewportWidth: window.innerWidth,
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
    horizontalOverflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
    scrollableGrid: read(".scrollable-grid"),
    cartList: read(".cart-list"),
    cartPanel: read(".cart-panel"),
    appHeader: read(".app-header"),
    mainNav: read(".main-nav"),
    fixedElements: Array.from(document.querySelectorAll("*")).filter((element) => getComputedStyle(element).position === "fixed").map((element) => element.className)
  };
});

const result = {
  scrollBefore,
  scrollAfter,
  touchScrolled: scrollAfter > scrollBefore,
  scrollDidNotAddProducts,
  lastProductVisible,
  lastCartLineVisible,
  layout,
  errors
};

await browser.close();
console.log(JSON.stringify(result, null, 2));
