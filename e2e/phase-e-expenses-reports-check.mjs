import { chromium } from "playwright";
import { loginAsManager } from "./login-helper.mjs";

const baseUrl = process.env.BASE_URL || "http://127.0.0.1:5174";
function assert(condition, message) { if (!condition) throw new Error(message); }
function todayValue() {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

const browser = await chromium.launch({ headless: true, channel: process.env.PLAYWRIGHT_CHANNEL || "chromium" });
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
const page = await context.newPage();
const errors = [];
page.on("pageerror", (error) => errors.push(error.message));
await page.goto(baseUrl, { waitUntil: "networkidle" });
await page.waitForTimeout(400);
await loginAsManager(page);

// فاتورة حقيقية حتى تحتوي التقارير على مبيعات.
await page.getByRole("button", { name: "البيع", exact: true }).click();
await page.waitForTimeout(250);
await page.locator(".product-button").first().click();
await page.locator(".checkout-button").click();
await page.locator(".receipt-modal").waitFor();
await page.locator(".receipt-actions .secondary-button").click();
await page.locator(".receipt-modal").waitFor({ state: "hidden" });

// 1) قسم المصروفات: الأوجه الافتراضية وتسجيل مصروف من الدرج.
await page.getByRole("button", { name: "المصروفات", exact: true }).click();
await page.waitForTimeout(500);
const expenseForm = page.locator(".catalog-form").first();
const categoryOptions = await expenseForm.locator("select").first().locator("option").allInnerTexts();
for (const name of ["إيجار", "كهرباء", "خامات", "صيانة", "رواتب", "نظافة", "متفرقات"]) {
  assert(categoryOptions.includes(name), "default category missing: " + name);
}
await expenseForm.locator("input[type=date]").fill(todayValue());
await expenseForm.locator("select").first().selectOption({ label: "كهرباء" });
await expenseForm.locator("input[placeholder='0.00']").fill("12.50");
await expenseForm.locator("select").nth(1).selectOption("drawer");
await expenseForm.locator("textarea").fill("اختبار مصروف من الدرج");
await page.getByRole("button", { name: "حفظ المصروف", exact: true }).click();
await page.locator(".form-success").waitFor();
const expenseRow = page.locator(".expense-row").filter({ hasText: "كهرباء" }).first();
const expenseRowText = await expenseRow.innerText();
assert(expenseRowText.includes("12.50"), "expense amount missing: " + expenseRowText);
assert(expenseRowText.includes("من الدرج"), "expense source badge missing");
const kpiText = await page.locator(".report-kpis").first().innerText();
assert(kpiText.includes("مدفوعة من الدرج"), "drawer KPI missing");

// 2) ربط المصروف من الدرج ببطاقة الدرج.
await page.locator(".cash-drawer-open-button").click();
await page.locator(".cash-drawer-dialog").waitFor();
await page.locator(".cash-drawer-expenses").waitFor({ timeout: 5000 });
const drawerText = await page.locator(".cash-drawer-dialog").innerText();
assert(drawerText.includes("مصروفات من الدرج اليوم"), "drawer expenses link missing");
assert(drawerText.includes("12.50"), "drawer expense amount missing");
await page.locator(".cash-drawer-dialog .restore-close").click();
await page.waitForTimeout(200);

// 3) أوجه الصرف: إضافة وجه وتعطيله ثم اختفاؤه من نموذج التسجيل.
await page.getByRole("tab", { name: "أوجه الصرف", exact: true }).click();
await page.waitForTimeout(300);
await page.locator(".catalog-form input").first().fill("اختبار صرف");
await page.getByRole("button", { name: "إضافة الوجه", exact: true }).click();
await page.locator(".form-success").waitFor();
const categoryRow = page.locator(".catalog-row").filter({ hasText: "اختبار صرف" }).first();
await categoryRow.getByRole("button", { name: "تعطيل", exact: true }).click();
await page.waitForTimeout(400);
assert((await categoryRow.innerText()).includes("معطّل"), "category not disabled");
await page.getByRole("tab", { name: "المصروفات", exact: true }).click();
await page.waitForTimeout(300);
const afterDisable = await page.locator(".catalog-form").first().locator("select").first().locator("option").allInnerTexts();
assert(!afterDisable.includes("اختبار صرف"), "disabled category still selectable");

// 4) تقارير الربحية والأصناف والمصروفات.
await page.getByRole("button", { name: "التقارير", exact: true }).click();
await page.waitForTimeout(600);
assert(await page.locator(".report-kpi").count() >= 6, "summary KPIs missing");

await page.getByRole("tab", { name: "الربحية", exact: true }).click();
await page.waitForTimeout(300);
const profitKpis = await page.locator(".report-kpis").innerText();
for (const label of ["إجمالي المبيعات", "تكلفة الخامات المباعة", "مجمل الربح", "إجمالي المصروفات", "صافي الربح"]) {
  assert(profitKpis.includes(label), "profitability KPI missing: " + label);
}
const separation = await page.locator(".report-grid").innerText();
for (const label of ["النقد المحصّل من الفواتير", "مصروفات مدفوعة من الدرج", "صافي النقد المتوقع في الدرج", "ذمم العملاء", "مستحقات الموردين"]) {
  assert(separation.includes(label), "profit separation row missing: " + label);
}
assert(separation.includes("12.50"), "drawer expenses not reflected in profitability");

await page.getByRole("tab", { name: "الأصناف", exact: true }).click();
await page.waitForTimeout(300);
const itemsText = await page.locator(".report-items-list").innerText();
assert(itemsText.includes("الأكثر مبيعًا"), "top seller badge missing");
assert(/تكلفة/.test(itemsText) && /ربح/.test(itemsText), "item cost/profit missing");

await page.getByRole("tab", { name: "المصروفات", exact: true }).click();
await page.waitForTimeout(300);
const expensesReport = await page.locator(".report-grid").innerText();
assert(expensesReport.includes("كهرباء"), "expense category total missing");
assert(expensesReport.includes("من الدرج"), "expense source in details missing");
assert(expensesReport.includes("12.50"), "expense amount in report missing");

assert(errors.length === 0, "page errors: " + JSON.stringify(errors));
await browser.close();
console.log(JSON.stringify({ defaultCategories: true, expenseSavedFromDrawer: true, drawerLink: true, categoryDisable: true, profitReport: true, profitDrawerDebtSeparation: true, itemsReport: true, expensesReport: true, noPageErrors: true }, null, 2));
