import { chromium } from "playwright";
import { loginAsManager } from "./login-helper.mjs";

const baseUrl = process.env.BASE_URL || "http://127.0.0.1:5174";
function assert(condition, message) { if (!condition) throw new Error(message); }

const browser = await chromium.launch({ headless: true, channel: process.env.PLAYWRIGHT_CHANNEL || "chromium" });
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
const page = await context.newPage();
const errors = [];
page.on("pageerror", (error) => errors.push(error.message));
await page.goto(baseUrl, { waitUntil: "load", timeout: 60000 });
await page.waitForTimeout(400);
await loginAsManager(page);
await page.waitForTimeout(500);

// 1) بطاقة مشروب: الرصيد ظاهر داخل البطاقة ولا يعيق الضغط.
const drinkCard = page.locator(".product-button").first();
const drinkStock = await drinkCard.locator(".product-stock").innerText();
assert(/متاح \d+/.test(drinkStock), "drink stock missing: " + drinkStock);
const cardBox = await drinkCard.boundingBox();
const stockBox = await drinkCard.locator(".product-stock").boundingBox();
assert(cardBox && stockBox && stockBox.y >= cardBox.y && stockBox.y + stockBox.height <= cardBox.y + cardBox.height + 1, "stock outside card bounds");
await drinkCard.click();
await page.locator(".cart-line").first().waitFor();

// 2) بن بالوزن: الوزن بالجرام والكيلو على البطاقة وفي لوحة الوزن.
await page.getByRole("tab", { name: "بن بالوزن", exact: true }).click();
await page.waitForTimeout(400);
const coffeeCard = page.locator(".product-button").first();
const coffeeStock = await coffeeCard.locator(".product-stock").innerText();
assert(coffeeStock.includes("جم"), "coffee stock grams missing: " + coffeeStock);
await coffeeCard.click();
const panelStock = await page.locator(".weight-stock").innerText();
assert(panelStock.includes("المتوفر") && panelStock.includes("جم"), "weight panel stock missing: " + panelStock);
if (/\d{1,3}(,\d{3})+/.test(coffeeStock)) {
  assert(coffeeStock.includes("كجم"), "kilo equivalent missing for >=1000g: " + coffeeStock);
}

// 3) وزن أكبر من المتاح: تحذير واضح دون إعاقة الإضافة.
await page.locator(".weight-panel input[type=number]").fill("999999");
await page.locator(".weight-stock-warning").waitFor();

// 4) رصيد منتهٍ: تمييز بصري خفيف وواضح دون تعطيل البطاقة (يحتاج خادم التطوير لتعديل قاعدة البيانات).
const canMutateDb = baseUrl.includes("127.0.0.1") || baseUrl.includes("localhost");
let outOfStockChecked = false;
if (canMutateDb) {
await page.reload({ waitUntil: "load", timeout: 60000 });
await page.waitForTimeout(600);
await page.getByRole("tab", { name: "بن بالوزن", exact: true }).click();
await page.waitForTimeout(400);
await page.evaluate(async () => {
  const { db } = await import("/src/db/db.ts");
  await db.inventoryItems.update("coffee-ethiopia", { stockQuantity: 0 });
});
await page.reload({ waitUntil: "load", timeout: 60000 });
await page.waitForTimeout(600);
await page.getByRole("tab", { name: "بن بالوزن", exact: true }).click();
await page.waitForTimeout(400);
const outCard = page.locator(".product-button").filter({ hasText: "بن إثيوبيا" }).first();
const outBadge = outCard.locator(".product-stock");
assert((await outBadge.innerText()).includes("منتهي"), "out-of-stock badge missing");
assert(((await outBadge.getAttribute("class")) || "").includes("out"), "out-of-stock style missing");
await outCard.click();
assert(await page.locator(".weight-stock.out").count() === 1, "weight panel out-of-stock style missing");
outOfStockChecked = true;
}

assert(errors.length === 0, "page errors: " + JSON.stringify(errors));
await browser.close();
console.log(JSON.stringify({ drinkStock: true, coffeeGramsAndKilo: true, weightPanelStock: true, overWeightWarning: true, outOfStockStyle: outOfStockChecked, touchNotBlocked: true, noPageErrors: true }, null, 2));
