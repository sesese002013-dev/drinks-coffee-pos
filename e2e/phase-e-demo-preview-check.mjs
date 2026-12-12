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
await page.waitForTimeout(500);
await loginAsManager(page);
await page.waitForTimeout(600);

// 1) الشعار التجريبي ظاهر في الهيدر.
const logo = await page.locator(".app-header img").first().getAttribute("src");
assert(logo && logo.startsWith("data:image/jpeg"), "demo logo not applied: " + logo);

// 2) الفواتير التجريبية.
await page.getByRole("button", { name: "الفواتير", exact: true }).click();
await page.waitForTimeout(400);
assert(await page.locator(".catalog-row").count() === 4, "expected 4 demo invoices");
const invoicesText = await page.locator(".catalog-list").innerText();
assert(invoicesText.includes("مصطفى"), "demo customer invoice missing");
assert(invoicesText.includes("زبون عابر"), "walk-in demo invoice missing");

// 3) العملاء والموردون.
await page.getByRole("button", { name: "العملاء", exact: true }).click();
await page.waitForTimeout(400);
assert(await page.locator(".customer-card").count() === 1, "expected 1 demo customer");
const customersText = await page.locator(".ledger-grid").innerText();
assert(customersText.includes("مصطفى"), "demo customer names missing");
await page.getByRole("button", { name: "الموردون", exact: true }).click();
await page.waitForTimeout(400);
assert(await page.locator(".supplier-card").count() === 3, "expected 3 demo suppliers");
assert((await page.locator(".supplier-list").innerText()).includes("مورد البن العربي"), "demo supplier missing");

// 3ب) المصروفات التجريبية مع تمييز مصروف الدرج.
await page.getByRole("button", { name: "المصروفات", exact: true }).click();
await page.waitForTimeout(500);
assert(await page.locator(".expense-row").count() === 6, "expected 6 demo expenses");
assert((await page.locator(".expense-row").first().innerText()).length > 0, "demo expense row empty");
assert((await page.locator(".catalog-list").first().innerText()).includes("من الدرج"), "demo drawer expense missing");

// 4) الدرج: الرصيد المسجل من الفواتير + آخر استلام.
await page.getByRole("button", { name: "البيع", exact: true }).click();
await page.waitForTimeout(300);
await page.locator(".cash-drawer-open-button").click();
await page.locator(".cash-drawer-dialog").waitFor();
const drawerText = await page.locator(".cash-drawer-dialog").innerText();
assert(drawerText.includes("121.50"), "drawer recorded total not 121.50: " + drawerText.slice(0, 300));
assert(drawerText.includes("بيانات تجريبية") || drawerText.includes("استلام"), "drawer last receipt missing");
await page.locator(".cash-drawer-dialog .restore-close").click();
await page.waitForTimeout(200);

// 5) لا تكرار عند إعادة التحميل.
await page.reload({ waitUntil: "load", timeout: 60000 });
await page.waitForTimeout(700);
await page.getByRole("button", { name: "الفواتير", exact: true }).click();
await page.waitForTimeout(400);
assert(await page.locator(".catalog-row").count() === 4, "demo invoices duplicated after reload");

// 6) تعديل المستخدم لا يُكتب فوقه: تغيير اسم الكافيه ثم إعادة التحميل.
await page.getByRole("button", { name: "إعدادات الكافيه", exact: true }).click();
await page.waitForTimeout(400);
await page.locator("#shop-name").fill("كافيه المعاينة المعدل");
await page.locator("#save-store-settings").click();
await page.locator(".form-success").waitFor({ timeout: 8000 });
await page.reload({ waitUntil: "load", timeout: 60000 });
await page.waitForTimeout(700);
assert(await page.title() === "كافيه المعاينة المعدل", "user edit overwritten: " + (await page.title()));
assert(errors.length === 0, "page errors: " + JSON.stringify(errors));
await browser.close();
console.log(JSON.stringify({ demoLogo: true, demoInvoices: 4, demoCustomers: 1, demoSuppliers: 3, drawerTotal: "121.50", drawerReceipt: true, noDuplicationOnReload: true, userEditsPreserved: true, noPageErrors: true }, null, 2));
