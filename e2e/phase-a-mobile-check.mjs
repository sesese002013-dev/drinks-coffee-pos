import { chromium } from "playwright";

const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({
  viewport: { width: 390, height: 844 },
  isMobile: true,
  hasTouch: true
});
const errors = [];
page.on("pageerror", (error) => errors.push("pageerror: " + error.message));
page.on("console", (message) => {
  if (message.type() === "error") errors.push("console: " + message.text());
});

await page.goto("http://127.0.0.1:5173", { waitUntil: "networkidle" });
const baseInfo = await page.evaluate(() => ({
  title: document.title,
  lang: document.documentElement.lang,
  dir: document.documentElement.dir,
  appDir: document.querySelector(".app-shell")?.dir,
  viewportWidth: window.innerWidth,
  scrollWidth: document.documentElement.scrollWidth,
  clientWidth: document.documentElement.clientWidth,
  horizontalOverflow: document.documentElement.scrollWidth > document.documentElement.clientWidth
}));

await page.getByRole("button", { name: /قهوة سادة/ }).click();
const afterDrink = await page.locator(".cart-panel").innerText();

await page.getByRole("tab", { name: "بن بالوزن", exact: true }).click();
await page.getByRole("button", { name: /بن إثيوبيا/ }).click();
await page.getByLabel("الوزن بالجرام").fill("250");
await page.locator(".weight-panel").getByRole("button", { name: "إضافة للسلة", exact: true }).click();
const afterCoffee = await page.locator(".cart-panel").innerText();

const result = {
  baseInfo,
  afterDrinkContainsProduct: afterDrink.includes("قهوة سادة"),
  afterDrinkContainsRecipe: afterDrink.includes("بن") && afterDrink.includes("كوب ورقي"),
  afterCoffeeContainsProduct: afterCoffee.includes("بن إثيوبيا"),
  afterCoffeeContainsWeight: afterCoffee.includes("250"),
  errors
};

await browser.close();
console.log(JSON.stringify(result, null, 2));
